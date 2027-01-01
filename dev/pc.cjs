// node dev/local.cjs pc [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')

async function desktop(page) {
 const key=page.keyboard, mouse=page.mouse, advance=ms=>page.clock.fastForward(ms)
 const read=()=>page.evaluate(()=>{
  const {x,z,speed,sprinting,stamina,a,weapon,ammo,roll,lantern}=live.p
  return {x,z,speed,sprinting,stamina,a,weapon,ammo,roll,lantern}
 })
 async function move(code){
  await key.down(code)
  await advance(120)
  await key.up(code)
  return read()
 }
 const origin=await read(),walk=await move('KeyD')
 assert(walk.x>origin.x && !walk.sprinting)
 await key.down('ShiftLeft')
 const sprint=await move('KeyD')
 await key.up('ShiftLeft')
 assert(sprint.sprinting && sprint.speed>walk.speed && sprint.stamina<walk.stamina)
 const left=await move('KeyA'),north=await move('KeyW'),south=await move('KeyS')
 assert(left.x<sprint.x && north.z<left.z && south.z>north.z)
 assert((await move('ArrowLeft')).x<left.x)
 await key.press('KeyL')
 assert((await read()).lantern)
 await key.press('KeyR')
 assert.equal((await read()).weapon,'pistol')
 await key.press('Digit1')
 assert.equal((await read()).weapon,'axe')
 await key.press('Digit2')
 assert.equal((await read()).weapon,'pistol')
 await advance(100)
 for(const [x,sign] of [[280,-1],[960,1]]){
  await mouse.move(x,360)
  await advance(140)
  const p=await read()
  assert(sign*Math.sin(p.a)>.75,'Cursor alone should turn the armed survivor')
  assert.equal(p.ammo,origin.ammo,'Hover must not fire')
 }
 const beforeStrafe=await read()
 await key.down('KeyA')
 await advance(100)
 await key.up('KeyA')
 const afterStrafe=await read()
 assert(afterStrafe.x<beforeStrafe.x&&Math.sin(afterStrafe.a)>.75,'Move left while aiming right')
 await mouse.click(960,360)
 assert.equal((await read()).ammo,origin.ammo-1)
 for(let i=0;i<3;i++)await advance(140)
 await key.press('KeyJ')
 assert.equal((await read()).ammo,origin.ammo-2)
 await mouse.click(850,330,{button:'right'})
 assert((await read()).roll>0,'Right mouse button must dodge')
 for(let i=0;i<6;i++)await advance(140)
 await key.press('Space')
 assert((await read()).roll>0,'Space must dodge')
 for(let i=0;i<4;i++)await advance(140)
 await page.evaluate(()=>{live.p.hp=40;live.p.inv=20})
 await key.press('KeyQ')
 assert.equal(await page.evaluate(()=>live.p.kit),1,'Tap must not spend a bandage')
 await key.down('KeyQ')
 for(let i=0;i<7;i++)await advance(150)
 assert(await page.evaluate(()=>live.p.bleeding&&live.p.kit===1&&live.holding?.key==='heal'))
 await advance(100);await advance(100)
 assert.deepEqual(await page.evaluate(()=>[live.p.hp,live.p.bleeding,live.p.kit]),[86,false,0])
 await key.up('KeyQ')
 for(let i=0;i<5;i++)await advance(140)
 await key.press('Escape')
 assert.equal(await page.locator('body').getAttribute('data-mode'),'pause')
 const time=await page.evaluate(()=>live.t)
 await advance(150)
 assert.equal(await page.evaluate(()=>live.t),time)
 await key.press('Escape')
 await page.waitForSelector('body[data-mode=play]',{state:'attached',timeout:3000})
 await advance(100)
 assert(await page.evaluate(t=>live.t>t,time))
 await key.press('Digit1')
 await page.evaluate(()=>Object.assign(live.p,{a:Math.PI/2,cool:0,stamina:100}))
 await key.down('KeyA')
 await key.press('KeyJ')
 assert(await page.evaluate(()=>live.p.swing>0&&Math.sin(live.p.a)<-.99),'Simultaneous A and J must swing left')
 await key.up('KeyA')
 for(let i=0;i<6;i++)await advance(120)
 await mouse.click(960,360)
 assert(await page.evaluate(()=>live.p.swing>0&&Math.sin(live.p.a)>.75),'Explicit mouse aim must swing right')
 for(let i=0;i<6;i++)await advance(120)
 await key.press('Digit2')
 await page.evaluate(()=>Object.assign(live.p,{a:Math.PI/2,ammo:4}))
 await key.down('KeyA')
 await key.press('KeyJ')
 assert(await page.evaluate(()=>live.p.ammo===3&&Math.sin(live.p.a)<-.99),'Simultaneous A and J must fire left')
 for(let i=0;i<4;i++)await advance(120)
 await mouse.click(960,360)
 assert(await page.evaluate(()=>live.p.ammo===2&&Math.sin(live.p.a)>.75),'Deliberate mouse shot overrides strafing left')
 await key.up('KeyA')
 for(let i=0;i<4;i++)await advance(120)
 await key.press('Digit1')
}

