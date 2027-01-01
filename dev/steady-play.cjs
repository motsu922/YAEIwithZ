// node dev/local.cjs steady-play [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')

function observe(){
 const start=ZGame.start,render=THREE.Scene.prototype.onBeforeRender
 ZGame.start=(...args)=>window.live=start(...args)
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...rest){
  if(camera.isPerspectiveCamera){window.field=scene;window.eye=camera}
  return render.call(this,renderer,scene,camera,...rest)
 }
 document.querySelector('#start').click()
}
function prepare(){
 Object.assign(live.p,{x:0,z:3.1,a:0,inv:30})
 window.placeTarget=(x,z)=>{
  live.enemies.length=0
  window.walker=live.spawn('walker',x,z)
  // Keep the target in view without letting a bite interrupt input tests.
  walker.pace=0
 }
 window.aimState=()=>{
  const p=live.p,delta=Math.atan2(walker.x-p.x,walker.z-p.z)-p.a
  const marker=field.getObjectByName('steady-aim')
  let visible=false
  if(marker?.visible){
   const point=marker.getWorldPosition(new THREE.Vector3()).project(eye)
   visible=Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))<=1
   for(let m=marker.parent;m;m=m.parent)if(!m.visible)visible=false
  }
  return {angle:p.a,error:Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta))),visible,
   focused:p.focusId===walker.id,locked:!!p.onTarget,ammo:p.ammo,dead:!!walker.dead}
 }
 placeTarget(2.35,5.45)
}

