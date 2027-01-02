// node dev/local.cjs tutorial [--webkit]
'use strict'
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const path=require('node:path')
const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))

function observe(){
 const start=ZGame.start,draw=THREE.Scene.prototype.onBeforeRender
 ZGame.start=(...args)=>{
  const g=start(...args)
  if(g.practice){window.practice=g;window.original=window.live}
  else window.live=g
  return g
 }
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...args){
  if(window.live&&camera.isPerspectiveCamera)window.fieldAspect=camera.aspect
  return draw.call(this,renderer,scene,camera,...args)
 }
 // WebKit supports native taps but cannot construct Touch objects for a
 // sustained drag. Keep the original hit target for the entire gesture.
 let finger
 window.touch=(type,selector)=>{
  if(type==='start'){
   const r=document.querySelector(selector).getBoundingClientRect()
   const clientX=r.left+r.width/2,clientY=r.top+r.height/2
   finger={identifier:0,clientX,clientY,target:document.elementFromPoint(clientX,clientY)}
  }
  if(type==='move')finger={...finger,clientY:finger.clientY-42}
  const touches=type==='end'?[]:[finger]
  finger.target.dispatchEvent(Object.assign(new Event('touch'+type,{bubbles:true,cancelable:true}),
   {touches,targetTouches:touches,changedTouches:[finger]}))
 }
}

function state(){
 const {t,fire,p,enemies,items,holding,looted,logs,meals,made,kills,traps,result}=live
 return {t,prepLeft:live.prepLeft,fire,player:{...p},enemies:enemies.map(e=>[e.id,e.x,e.z,e.hp,e.windup]),
  supplies:items.map(i=>[i.id,i.kind,i.x,i.z]),action:holding?.key,looted,logs,meals,made,kills,traps,result}
}

