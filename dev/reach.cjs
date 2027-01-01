// node dev/local.cjs reach [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))

const sizes=[
 ['phone',390,844],['short',375,667],['small',320,568],
 ['wide',844,390],['landscape',667,375],['compact',568,320],['tablet',768,1024]
]
const tools=['heal','trap','cook']
const state=page=>page.evaluate(()=>[live.p.kit,live.p.meal,!document.querySelector('#craftMenu').hidden])
const setup=async page=>{
 await page.evaluate(()=>{
  // At the fire, hurt and carrying supplies, so all three actions can succeed.
  Object.assign(live.p,{x:0,z:3.1,flashbang:1,vaccine:1,hp:35,kit:2,meal:2,bandaged:false})
  live.enemies.length=0
 })
 await page.clock.fastForward(120)
}
async function layout(page,touch){
 const problems=[]
 for(const [name,width,height] of touch?sizes:[['desk',1240,720]]){
  await page.setViewportSize({width,height})
  await page.clock.fastForward(120)
  await page.clock.fastForward(80) // WebGL frame after the resize event
  const check=await page.evaluate(actions=>{
   const problems=[],find=q=>document.querySelector(q)
   const row=find('#tools').getBoundingClientRect()
   const portrait=innerWidth<=620&&innerWidth<innerHeight
   if(row.top+row.height/2<innerHeight/2)problems.push('utility row above midpoint')
   if(portrait){
    if(row.bottom>find('#stick').getBoundingClientRect().top+.5||
      row.right>find('#interact').getBoundingClientRect().left+.5)
     problems.push('expected tools above stick and to left of interact')
   }else if(Math.abs(row.left+row.width/2-innerWidth/2)>innerWidth*.20)
    problems.push('utility row outside lower middle')
   for(const q of ['#interact','[data-act=flashbang]','#lamp',...(matchMedia('(pointer:coarse)').matches?['#stick']:[])])
    if(!find(q).getClientRects().length)problems.push('missing '+q)
   for(const action of actions){
    const el=find('#tools [data-act='+action+']')
    const {left,top,width,height,right,bottom}=el.getBoundingClientRect()
    if(width<=0||height<=0||left<0||top<0||bottom>innerHeight||right>innerWidth||
     !el.contains(document.elementFromPoint(left+width/2,top+height/2)))problems.push(action+' inaccessible')
    for(const other of document.querySelectorAll('#hud button,#system button,#status,#objective,#stick,#radar,#fuel,#vaccine,#motion')){
     if(other===el||!other.getClientRects().length)continue
     const r=other.getBoundingClientRect()
     if(r.right>left+.5&&r.left<right-.5&&r.bottom>top+.5&&r.top<bottom-.5)
      problems.push(action+' overlaps '+(other.id||other.dataset.act))
    }
   }
   return {problems,top:Math.round(row.top),left:Math.round(row.left)}
  },tools)
  console.log(width+'x'+height,check)
  problems.push(...check.problems.map(p=>width+'x'+height+' '+p))
  await page.screenshot({path:path.join(__dirname,name+'-reach.jpg'),quality:90})
 }
 if(touch){
  await page.setViewportSize({width:390,height:844})
  await page.clock.fastForward(120)
 }
 assert.deepEqual(problems,[])
}
async function interactions(page,touch){
 const center=async action=>{
  const {x,y,width,height}=await page.locator('#tools [data-act='+action+']').boundingBox()
  return {x:Math.round(x+width/2),y:Math.round(y+height/2)}
 }
 let press
 if(touch){
  for(const action of tools){
   const {x,y}=await center(action)
   await page.touchscreen.tap(x,y)
   assert.deepEqual(await state(page),[2,2,false],'Quick tap triggered '+action)
  }
  // Playwright WebKit exposes taps only. Use native Chromium touch sequences
  // for the hold, out-and-back drag and release tests.
  if(wk)return
  const cdp=await page.context().newCDPSession(page)
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  const holding=async yes=>{
   await page.locator('#tools .holding').waitFor({state:yes?'attached':'detached',timeout:2500})
  }
  const start=await center('trap')
  await send('touchStart',start)
  await holding(true)
  await page.clock.fastForward(80)
  await send('touchMove',{...start,x:start.x+20})
  await page.clock.fastForward(90)
  await holding(false)
  await send('touchMove',start)
  await page.clock.fastForward(120)
  await send('touchEnd')
  assert.deepEqual(await state(page),[2,2,false],'Sliding out and back must cancel')
  press=async action=>{
   const before=await state(page)
   await send('touchStart',await center(action))
   await holding(true)
   await page.clock.fastForward(260)
   assert.deepEqual(await state(page),before,'Activated before release: '+action)
   await send('touchEnd')
   await holding(false)
  }
 }else{
  press=async action=>{
   const {x,y}=await center(action)
   await page.mouse.click(x,y)
  }
 }
 async function exercise(activate){
  await activate('trap')
  assert.deepEqual(await state(page),[2,2,true])
  await page.evaluate(()=>document.querySelector('#closeCraft').click())
  await activate('heal')
  assert.deepEqual(await state(page),[1,2,false])
  for(let i=0;i<5;i++)await page.clock.fastForward(145)
  await activate('cook')
  assert.deepEqual(await state(page),[1,1,false])
 }
 await exercise(press)
 if(!touch){
  for(let i=0;i<10;i++)await page.clock.fastForward(145)
  await setup(page)
  await exercise(action=>page.keyboard.press({trap:'KeyB',heal:'KeyQ',cook:'KeyF'}[action]))
 }
}

async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  for(const touch of wk?[true]:[false,true]){
   const page=await browser.newPage({locale:'ja-JP',isMobile:touch,hasTouch:touch,serviceWorkers:'block',
    viewport:touch?{width:390,height:844}:{width:1240,height:720}})
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
   await page.clock.install()
   await page.goto(url.href,{timeout:60000})
   await page.waitForSelector('#start:enabled')
   await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
   await page.evaluate(()=>{
    const start=ZGame.start
    ZGame.start=(...args)=>window.live=start(...args)
    document.querySelector('#start').click()
   })
   assert.equal(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches),touch)
   await setup(page)
   await layout(page,touch)
   await interactions(page,touch)
   assert.deepEqual(errors,[])
   await page.close()
   console.log(wk?'WebKit layouts and taps OK':touch?'Edge touch layouts, holds, taps and drag OK':'Edge mouse and keys OK')
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