async function main(){
 const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 const viewport=wk?{width:390,height:844}:{width:1240,height:720}
 try{
  const page=await browser.newPage({viewport,locale:'ja-JP',isMobile:wk,hasTouch:wk,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  const shot=name=>page.screenshot({path:path.join(__dirname,(wk?'phone':'desk')+'-steady-'+name+'.jpg'),quality:92})
  const read=()=>page.evaluate(()=>aimState())
  const advance=async(n=1,ms=100)=>{for(let i=0;i<n;i++)await page.clock.fastForward(ms)}
  const lock=async()=>{
   let state=await read()
   for(let i=0;i<40&&!state.locked;i++){
    await advance()
    state=await read()
   }
   assert(state.focused&&state.locked&&state.visible&&state.error<.15,'No visible lock: '+JSON.stringify(state))
   return state
  }
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  await page.evaluate(observe)
  await page.waitForFunction(()=>!!window.live,null,{polling:50})
  await page.evaluate(prepare)
  await advance(5)
  const axe=await read()
  assert(!axe.focused&&!axe.locked&&!axe.visible&&axe.angle===0)
  if(wk)await page.locator('[data-act=swap]').tap()
  else await page.keyboard.press('Digit2')
  await advance(1,140)
  const early=await read()
  assert(await page.evaluate(()=>live.p.weapon==='pistol'))
  assert(!early.focused&&!early.locked&&early.angle===0,'Premature turn')
  await advance(1,140)
  const turn=await read()
  assert(turn.focused&&!turn.locked&&turn.error<early.error&&turn.error>.05,
   'Turn must be gradual: '+JSON.stringify(turn))
  await shot('turn')
  const aimed=await lock()
  await advance(4)
  assert.equal((await read()).ammo,axe.ammo,'Staying on target must never fire')
  await shot('lock')
  await page.keyboard.down('KeyA')
  await advance()
  await page.keyboard.up('KeyA')
  const moving=await read()
  assert(!moving.focused&&!moving.locked&&!moving.visible,'Movement must clear the lock')
  await lock()
  // Hover takes priority without requiring a shot. Leave the cursor still.
  await page.mouse.move(viewport.width*.24,viewport.height*.5)
  await advance(3)
  const manual=await read()
  assert(!manual.focused&&!manual.locked&&Math.sin(manual.angle)<-.65,
   'Cursor lost priority: '+JSON.stringify(manual))
  await shot('manual')
  const restored=await lock()
  assert.equal(restored.ammo,axe.ammo)
  // Keep the old target in plain sight and bring a slightly closer threat
  // in from the opposite side. The lock should switch before the muzzle turns.
  const closer=await page.evaluate(()=>{
   window.farWalker=walker
   window.walker=live.spawn('walker',live.p.x-1.8,live.p.z+2.35)
   walker.pace=0
   return ZGame.dist(live.p,walker)<ZGame.dist(live.p,farWalker)
  })
  assert(closer)
  await advance()
  const changing=await read()
  assert(changing.focused&&changing.visible&&!changing.locked&&changing.error>.5,
   'Closer off-axis walker should take over the reticle: '+JSON.stringify(changing))
  const nearest=await lock()
  assert.equal(nearest.ammo,axe.ammo,'Switching targets must not fire')
  assert(await page.evaluate(()=>{
   const mark=field.getObjectByName('steady-aim').position
   return Math.hypot(mark.x-walker.x,mark.z-walker.z)<.01&&!farWalker.dead&&farWalker.hp===farWalker.max
  }),'The reticle must move to the nearer walker while both are alive')
  await shot('nearest')
  if(wk)await page.locator('[data-act=attack]').tap()
  else await page.keyboard.press('KeyJ')
  await advance()
  const fired=await read()
  assert(fired.dead&&fired.ammo===axe.ammo-1,'Fire input must hit the focused walker once')
  assert(await page.evaluate(()=>!farWalker.dead&&farWalker.hp===farWalker.max),'Only the nearer walker should be hit')
  await shot('hit')
  await page.evaluate(()=>{
   Object.assign(live.p,{x:0,z:3.1,a:Math.PI})
   placeTarget(0,-2.1) // looking directly through the tent
  })
  await advance(10)
  const blocked=await read()
  assert(!blocked.focused&&!blocked.locked&&!blocked.visible,'Must not aim through cover')
  await page.evaluate(()=>{
   live.t=90;live.fire=0;live.rush=true
   Object.assign(live.p,{a:Math.atan2(-2.55,-3),lantern:false})
   placeTarget(-2.55,.1)
  })
  await advance(8)
  assert(await page.evaluate(()=>!live.sight(walker)&&live.limit(live.p.a,5)>ZGame.dist(live.p,walker)))
  assert(!(await read()).focused,'Unlit target selected at night')
  await page.keyboard.press('KeyL')
  await advance(8)
  assert(await page.evaluate(()=>live.p.lantern&&live.blackout&&!live.sight(walker)))
  assert(!(await read()).focused,'A lantern alone cannot restore aim after the fire dies')
  await page.evaluate(()=>{live.fire=50})
  const relit=await lock()
  assert.equal(relit.ammo,fired.ammo)
  await shot('night')
  // A held manual drag stays authoritative beyond the hover timeout.
  await page.mouse.move(viewport.width*.76,viewport.height*.51)
  await page.mouse.down()
  await page.mouse.move(viewport.width*.67,viewport.height*.63)
  await advance(8)
  const drag=await read()
  await page.mouse.up()
  assert(!drag.focused&&!drag.locked&&!drag.dead&&Math.sin(drag.angle)>.3,
   'Manual fire was overridden during a drag: '+JSON.stringify(drag))
  await advance(6)
  await page.evaluate(()=>{
   live.p.arsenal.push('shotgun');live.p.shells=4
   live.action('swap','shotgun')
   live.p.a=0
   placeTarget(0,6.5)
  })
  await advance(4)
  const edges=()=>page.evaluate(()=>field.children.filter(m=>m.name==='shotgun-edge'&&m.visible)
   .map(m=>m.rotation.y-live.p.a))
  const fan=await edges()
  assert.equal(fan.length,2)
  assert.ok(Math.abs(fan[1]-fan[0]-Math.PI/6)<1e-7)
  await shot('shotgun')
  await page.keyboard.press('Digit2')
  await advance()
  assert.deepEqual(await edges(),[])
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK: gradual aim, movement, manual override, nearest retarget, deliberate shot, cover and visibility',
   [early,turn,aimed].map(s=>Math.round(s.error*180/Math.PI)))
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
