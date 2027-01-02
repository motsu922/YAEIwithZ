// node dev/footfalls.cjs (rig only) or node dev/local.cjs footfalls [--webkit]
'use strict'
const assert=require('node:assert/strict')

function sampleRig(){
 const rates=[]
 for(const hz of [30,60])for(const speed of [3.85,6.35]){
  const actor=window.ZActors.create('player',19),animate=actor.userData.animate
  const sole=new window.THREE.Vector3()
  const feet=[-1,1].map(s=>({boot:actor.getObjectByName('foot'+s),previousZ:null}))
  let airborne=0,clearance=0,slip=0,samples=0
  let previous=0,count=0,highest=0
  // One second to reach steady speed, then ten seconds of measurements.
  for(let i=1;i<=hz*11;i++){
   const side=animate({time:i/hz,speed})
   if(speed===3.85&&i>hz){
    let low=Infinity
    for(const foot of feet){
     // Follow the heel and toe of each boot. At push-off only the toe stays
     // planted, so measure its drift after accounting for player translation.
     low=Math.min(low,foot.boot.localToWorld(sole.set(0,-.113,-.086)).y)
     foot.boot.localToWorld(sole.set(0,-.113,.15))
     low=Math.min(low,sole.y)
     const z=sole.y<.02?sole.z+speed*i/hz:null
     if(z!==null&&foot.previousZ!==null){slip+=Math.abs(z-foot.previousZ);samples++}
     foot.previousZ=z
    }
    if(low<-.003)throw Error('Boot below terrain')
    if(low>.02)airborne++
    clearance=Math.max(clearance,low)
   }
   if(side===0)continue
   if(Math.abs(side)!==1||previous===side)throw Error('Feet did not alternate at '+hz+' Hz')
   previous=side
   if(i<=hz)continue
   const boot=actor.getObjectByName('foot'+side)
   // Sample the lower face of the actual boot pad at touchdown.
   boot.localToWorld(sole.set(0,-.113,.038))
   highest=Math.max(highest,Math.abs(sole.y))
   count++
  }
  for(let i=1;i<=hz;i++)
   if(animate({time:11+i/hz,speed:0})!==0)throw Error('Step while stationary')
  for(let i=1;i<=hz;i++)
   if(animate({time:12+i/hz,speed:8.5,roll:i/hz})!==0)throw Error('Step during roll')
  actor.userData.dispose()
  rates.push({hz,speed,steps:count/10,highest,airborne:airborne/(10*hz),clearance,drift:samples?slip*hz/samples:null})
 }
 return rates
}

function checkRig(rates){
 for(const r of rates){
  assert(Math.abs(r.steps-(r.speed===3.85?3:3.8))<.16,JSON.stringify(r))
  assert(r.highest<.025,'Boot above ground at contact: '+JSON.stringify(r))
  if(r.speed===3.85){
   assert(r.clearance<.04&&r.airborne<.28,'Walking looks like bounding: '+JSON.stringify(r))
   assert(r.drift!==null&&r.drift<.31,'Planted toe slipping in m/s: '+JSON.stringify(r))
  }
 }
 console.log('Alternating boot contacts, steps/s',rates.map(r=>r.hz+' Hz '+r.speed+' m/s '+r.steps))
}

async function game(){
 const {chromium,webkit}=require('playwright')
 const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',isMobile:wk,hasTouch:wk,serviceWorkers:'block',
   viewport:wk?{width:390,height:844}:{width:1240,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  checkRig(await page.evaluate(sampleRig))
  await page.evaluate(()=>{
   const begin=ZGame.start,play=ZSound.play,render=THREE.Scene.prototype.onBeforeRender
   ZGame.start=(...args)=>window.live=begin(...args)
   window.contacts=[];window.sounds=[]
   THREE.Scene.prototype.onBeforeRender=function(renderer,scene,...args){
    const rig=scene.getObjectByName('player')?.userData
    if(rig?.animate&&!rig.observed){
     rig.observed=true
     const animate=rig.animate
     rig.animate=pose=>{
      const foot=animate(pose)
      if(foot)contacts.push([performance.now(),foot])
      return foot
     }
    }
    return render.call(this,renderer,scene,...args)
   }
   ZSound.play=(kind,pan,e,player)=>{
    if(kind==='step')sounds.push([performance.now(),e?.foot])
    return play(kind,pan,e,player)
   }
   document.querySelector('#start').click()
  })
  // Solo startup awaits room discovery before it creates the player.
  await page.waitForSelector('body[data-mode=play] #hud')
  await page.evaluate(()=>{
   Object.assign(live.p,{x:-2,z:3.9,inv:10})
   live.solids=[]
  })
  await page.clock.fastForward(100)
  await page.keyboard.down('KeyD')
  await page.clock.runFor(1050)
  await page.keyboard.up('KeyD')
  const {sounds,contacts}=await page.evaluate(()=>({sounds,contacts}))
  assert(contacts.length>=2&&contacts.length<=4,'Expected about 3 contacts, got '+contacts.length)
  assert(contacts.every(([time],i)=>!i||time>contacts[i-1][0]),'Expected distinct footfalls')
  assert.deepEqual(sounds,contacts,'Each step should sound once on the exact contact frame and side')
  await page.keyboard.press('Space')
  assert(await page.evaluate(()=>live.p.roll>0))
  for(let i=0;i<9;i++)await page.clock.fastForward(100)
  assert.deepEqual(await page.evaluate(()=>window.sounds),sounds,'Steps continued through roll or idle')
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','Matched footstep times and sides',sounds)
 }finally{await browser.close()}
}

if(process.argv[2])game().catch(e=>{console.error(e);process.exitCode=1})
else{
 global.window={THREE:require('../assets/three.min.js')}
 require('../actors.js')
 checkRig(sampleRig())
}
