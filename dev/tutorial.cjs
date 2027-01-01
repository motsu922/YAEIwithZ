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
 window.fieldDraws=0
 ZGame.start=(...args)=>window.live=start(...args)
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...args){
  if(window.live&&camera.isPerspectiveCamera){window.fieldDraws++;window.fieldAspect=camera.aspect}
  return draw.call(this,renderer,scene,camera,...args)
 }
}

function state(){
 const {t,fire,p,enemies,items,holding}=live
 return {t,fire,player:{...p},enemies:enemies.map(e=>[e.id,e.x,e.z,e.hp,e.windup]),
  supplies:items.length,action:holding?.key,clock:document.querySelector('#clock').textContent}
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
  const shot=id=>page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-tutorial-'+id+'.jpg'),quality:92})
  const saved=()=>page.evaluate(()=>localStorage.getItem('yaeiwithz.v1.tutorial'))
  const step=()=>page.clock.fastForward(120)
  async function rotate(size){
   await page.setViewportSize(size)
   // WebKit can deliver the native resize after the simulated clock advances.
   const drawn=()=>page.evaluate(()=>Math.abs(fieldAspect-innerWidth/innerHeight)<.01)
   for(let i=0;i<12&&!await drawn();i++){
    await step()
    await page.waitForTimeout(35)
   }
   assert(await drawn(),'Redraw after viewport resize to '+size.width)
  }
  async function energyVisible(){
   assert(await page.evaluate(()=>{
    const r=document.querySelector('#tutorial').getBoundingClientRect()
    return Array.from(document.querySelectorAll('.teaching')).every(el=>{
     const b=el.getBoundingClientRect()
     return r.bottom<=b.top||r.top>=b.bottom||r.left>=b.right||r.right<=b.left
    })
   }),'Highlighted controls should remain visible at '+page.viewportSize().width)
  }
  const dialog=page.locator('body[data-mode=tutorial] dialog#tutorial[open]')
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
  async function checkFrozen(before){
   await page.keyboard.down('KeyA')
   for(const key of ['KeyJ','KeyE','KeyL','Digit2'])await page.keyboard.press(key)
   await page.clock.fastForward(12000)
   await step()
   await page.keyboard.up('KeyA')
   assert(await dialog.isVisible())
   assert.deepEqual(await page.evaluate(state),before,'Field advanced or accepted gameplay input during the tutorial')
  }
  async function playing(since=0){
   assert(await page.locator('body[data-mode=play]').isVisible())
   assert(await page.locator('#tutorial').isHidden())
   await step()
   const after=await page.evaluate(state)
   assert(after.t>since&&after.t-since<.5,'Play should resume without catching up on tutorial time')
   assert.equal(await saved(),'1')
  }

  await start()
  assert(await dialog.isVisible())
  assert(await page.evaluate(()=>fieldDraws>0),'The field must be drawn behind the guide')
  const initial=await page.evaluate(state)
  assert.equal(initial.t,0)
  assert.equal(initial.enemies.length,0)
  assert.doesNotMatch(await page.locator('#manual').textContent(),/50\s*日/)
  assert.doesNotMatch(await page.locator('#run').textContent(),/\/\s*50/)
  await checkFrozen(initial)
  const steps=8,titles=new Set()
  for(let n=1;n<=steps;n++){
   assert(await dialog.isVisible(),'Missing page '+n)
   const title=await page.locator('#tutorialTitle').innerText()
   const text=await page.locator('#tutorialText').innerText()
   assert(title.trim()&&text.trim())
   assert.doesNotMatch(title+text,/50\s*日|tutorial[A-Z]/)
   if(n===1)assert.match(title+text,/一晩/)
   assert.equal(await page.locator('#tutorialEnergy').isVisible(),n===4)
   if(n===4){
    assert.match(text,/空腹.*スタミナ.*回復/)
    assert.match(text,phone?/調理.*長押し/:/F .*長押し/)
    assert(await page.locator('#status.teaching').isVisible())
    assert(await page.locator('[data-act=cook].teaching').isVisible())
    const [food,efficiency]=await page.evaluate(()=>Array.from(document.querySelector('#tutorialEnergy').rows,
     r=>Array.from(r.cells).slice(1).map(c=>Number(c.textContent.replace('×','')))))
    assert.deepEqual(food,[0,50,100])
    assert.deepEqual(efficiency,await page.evaluate(levels=>levels.map(food=>
     ZGame.staminaCost({food:50},'dodge')/ZGame.staminaCost({food},'dodge')),food))
    await energyVisible()
   }
   titles.add(title)
   if(n===2){
    await press('#tutorialPrev')
    assert.equal(await page.locator('#tutorialTitle').innerText(),[...titles][0])
    await press('#tutorialNext')
    assert.equal(await page.locator('#tutorialTitle').innerText(),title)
   }
   if(phone&&n===3)await rotate({width:844,height:390})
   await step()
   await shot(n)
   if(phone&&n===4){
    for(const [width,height] of [[568,320],[320,568],[375,667],[667,375]]){
     await rotate({width,height})
     await shot('food-'+width)
     await energyVisible()
    }
    await rotate(viewport)
    await shot('food')
    await energyVisible()
   }
   assert.deepEqual(await page.evaluate(state),initial,'Step '+n+' changed the run')
   await press('#tutorialNext')
  }
  assert.equal(titles.size,steps)
  await playing()

  // A replay must freeze an existing encounter, without recreating the player.
  await page.evaluate(()=>live.spawn('walker',live.p.x+4,live.p.z))
  await step()
  for(const skip of [true,false]){
   await press('#pause')
   const encounter=await page.evaluate(state)
   assert.equal(encounter.enemies.length,1)
   await press('#tutorialReplay')
   await checkFrozen(encounter)
   if(skip)await press('#tutorialSkip')
   else for(let i=0;i<steps;i++)await press('#tutorialNext')
   await playing(encounter.t)
  }

  await start(true)
  await playing()
  // Simulate a first visit in this disposable context and skip partway through.
  await page.evaluate(()=>localStorage.removeItem('yaeiwithz.v1.tutorial'))
  await start(true)
  assert(await dialog.isVisible())
  await press('#tutorialNext')
  await press('#tutorialSkip')
  await playing()
  await start(true)
  await playing()
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: first-night tutorial, freeze, navigation, replay, skip and reload')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
