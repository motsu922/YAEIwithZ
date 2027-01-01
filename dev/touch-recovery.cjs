// node dev/local.cjs touch-recovery [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))

async function test(page){
 // Only the static game files are needed. No account or score requests.
 await page.context().route('**/*',route=>{
  const req=route.request(),u=new URL(req.url())
  return req.method()==='GET'&&u.origin===url.origin&&u.pathname.startsWith(url.pathname)?route.continue():route.abort()
 })
 await page.clock.install()
 await page.addInitScript(require('./returning-player.cjs'))
 await page.goto(url.href)
 await page.waitForSelector('#start:enabled')
 await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
 await page.evaluate(()=>{
  const start=ZGame.start
  ZGame.start=(...args)=>window.live=start(...args)
  document.querySelector('#start').click()
 })
 // Solo entry now awaits the drop-in check, even when no room is available.
 await page.waitForFunction(()=>!!window.live)
 await page.evaluate(()=>{
  const tick=live.tick
  live.tick=(dt,input)=>{
   window.lastInput={x:input.x,z:input.z,attack:input.attack}
   return tick.call(live,dt,input)
  }
  Object.assign(live.p,{inv:90,hp:45,kit:2,wood:3,flashbang:1})
  // WebKit has no constructible Touch. Supply the browser's contact lists
  // directly, preserving each finger's target throughout the gesture.
  const fingers=new Map()
  window.finger=(type,id,point)=>{
   if(type==='drop'){fingers.delete(id);return} // No release event reached JS.
   const prev=fingers.get(id)
   if(typeof point==='string'){
    const b=document.querySelector('[data-act='+point+']').getBoundingClientRect()
    point=[b.x+b.width/2,b.y+b.height/2]
   }
   const [clientX,clientY]=point||[prev.clientX,prev.clientY]
   const target=prev?.target||document.elementFromPoint(clientX,clientY)
   const touch={identifier:id,target,clientX,clientY,pageX:clientX,pageY:clientY}
   if(type==='end'||type==='cancel')fingers.delete(id)
   else fingers.set(id,touch)
   const touches=[...fingers.values()]
   target.dispatchEvent(Object.assign(new Event('touch'+type,{bubbles:true,cancelable:true}),
    {touches,targetTouches:touches.filter(t=>t.target===target),changedTouches:[touch]}))
  }
 })
 const send=(...args)=>page.evaluate(args=>finger(...args),args)
 const advance=async(n=1)=>{for(let i=0;i<n;i++)await page.clock.fastForward(120)}
 const check=async(direction,attack,why)=>{
  await advance()
  const input=await page.evaluate(()=>lastInput)
  assert.deepEqual([Math.sign(input.x),input.z,input.attack],[direction,0,attack],why)
 }
 const stick=[65,725],right=[105,725],left=[25,725]
 await send('start',0,stick)
 await send('move',0,right)
 await check(1,false,'First drag, including touch identifier zero')
 assert(await page.evaluate(()=>live.p.speed>0))
 await send('start',1,'attack')
 await check(1,true,'Attack while moving')
 assert(await page.evaluate(()=>live.p.swing>0))
 await page.setViewportSize({width:390,height:783})
 await advance(2)
 await send('move',0,left)
 await check(-1,true,'Browser toolbar height change must not drop either finger')
 await send('cancel',1)
 await check(-1,false,'Cancelling the attack leaves the stick active')

 await send('drop',0)
 await send('start',2,stick)
 await send('move',2,right)
 await check(1,false,'Left drag after missed release must steer without attacking')
 await send('start',3,'attack')
 await send('drop',3)
 await send('move',2,left)
 await check(-1,false,'Missing attack finger must stop firing on the next movement')
 await send('end',2)
 await check(0,false,'All controls released')

 await advance(5)
 await send('start',4,'heal')
 await advance(2)
 assert.equal(await page.evaluate(()=>live.holding?.key),'heal')
 await send('drop',4)
 await send('start',5,stick)
 await send('move',5,right)
 await check(1,false,'Lost tool release must not prevent movement')
 await send('end',5)
 await advance(11)
 assert.deepEqual(await page.evaluate(()=>[live.p.kit,!!live.holding,document.querySelector('#building').hidden]),
  [2,false,true],'Interrupted hold must not finish or spend a kit')

 // Real browser tap exercises both Pointer Events and Touch Events.
 const dodge=await page.locator('[data-act=dodge]').boundingBox()
 await page.touchscreen.tap(dodge.x+dodge.width/2,dodge.y+dodge.height/2)
 assert(await page.evaluate(()=>live.p.roll>0),'Dodge still works after interruptions')
 await advance(4)
 await send('start',6,'heal')
 await advance(12)
 await send('end',6)
 assert.equal(await page.evaluate(()=>live.p.kit),1,'Fresh hold still works exactly once')
 const weapon=await page.evaluate(()=>live.p.weapon)
 await send('start',7,'swap')
 await advance(4)
 assert(await page.locator('#armory').isVisible(),'Weapon selection opens during hold')
 await send('drop',7)
 await send('start',7,stick) // iOS may reuse a previous identifier.
 await send('move',7,left)
 await check(-1,false,'A reused finger ID can steer')
 assert(await page.locator('#armory').isHidden(),'Stale weapon selection closed')
 assert.equal(await page.evaluate(()=>live.p.weapon),weapon)
 await send('start',8,'flashbang')
 await send('cancel',8)
 await check(-1,false,'Flashbang cancellation preserves steering')
 assert.equal(await page.evaluate(()=>live.p.flashbang),1,'Cancelled flashbang remains in inventory')
 await send('end',7)
 await send('start',9,'flashbang')
 await send('end',9)
 assert.equal(await page.evaluate(()=>live.p.flashbang),0,'Fresh release deploys flashbang')
 await check(0,false,'No stale input')
 // Move and press in one animation frame. A nearer walker on the right
 // must not pull an axe away from the intended left-hand target.
 await page.evaluate(()=>{
  live.enemies.length=0
  Object.assign(live.p,{weapon:'axe',gun:false,x:0,z:4.9,a:Math.PI/2,cool:0,swing:0,stamina:100,inv:90})
  window.pair=[live.spawn('walker',-2,4.9),live.spawn('walker',1.1,4.9)]
  pair.forEach(e=>e.stun=8)
 })
 await advance(3)
 await send('start',10,stick)
 await send('move',10,left)
 await send('start',11,'attack')
 assert.deepEqual(await page.evaluate(()=>[Math.sign(live.p.a),...pair.map(e=>e.hp<e.max)]),[-1,true,false])
 await advance()
 await page.screenshot({path:require('node:path').join(__dirname,(wk?'phone':'desk')+'-axe-left.jpg')})
 await send('end',11)
 await advance(6)
 const attack=await page.locator('[data-act=attack]').boundingBox()
 const edge=[attack.x-4,attack.y+attack.height/2]
 await send('start',12,edge)
 assert(await page.evaluate(()=>live.p.swing>0&&Math.sin(live.p.a)<-.99),'A thumb at the attack rim keeps facing left')
 await send('end',12)
 await send('end',10)
 await advance(6)
 await send('start',13,[300,370])
 assert(await page.evaluate(()=>live.p.swing>0&&Math.sin(live.p.a)>.5),'Direct field tap can deliberately turn right')
 await send('end',13)
 // A tap on the rim of the resized fire control should shoot along the
 // sight line. A tap farther out in the world still directs the shot.
 await advance(6)
 await page.evaluate(()=>{
  live.enemies.length=0
  live.action('swap','pistol')
  Object.assign(live.p,{x:0,z:4.9,a:-Math.PI/2,ammo:4,cool:0,swing:0})
  live.noise=10
 })
 await advance()
 await send('start',14,edge)
 assert(await page.evaluate(()=>live.p.ammo===3&&Math.sin(live.p.a)<-.99),
  'Touching the fire button rim must not shoot toward the bottom right')
 await send('end',14)
 await advance(4)
 await send('start',15,stick)
 await send('move',15,right)
 await send('start',16,'attack')
 assert(await page.evaluate(()=>live.p.ammo===2&&Math.sin(live.p.a)>.99),
  'Reverse and fire in one frame must use the new stick direction')
 await send('end',16)
 await send('move',15,left)
 await advance(4)
 await send('start',17,[300,370])
 assert(await page.evaluate(()=>live.p.ammo===1&&Math.sin(live.p.a)>.5),
  'Explicit field tap must still shoot right while moving left')
 await send('end',17)
 await send('end',15)

 // A trap takes 3.2 seconds. Give a thumb near the edge room to move
 // while a second finger steers and the browser toolbar shifts the HUD.
 await page.evaluate(()=>{
  live.enemies.length=0
  Object.assign(live.p,{x:0,z:3.1,a:1.4,wood:3,inv:90,work:0,cool:0,swing:0})
 })
 await advance(2)
 const trap=page.locator('[data-act=trap]')
 const box=await trap.boundingBox()
 const x=box.x+box.width/2,y=box.y+4
 const progress=()=>page.evaluate(()=>live.crafting?.progress)
 // Cancel before the successful hold so the same build site is still free.
 await send('start',18,'trap')
 await advance(3)
 assert(await progress()>0)
 await send('cancel',18)
 await advance(28)
 assert.deepEqual(await page.evaluate(()=>[live.made,live.p.wood,!!live.holding]),[0,3,false],
  'A real touch cancellation still stops the job without spending timber')
 await send('start',18,[x,y])
 await advance(3)
 const first=await progress()
 assert(first>0)
 await send('move',18,[x,box.y-10])
 await send('start',19,stick)
 await send('move',19,right)
 await advance(3)
 await send('end',19)
 const second=await progress()
 assert(second>first,'Minor drift past the rim and another finger must not cancel the trap')
 await page.setViewportSize({width:390,height:844})
 await advance(3)
 const shifted=await trap.boundingBox()
 assert(shifted.y>y+25)
 await send('move',18,[x+1,y+1])
 await advance(2)
 assert(await progress()>second,'Toolbar movement must not displace the original hold target')
 await send('move',18,'trap')
 await advance(13)
 assert(await progress()>.8,'Following the repositioned button must keep the same charge')
 assert.equal(await page.evaluate(()=>live.p.wood),3)
 await advance(8)
 await send('end',18)
 assert.deepEqual(await page.evaluate(()=>[live.made,live.p.wood,!!live.holding]),[1,2,false])
}

async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ja-JP',isMobile:true,hasTouch:true,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await test(page)
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','multi-touch recovery OK')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