async function main(){
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const viewport=phone?{width:390,height:844}:{width:1240,height:720}
  const page=await browser.newPage({viewport,locale:'ja-JP',isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   return req.method()==='GET'&&u.origin===url.origin&&u.pathname.startsWith(url.pathname)?route.continue():route.abort()
  })
  const press=q=>phone?page.locator(q).tap({timeout:5000}):page.locator(q).click({timeout:5000})
  const shot=id=>page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-practice-'+id+'.jpg'),quality:90})
  const saved=()=>page.evaluate(()=>localStorage.getItem('yaeiwithz.v1.tutorial'))
  const topic=()=>page.locator('#tutorial').getAttribute('data-topic')
  const step=async(n=1)=>{for(let i=0;i<n;i++)await page.clock.fastForward(140)}
  const finger=(type,q)=>page.evaluate(([type,q])=>touch(type,q),[type,q])
  const key=(selector,code)=>phone?press(selector):page.keyboard.press(code)
  const down=(selector,code)=>phone?finger('start',selector):page.keyboard.down(code)
  const up=code=>phone?finger('end'):page.keyboard.up(code)
  const controls={Move:phone?'#stick':'#motion',Loot:'#interact',Fire:'#interact',Energy:'[data-act=cook]',
   Trap:'[data-act=trap]',Dark:'[data-act=lantern]',Attack:'[data-act=attack]',Fight:'[data-act=dodge]',Bomb:'[data-act=flashbang]'}
  async function rotate(size){
   await page.setViewportSize(size)
   const drawn=()=>page.evaluate(()=>Math.abs(fieldAspect-innerWidth/innerHeight)<.01)
   for(let i=0;i<12&&!await drawn();i++){
    await step()
    await page.waitForTimeout(35)
   }
   assert(await drawn(),'Redraw after viewport resize to '+size.width)
  }
  async function reachable(name){
   const reason=await page.evaluate(q=>{
    const guide=document.querySelector('#tutorial').getBoundingClientRect()
    if(guide.left<-.5||guide.top<-.5||guide.right>innerWidth+.5||guide.bottom>innerHeight+.5)return 'guide offscreen'
    if(!q)return
    const target=document.querySelector(q),r=target.getBoundingClientRect()
    const x=r.left+r.width/2,y=r.top+r.height/2
    if(x>guide.left&&x<guide.right&&y>guide.top&&y<guide.bottom)return 'covered by guide'
    if(q==='#motion')return
    const hit=document.elementFromPoint(x,y)
    if(q==='#stick'?hit?.id!=='world':!target.contains(hit))return 'cannot reach '+q
   },controls[name]||null)
   assert(!reason,name+' at '+page.viewportSize().width+': '+reason)
  }
  await page.clock.install()
  async function start(reload=false){
   if(reload){await page.clock.resume();await page.reload()}
   else await page.goto(url.href)
   await page.waitForSelector('#start:enabled')
   await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
   await page.evaluate(observe)
   await press('#start')
   await step()
  }
  async function playing(before={t:0,prepLeft:10}){
   assert(await page.locator('body[data-mode=play]').isVisible())
   assert(await page.locator('#tutorial').isHidden())
   await step()
   const after=await page.evaluate(state)
   const elapsed=after.t-before.t+before.prepLeft-after.prepLeft
   assert(elapsed>0&&elapsed<.5,'Play should resume without catching up on tutorial time')
   assert(await page.evaluate(()=>!window.practice||live===original),'Resume the same real session')
   assert.equal(await saved(),'1')
  }
  async function lesson(name,before,capture){
   for(let i=0;i<10&&await topic()!==name;i++)await step()
   assert.equal(await topic(),name,'Expected next practice step '+name)
   await step()
   assert(await page.locator('body[data-mode=tutorial] #tutorial').isVisible())
   const title=await page.locator('#tutorialTitle').innerText(),text=await page.locator('#tutorialText').innerText()
   assert(title.trim()&&text.trim())
   assert.doesNotMatch(title+text,/50\s*日|tutorial[A-Z]|trainingBlast[A-Z]/)
   assert.equal(await page.locator('#tutorialSkip').isVisible(),name!=='Done')
   assert.equal(await page.locator('#tutorialNext').isVisible(),name==='Done')
   assert.equal(await page.locator('#tutorialEnergy').isVisible(),name==='Energy')
   if(capture)await shot(name)
   await reachable(name)
   assert.deepEqual(await page.evaluate(state),before,'Practice changed the real run on '+name)
  }
  async function walk(before,capture){
   await lesson('Move',before,capture)
   assert(await page.evaluate(()=>practice!==live&&practice.practice&&fieldAspect>0))
   for(const code of ['KeyJ','KeyE','KeyL','Digit2','KeyG'])await page.keyboard.press(code)
   await page.clock.fastForward(12000)
   await step()
   assert.equal(await topic(),'Move','Unrelated keys and time cannot complete a step')
   assert.deepEqual(await page.evaluate(state),before)
   const z=await page.evaluate(()=>practice.p.z)
   await down('#stick','KeyW')
   if(phone)await finger('move')
   for(let i=0;i<18&&await topic()==='Move';i++)await step()
   await up('KeyW')
   assert(await page.evaluate(start=>practice.p.z<start,z),'Actual movement toward timber')
   await lesson('Loot',before,capture)
  }
  async function complete(before,capture=false){
   await walk(before,capture)
   await key('#interact','KeyE')
   await lesson('Fire',before,capture)
   assert.equal(await page.evaluate(()=>practice.looted),1)
   await key('#interact','KeyE')
   await lesson('Energy',before,capture)
   assert.equal(await page.evaluate(()=>practice.logs),1)
   const [food,efficiency]=await page.evaluate(()=>Array.from(document.querySelector('#tutorialEnergy').rows,
    r=>Array.from(r.cells).slice(1).map(c=>Number(c.textContent.replace('×','')))))
   assert.deepEqual(food,[0,50,100])
   assert.deepEqual(efficiency,await page.evaluate(levels=>levels.map(food=>
    ZGame.staminaCost({food:50},'dodge')/ZGame.staminaCost({food},'dodge')),food))
   if(phone&&capture){
    for(const [width,height] of [[320,568],[375,667],[667,375],[844,390],[568,320]]){
     await rotate({width,height})
     await shot('Energy-'+width)
     await reachable('Energy')
     assert.equal(await topic(),'Energy')
    }
   }
   for(const [name,code,duration,next] of [['Energy','KeyF',2000,'Trap'],['Trap','KeyB',3200,'Dark']]){
    const supplies=()=>page.evaluate(()=>[practice.p.wood,practice.p.meal,practice.meals,practice.made])
    const stock=await supplies()
    await down(controls[name],code)
    await step(3)
    assert(await page.evaluate(()=>practice.holding?.progress>0))
    if(capture){
     await shot(name+'-charging')
     assert(await page.evaluate(()=>{
      const bar=document.querySelector('#building div').getBoundingClientRect()
      const card=document.querySelector('#tutorial').getBoundingClientRect()
      return bar.height>0&&bar.bottom<=innerHeight&&(card.bottom<=bar.top||card.right<=bar.left||card.top>=bar.bottom)
     }),'Charge meter should be visible while following '+name)
    }
    await up(code)
    await step(2)
    assert.equal(await topic(),name,'Early release should allow retry')
    assert.deepEqual(await supplies(),stock)
    await down(controls[name],code)
    await step(Math.ceil(duration/140)+1)
    await up(code)
    await lesson(next,before,capture)
   }
   assert.deepEqual(await page.evaluate(()=>[practice.meals,practice.made]),[1,1])
   if(phone&&capture)await rotate(viewport)
   for(const [name,code,next] of [['Dark','KeyL','Attack'],['Attack','KeyJ','Fight'],['Fight','Space','Bomb'],['Bomb','KeyG','Done']]){
    await key(controls[name],code)
    await lesson(next,before,capture)
   }
   await press('#tutorialNext')
   await playing(before)
  }

  await start()
  const initial=await page.evaluate(state)
  assert.equal(initial.t,0)
  assert.equal(initial.prepLeft,10)
  assert.equal(initial.enemies.length,0)
  assert.doesNotMatch(await page.locator('#manual').textContent(),/50\s*日/)
  assert.doesNotMatch(await page.locator('#run').textContent(),/\/\s*50/)
  await press('#pause')
  assert(await page.locator('#tutorial').isHidden())
  assert(await page.locator('#tutorialReplay').isHidden())
  await press('#go')
  assert.equal(await topic(),'Move')
  assert.deepEqual(await page.evaluate(state),initial)
  await complete(initial,true)
  // Replaying or skipping during a live encounter preserves the paused run.
  await page.evaluate(()=>live.spawn('walker',live.p.x+4,live.p.z))
  await step()
  for(const skip of [true,false]){
   await press('#pause')
   const encounter=await page.evaluate(state)
   assert.equal(encounter.enemies.length,1)
   await press('#tutorialReplay')
   if(skip){
    await walk(encounter,false)
    await press('#tutorialSkip')
    await playing(encounter)
   }else await complete(encounter)
  }
  await start(true)
  await playing()
  await page.evaluate(()=>localStorage.removeItem('yaeiwithz.v1.tutorial'))
  await start(true)
  await walk(await page.evaluate(state),false)
  await press('#tutorialSkip')
  await playing()
  await start(true)
  await playing()
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: interactive practice, real inputs, hold retry, isolated run, replay, skip and reload')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
