// node dev/local.cjs bomb-play [--webkit]
'use strict'
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const path=require('node:path')
const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['yaei-wild-camp-922.web.app','motsu922.github.io'].includes(url.hostname))

function prepare(){
 const start=ZGame.start
 window.detonations=[]
 ZGame.start=(trees,seed,emit,...args)=>window.live=start(trees,seed,event=>{
  if(['grenade','flashbang'].includes(event.type))detonations.push(event)
  emit(event)
 },...args)
 document.querySelector('#start').click()
 Object.assign(live.p,{x:0,z:3.1,inv:60})
 // Preserve the original target and identifier across the long press even
 // when the newly opened selector changes which control is under the thumb.
 let finger,id=0
 window.bombTouch=type=>{
  if(type==='start'){
   const b=document.querySelector('[data-act=flashbang]').getBoundingClientRect()
   const clientX=b.x+b.width/2,clientY=b.y+b.height/2
   finger={target:document.elementFromPoint(clientX,clientY),identifier:++id,clientX,clientY}
  }
  const touches=type==='start'?[finger]:[]
  finger.target.dispatchEvent(Object.assign(new Event('touch'+type,{bubbles:true,cancelable:true}),
   {touches,targetTouches:touches,changedTouches:[finger]}))
  if(type!=='start')finger=null
 }
}

async function check(page){
 await page.route('**/*',r=>{
  const req=r.request(),u=new URL(req.url())
  return req.method()==='GET'&&u.origin===url.origin&&u.pathname.startsWith(url.pathname)?r.continue():r.abort()
 })
 await page.addInitScript(require('./returning-player.cjs'))
 await page.clock.install()
 await page.goto(url.href,{timeout:60000})
 await page.waitForSelector('#start:enabled')
 await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
 await page.evaluate(prepare)
 const button=page.locator('[data-act=flashbang]'),menu=page.locator('#bombChoice')
 const use=el=>phone?el.tap({timeout:3500}):el.click({timeout:3500})
 const touch=type=>page.evaluate(t=>bombTouch(t),type)
 const down=()=>phone?touch('start'):page.keyboard.down('KeyG')
 const up=()=>phone?touch('end'):page.keyboard.up('KeyG')
 const advance=async(n=1)=>{for(let i=0;i<n;i++)await page.clock.fastForward(110)}
 const stock=()=>page.evaluate(()=>[live.p.grenade,live.p.flashbang,detonations.length])
 const selected=()=>button.getAttribute('data-payload')
 const shot=name=>page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-'+name+'.jpg'),quality:93})
 await advance()
 assert(await button.isVisible())
 assert.equal(await selected(),'grenade')
 assert.deepEqual(await stock(),[1,0,0])
 if(phone){
  await down();await advance();await touch('cancel')
 }else{
  await button.hover()
  await page.mouse.down()
  await page.mouse.move(40,300)
  await page.mouse.up()
 }
 await advance(4)
 assert(await menu.isHidden())
 assert.deepEqual(await stock(),[1,0,0],'Interrupted input must not deploy a grenade')
 await page.evaluate(()=>Object.assign(live.items.find(i=>i.kind==='cache'&&i.flashbang),{x:0,z:3.1}))
 await advance()
 if(phone)await use(page.locator('#interact'))
 else await page.keyboard.press('KeyE')
 await advance(3)
 assert.deepEqual(await stock(),[1,1,0])
 assert.equal(await selected(),'flashbang','The first flash pickup should select the flash')
 async function hold(){
  await down()
  await advance(3)
  assert(await menu.isHidden(),'330 ms must not open the selector yet')
  await advance()
  assert(await menu.isVisible(),'440 ms should open the selector')
  await up()
  assert(await menu.isVisible(),'Release after a hold must leave the choices available')
  assert.deepEqual(await stock(),[1,1,0])
 }
 await hold()
 await shot('bomb-choice')
 await use(menu.locator('header button'))
 assert(await menu.isHidden())
 assert.equal(await selected(),'flashbang')
 for(const payload of ['grenade','flashbang','grenade']){
  await hold()
  await use(menu.locator('[data-payload='+payload+']'))
  await advance()
  assert(await menu.isHidden())
  assert.equal(await selected(),payload)
  assert.deepEqual(await stock(),[1,1,0],'Choosing must never deploy a charge')
 }
 await page.evaluate(()=>{
  live.spawn('walker',-2.35,4.1)
  live.spawn('runner',2.85,2.4)
  live.spawn('walker',1.05,6.05)
 })
 await advance()
 await down()
 await advance()
 assert.deepEqual(await stock(),[1,1,0],'A short press should deploy only on release')
 await up()
 await advance()
 assert.deepEqual(await stock(),[0,1,1])
 assert(await page.evaluate(()=>detonations[0].type==='grenade'&&detonations[0].kills===3&&live.kills===3))
 await shot('blast')
 assert.equal(await selected(),'flashbang')
 await advance(5)
 await page.evaluate(()=>{window.target=live.spawn('walker',2,3.1)})
 if(phone)await use(button)
 else await page.keyboard.press('KeyG')
 await advance()
 assert.deepEqual(await stock(),[0,0,2])
 assert(await page.evaluate(()=>detonations[1].type==='flashbang'&&target.stun>0&&target.hp===target.max))
 assert(await button.isHidden(),'No throwable should remain')
}

async function main(){
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',isMobile:phone,hasTouch:phone,serviceWorkers:'block',
   viewport:phone?{width:390,height:844}:{width:1240,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await check(page)
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: safe bomb selection, cancellation, release, detonation and flash')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
