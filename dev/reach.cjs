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
 ['wide',844,390],['landscape',667,375],['compact',568,320],['tablet',768,1024],
 ['safari-portrait',375,560],['safari-wide',844,320],['shortest',320,480],
 ['notch',393,852,59,34,0],['notch-wide',852,393,0,21,59],
 ['notch-bars',390,667,47,34,0],['small-bars',375,610,44,34,0]
]
const tools=['heal','trap','barricade','cook']
const keys={heal:'KeyQ',cook:'KeyF',trap:'KeyB',barricade:'KeyV'},duration={heal:1200,cook:2000,trap:3200,barricade:1150}
const state=page=>page.evaluate(()=>[live.p.kit,live.p.meal,live.p.wood,live.meals,live.made,live.traps.length])
const initial=[2,2,3,0,0,0]
// Stay under the game's 200 ms frame cap. Holds advance on simulation ticks.
async function advance(page,ms){
 const steps=Math.ceil(ms/165)
 for(let n=1;n<=steps;n++)
  await page.clock.fastForward(Math.round(ms*n/steps)-Math.round(ms*(n-1)/steps))
}
const setup=async page=>{
 await page.evaluate(()=>{
  // At the fire, hurt and carrying supplies, so all four actions can succeed.
  Object.assign(live.p,{x:0,z:3.1,a:1.4,inv:90,flashbang:1,vaccine:1,hp:35,
   kit:2,meal:2,wood:3,bandaged:false,work:0})
  live.enemies.length=live.traps.length=live.meals=live.made=0
  live.syncBarricades()
  live.fire=60
 })
 await page.clock.fastForward(120)
}
async function layout(page,touch){
 const problems=[]
 // The simulation clock is paused, but the browser delivers native resize
 // separately. Measure only after the game's listener has refitted the HUD.
 await page.evaluate(()=>{
  const sized=()=>{window.hudSize=innerWidth+'x'+innerHeight}
  sized();addEventListener('resize',sized)
 })
 async function resize(width,height){
  await page.setViewportSize({width,height})
  await page.waitForFunction(size=>window.hudSize===size,width+'x'+height,{polling:30,timeout:4000})
 }
 for(const [name,width,height,top=0,bottom=0,side=0] of touch?sizes:[['desk',1240,720]]){
  await resize(width,height)
  await page.evaluate(insets=>{
   const css=document.documentElement.style
   for(const [prop,px] of Object.entries(insets))css.setProperty('--'+prop,px?px+'px':'')
  },{top,bottom,safeL:side,safeR:side})
  await page.clock.fastForward(120)
  await page.clock.fastForward(80) // WebGL frame after the resize event
  const check=await page.evaluate(actions=>{
   const problems=[],find=q=>document.querySelector(q)
   const row=find('#tools').getBoundingClientRect()
   const portrait=innerWidth<=620&&innerWidth<innerHeight
   const mobile=matchMedia('(pointer:coarse)').matches
   const gap=innerHeight-row.bottom
   if(mobile&&innerWidth>innerHeight&&gap<31.5)problems.push('tools too close to browser controls')
   const regular=mobile&&Math.min(innerWidth,innerHeight)>=390&&Math.max(innerWidth,innerHeight)>=844
   if(row.top+row.height/2<innerHeight/2)problems.push('utility row above midpoint')
   if(portrait){
    if(row.bottom>find('#stick').getBoundingClientRect().top+.5||
      row.right>find('#interact').getBoundingClientRect().left+.5)
     problems.push('expected tools above stick and to left of interact')
   }else if(Math.abs(row.left+row.width/2-innerWidth/2)>innerWidth*.20)
    problems.push('utility row outside lower middle')
   for(const q of ['#interact','#lamp','#pause','#sound',...[...actions,'attack','swap','dodge','flashbang'].map(a=>'[data-act='+a+']'),...(mobile?['#stick']:[])])
    if(!find(q).getClientRects().length)problems.push('missing '+q)
   const controls=[...document.querySelectorAll('#hud button,#system button,#stick')]
    .filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')
   const name=el=>el.id||el.dataset.act
   for(const [i,el] of controls.entries()){
    const action=name(el)
    const {left,top,width,height,right,bottom}=el.getBoundingClientRect()
    const others=controls.slice(i+1)
    if(actions.includes(action)){
     const label=el.querySelector('.holdLabel')
     if(!label?.innerText.includes('長押し')||!label.getClientRects().length||
        getComputedStyle(label).visibility==='hidden'||Number(getComputedStyle(label).opacity)===0)
      problems.push(action+' missing visible hold instructions')
     if(regular&&height<60)problems.push(action+' short touch target')
    }
    if(mobile||actions.includes(action))others.push(...document.querySelectorAll('#status,#objective,#radar,#fuel,#vaccine,#motion,#lampMeter,#staminaMeter'))
    const pad=mobile?6:0
    if(left<pad||top<pad||bottom>innerHeight-pad||right>innerWidth-pad)problems.push(action+' near screen edge')
    if(mobile&&Math.min(width,height)<44)problems.push(action+' smaller than 44px')
    // The joystick is drawn over the canvas, which receives the actual touch.
    const hit=document.elementFromPoint(left+width/2,top+height/2)
    if(el.id==='stick'?hit!==find('#world'):!el.contains(hit))problems.push(action+' inaccessible')
    for(const other of others){
     if(!other.getClientRects().length)continue
     const r=other.getBoundingClientRect()
     if(r.right>left+.5&&r.left<right-.5&&r.bottom>top+.5&&r.top<bottom-.5)
      problems.push(action+' overlaps '+(other.id||other.dataset.act))
    }
   }
   return {problems,top:Math.round(row.top),height:Math.round(row.height),gap:Math.round(gap)}
  },tools)
  console.log(width+'x'+height,check)
  problems.push(...check.problems.map(p=>width+'x'+height+' '+p))
  await page.screenshot({path:path.join(__dirname,name+'-reach.jpg'),quality:90})
 }
 if(touch){
  await page.evaluate(()=>{for(const prop of ['top','bottom','safeL','safeR'])document.documentElement.style.removeProperty('--'+prop)})
  await resize(390,844)
  await page.clock.fastForward(120)
 }
 assert.deepEqual(problems,[])
}
async function interactions(page,touch){
 const center=async action=>{
  const {x,y,width,height}=await page.locator('#tools [data-act='+action+']').boundingBox()
  return {x:Math.round(x+width/2),y:Math.round(y+height/2)}
 }
 assert.equal(await page.locator('#craftMenu,[data-recipe]').count(),0)
 if(touch){
  for(const action of tools){
   const {x,y}=await center(action)
   await page.touchscreen.tap(x,y)
   assert.deepEqual(await state(page),initial,'Quick tap triggered '+action)
   assert(await page.evaluate(()=>!live.holding&&!live.crafting))
  }
 }
 // Native touch down/move/up in Chromium. WebKit offers only touch taps,
 // so use its pointer path for timed holds in the mobile layout.
 const cdp=touch&&!wk?await page.context().newCDPSession(page):null
 const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
 const pointer={
  down:async action=>{
   const point=await center(action)
   if(cdp)await send('touchStart',point)
   else{await page.mouse.move(point.x,point.y);await page.mouse.down()}
  },
  move:point=>cdp?send('touchMove',point):page.mouse.move(point.x,point.y),
  up:()=>cdp?send('touchEnd'):page.mouse.up()
 }
 const keyboard={down:action=>page.keyboard.down(keys[action]),up:action=>page.keyboard.up(keys[action])}
 const idle=async()=>{
  assert(await page.evaluate(()=>!live.holding&&!live.crafting),'Action still pending')
  assert(await page.locator('#building').isHidden())
 }
 await pointer.down('trap')
 await advance(page,200)
 assert(await page.evaluate(()=>live.holding?.key==='trap'&&live.crafting?.kind==='stake'))
 const from=await center('trap')
 const charge=await page.evaluate(()=>live.holding.progress)
 await pointer.move({...from,x:from.x+18})
 await advance(page,100)
 assert(await page.evaluate(before=>live.holding?.progress>before,charge),'18px of movement inside the trap button must keep charging')
 assert(await page.locator('#building').isVisible())
 await pointer.move(await center('cook'))
 await advance(page,100)
 await idle()
 await pointer.move(from)
 await advance(page,100)
 await idle()
 await pointer.up()
 assert.deepEqual(await state(page),initial,'Swiping to another button and back must cancel without loss')
 for(const input of touch?[pointer]:[pointer,keyboard]){
  await setup(page)
  for(const action of tools){
   await input.down(action)
   await advance(page,300)
   assert(await page.evaluate(key=>live.holding?.key===key,action))
   await input.up(action)
   await advance(page,100)
   await idle()
   assert.deepEqual(await state(page),initial,'Released early: '+action)
  }
  const expected={heal:[1,2,3,0,0,0],cook:[1,1,3,1,0,0],trap:[1,1,2,1,1,1]}
  for(const action of ['heal','cook','trap']){
   await page.evaluate(()=>{live.enemies.length=0})
   const before=await state(page)
   await input.down(action)
   if(input===pointer){
    const pt=await center(action)
    await pointer.move({...pt,y:pt.y-18})
   }
   await advance(page,duration[action]-130)
   assert.deepEqual(await state(page),before,'Charged before completion: '+action)
   const pending=await page.evaluate(()=>live.holding)
   assert.equal(pending?.key,action,'Must still be holding '+action)
   assert.equal(pending.duration,duration[action]/1000)
   assert(pending.progress>.8&&pending.progress<1)
   assert(await page.locator('#building').isVisible())
   assert.equal(await page.locator('#building div').getAttribute('aria-valuenow'),String(Math.floor(pending.progress*100)))
   assert.equal(await page.locator('#tools .holdLabel:visible').count(),tools.length)
   assert.equal(await page.evaluate(()=>!!live.crafting),action==='trap')
   if(action==='trap'&&input===pointer)await page.screenshot({
    path:path.join(__dirname,(touch?'phone':'desk')+'-reach-hold.jpg'),quality:90
   })
   await advance(page,225)
   await idle()
   assert.deepEqual(await state(page),expected[action],'Must complete before release: '+action)
   if(input===keyboard)await input.down(action) // auto-repeat
   await advance(page,250)
   await idle()
   await input.up(action)
   await advance(page,100)
   await idle()
   assert.deepEqual(await state(page),expected[action],'Duplicate activation: '+action)
  }
  assert.equal(await page.evaluate(()=>live.traps[0].kind),'stake')
  await setup(page)
  await input.down('barricade')
  await advance(page,duration.barricade-170)
  assert.deepEqual(await state(page),initial)
  assert.equal(await page.evaluate(()=>live.holding?.key),'barricade')
  assert.match(await page.locator('#building b').innerText(),/バリケード.*×1/)
  await advance(page,290)
  const panel=()=>page.evaluate(()=>[live.p.wood,live.traps.length,live.traps[0].hp,live.traps[0].max,live.traps[0].reinforcements])
  assert.deepEqual(await page.evaluate(()=>[live.p.wood,...live.traps.map(i=>i.kind)]),[2,'barricade'])
  assert.deepEqual(await panel(),[2,1,100,100,0])
  assert(await page.evaluate(()=>live.holding?.reinforcing&&live.holding.duration===2&&!live.crafting))
  assert.match(await page.locator('#building b').innerText(),/補強.*\+60/)
  assert.match(await page.locator('#building small').innerText(),/100\/100.*木材.*2/)
  await advance(page,1500)
  assert.deepEqual(await panel(),[2,1,100,100,0])
  assert.ok(Number(await page.locator('#building div').getAttribute('aria-valuenow'))>=70)
  await advance(page,550)
  assert.deepEqual(await panel(),[1,1,160,160,1])
  assert.ok(Number(await page.locator('#building div').getAttribute('aria-valuenow'))<25)
  assert.match(await page.locator('#building small').innerText(),/160\/160.*木材.*1/)
  if(input===pointer)await page.screenshot({path:path.join(__dirname,(touch?'phone':'desk')+'-reach-reinforce.jpg'),quality:90})
  await advance(page,2050)
  await idle()
  await input.up('barricade')
  assert.deepEqual(await panel(),[0,1,220,220,2])
  await setup(page)
  await input.down('barricade')
  await advance(page,1850)
  await input.up('barricade')
  await idle()
  assert.deepEqual(await panel(),[2,1,100,100,0])
  assert(await page.locator('#holdHint').isHidden())
  await input.down('barricade')
  await advance(page,2210)
  await input.up('barricade')
  await idle()
  assert.deepEqual(await panel(),[1,1,160,160,1])
 }
 await setup(page)
 await page.evaluate(()=>{live.p.kit=live.p.meal=live.p.wood=0})
 await advance(page,130)
 for(const action of tools){
  await pointer.down(action)
  await advance(page,250)
  await idle()
  await pointer.up(action)
  assert.deepEqual(await state(page),[0,0,0,0,0,0],'No supplies: '+action)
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
   await page.addInitScript(require('./returning-player.cjs'))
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
   console.log(wk?'WebKit layouts, taps and pointer holds OK':touch?'Edge touch holds OK':'Edge mouse and keyboard holds OK')
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