async function flash(page,phone){
 // Set up a single enemy on an open stretch, clear of the tent.
 await page.evaluate(()=>{
  live.enemies.length=0
  const cache=live.items.find(i=>i.kind==='cache'&&i.flashbang)
  Object.assign(cache,{x:0,z:3.1})
  Object.assign(live.p,{x:0,z:3.1})
 })
 await page.clock.fastForward(120)
 if(phone)await page.locator('#interact').tap()
 else await page.keyboard.press('KeyE')
 for(let i=0;i<3;i++)await page.clock.fastForward(120)
 assert.equal(await page.evaluate(()=>live.p.flashbang),1)
 await page.evaluate(()=>{window.target=live.spawn('walker',2,3.1)})
 const layouts=phone?[[390,844],[844,390],[375,667]]:[[1240,720]]
 for(const [width,height] of layouts){
  await page.setViewportSize({width,height})
  await page.clock.fastForward(120)
  const button=await page.evaluate(()=>{
   const el=document.querySelector('[data-act=flashbang]')
   const {left,right,top,bottom,width,height}=el.getBoundingClientRect()
   const x=left+width/2,y=top+height/2
   const collisions=[]
   for(const other of document.querySelectorAll('#hud button,#system button,#status,#radar,#objective,#fuel')){
    if(other===el||!other.getClientRects().length)continue
    const b=other.getBoundingClientRect()
    if(b.right>left+.5&&b.left<right-.5&&b.bottom>top+.5&&b.top<bottom-.5)
     collisions.push(other.id||other.dataset.act)
   }
   return {x,y,width,height,collisions,tappable:el.contains(document.elementFromPoint(x,y)),
    fits:left>=0&&top>=0&&right<=innerWidth&&bottom<=innerHeight}
  })
  assert(button.fits&&button.tappable&&button.width>0&&button.height>0,JSON.stringify({width,height,button}))
  assert.deepEqual(button.collisions,[],width+' × '+height+' overlapping controls')
  if(width===390||!phone)await page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-flash-ready.jpg')})
  if(phone&&width===375)await page.touchscreen.tap(button.x,button.y)
 }
 if(!phone)await page.keyboard.press('KeyG')
 await page.clock.fastForward(120)
 assert(await page.evaluate(()=>live.p.flashbang===0&&target.stun>0&&target.speed===0),
  'A flashbang should spend one charge and stop a nearby infected')
 await page.clock.fastForward(100)
 await page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-flash-stun.jpg')})
}

async function main(){
 const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',isMobile:phone,hasTouch:phone,serviceWorkers:'block',
   viewport:phone?{width:390,height:844}:{width:1240,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  const now=await page.evaluate(()=>Date.now())
  await page.clock.pauseAt(new Date(now+10000))
  await page.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.live=start(...args)
   document.querySelector('#start').click()
   Object.assign(live.p,{x:0,z:3.1})
  })
  await page.clock.fastForward(120)
  if(!phone)await desktop(page)
  await flash(page,phone)
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit OK: flashbang, touch, portrait & landscape':
   'Edge OK: WASD, Shift, arrow, weapons, aim, fire, J, dodges, lantern, first aid, pause, G')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
