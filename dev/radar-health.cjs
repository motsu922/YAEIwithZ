// node dev/local.cjs radar-health [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const url=new URL(process.argv[2]),mobile=process.argv.includes('--webkit')
assert.equal(url.origin,'http://127.0.0.1:'+url.port)
async function main(){
 const browser=mobile?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',viewport:{width:390,height:844},isMobile:mobile,
   hasTouch:mobile,reducedMotion:'no-preference',serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.addInitScript(require('./returning-player.cjs'))
  await page.clock.install()
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  await page.evaluate(()=>{
   const begin=ZGame.start
   ZGame.start=(...args)=>{args[1]=502;return window.live=begin(...args)}
   document.querySelector('#start').click()
  })
  const tick=async(n=3)=>{while(n-->0)await page.clock.fastForward(125)}
  await tick()
  const box=page.locator('#gateHP')
  assert.ok(await box.isHidden())
  const rows=()=>box.locator('[role=meter]:visible').evaluateAll(list=>list.map(r=>[
   r.getAttribute('aria-label'),r.querySelector('span').textContent,r.getAttribute('aria-valuemax'),
   r.classList.contains('critical'),r.classList.contains('flash')
  ]))
  await page.evaluate(()=>{
   const radar=document.querySelector('#radar').getContext('2d'),draw=radar.fillText
   // Track the actual shield painted on the canvas, not just a CSS class.
   window.pins={}
   const fill=radar.fill
   radar.fill=function(...args){this.back=this.fillStyle;return fill.apply(this,args)}
   radar.fillText=function(text,...args){
    if(/^[ABC]$/.test(text))pins[text]=this.back
    return draw.call(this,text,...args)
   }
   live.gates.forEach((gate,i)=>live.traps.push({...gate,kind:'barricade',id:101+i,
    hp:[160,66,31][i],reinforcements:[1,2,0][i]}))
   live.syncBarricades()
  })
  await tick()
  assert.deepEqual((await rows()).map(r=>r.slice(0,4)),[
   ['A','160','160',false],['B','66','220',true],['C','31','100',false]
  ])
  const pulse=new Set()
  for(let i=0;i<14;i++){
   await tick(1)
   const values=await rows()
   assert.deepEqual([values[0][4],values[2][4]],[false,false])
   pulse.add(values[1][4])
   assert.equal(await page.evaluate(()=>pins.B==='#dc231c'),values[1][4])
  }
  assert.equal(pulse.size,2)
  await page.emulateMedia({reducedMotion:'reduce'})
  for(let i=0;i<4;i++){
   await tick(4)
   assert.equal((await rows())[1][4],true)
  }
  for(const [width,height] of [[320,480],[320,568],[390,844],[568,320],[667,375],[844,390],[1240,720]]){
   await page.setViewportSize({width,height})
   await tick()
   const problems=await page.evaluate(()=>{
    const rect=el=>el.getBoundingClientRect(),box=document.querySelector('#gateHP'),r=rect(box)
    const problems=[]
    if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)problems.push('off screen')
    for(const el of box.children)if(rect(el).width<31||el.scrollWidth>el.clientWidth+1)problems.push('clipped')
    for(const el of document.querySelectorAll('#hud button,#system button,#fuel,#radar,#objective,#status,#lampMeter')){
     if(!el.getClientRects().length||getComputedStyle(el).visibility==='hidden')continue
     const b=rect(el)
     if(Math.min(r.right,b.right)-Math.max(r.left,b.left)>.5&&Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>.5)
      problems.push(el.id||el.dataset.act)
    }
    return problems
   })
   assert.deepEqual(problems,[],width+'x'+height+' '+problems)
  }
  await page.evaluate(()=>{
   Object.assign(live.traps[1],{hp:126,reinforcements:3})
   live.traps.pop()
   live.syncBarricades()
  })
  await tick()
  assert.deepEqual(await rows(),[['A','160','160',false,false],['B','126','280',false,false]])
  await page.evaluate(()=>live.fire=0)
  await tick()
  assert.ok(await box.isHidden())
  await page.evaluate(()=>{live.fire=80;live.gates.length=2})
  await tick()
  assert.equal((await rows()).length,2)
  await page.evaluate(()=>{live.traps=[];live.syncBarricades()})
  await tick()
  assert.ok(await box.isHidden())
  assert.deepEqual(errors,[])
  console.log(mobile?'WebKit':'Edge','OK: live HP, synced 30% warnings, reduced motion, reinforcement, destruction, blackout and 7 layouts')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
