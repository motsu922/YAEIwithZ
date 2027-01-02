// node dev/local.cjs pacing [--webkit] [--measure]
// A virtual display drives real input, the fixed simulation and the camera.
// Submit only a few frames to WebGL to check buffer sizes on software GPUs.
'use strict'
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')

function virtualDisplay(){
 let now=10000,id=0
 const pending=new Map()
 Object.defineProperty(performance,'now',{value:()=>now})
 window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id}
 window.cancelAnimationFrame=key=>pending.delete(key)
 window.refresh=ms=>{
  now+=ms
  const batch=[...pending.values()]
  pending.clear()
  for(const callback of batch)callback(now)
 }
}

async function measure(){
 const original=THREE.Scene.prototype.onBeforeRender
 let engine
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...rest){
  if(camera.isPerspectiveCamera)engine=renderer
  return original.call(this,renderer,scene,camera,...rest)
 }
 refresh(100)
 THREE.Scene.prototype.onBeforeRender=original
 if(!engine)throw Error('No Three.js frame')
 const phone=matchMedia('(pointer:coarse)').matches
 const render=engine.render.bind(engine)
 let player,samples,from,submit=false,introFrames=0,ticks=0,stepError=0
 // Capture the exact transforms handed to Three without submitting hundreds
 // of renders to a software GPU. Preserve the camera transform for the HUD.
 engine.render=(scene,camera)=>{
  camera.updateMatrixWorld()
  if(!camera.isPerspectiveCamera)return
  if(document.body.dataset.mode==='intro'){introFrames++;return}
  if(document.body.dataset.mode!=='play')return
  if(submit){submit=false;render(scene,camera)}
  player??=scene.getObjectByName('player')
  samples.push({ms:performance.now()-from,x:player.position.x,camera:camera.position.x,ticks})
 }
 const advance=frames=>{for(let i=0;i<frames;i++)refresh(1000/60)}
 advance(120)
 const start=ZGame.start
 let game
 ZGame.start=(...args)=>{
  game=start(...args)
  const tick=game.tick
  game.tick=(dt,...input)=>{
   ticks++;stepError=Math.max(stepError,Math.abs(dt-1/60))
   return tick(dt,...input)
  }
  return game
 }
 const key=type=>document.body.dispatchEvent(new KeyboardEvent(type,{code:'KeyD',key:'d',bubbles:true}))
 const click=id=>document.getElementById(id).click()
 async function run(label,intervals,loops,walk=true){
  samples=[];ticks=0
  // The solo button waits for local discovery even on an offline run.
  await document.getElementById('start').onclick()
  // Straight, level route through the clearing, no collision or sprint cost.
  Object.assign(game.p,{x:-3.7,z:4,a:Math.PI/2})
  from=performance.now()
  if(walk)key('keydown')
  for(let i=0;i<loops;i++)for(const ms of intervals)refresh(ms)
  if(walk)key('keyup')
  const rows=samples.filter(s=>s.ms>600) // allow the follow camera to settle
  if(rows.length<2)throw Error('Game stopped rendering on '+label)
  const first=rows[0],last=rows.at(-1),speed=walk?3.85:0
  let gap=0,bodyError=0,cameraError=0,slip=0,tickDrift=0
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],ms=b.ms-a.ms
   gap=Math.max(gap,ms)
   tickDrift=Math.max(tickDrift,Math.abs(b.ticks-b.ms*.06))
   bodyError=Math.max(bodyError,Math.abs((b.x-a.x)*1000/ms-speed))
   cameraError=Math.max(cameraError,Math.abs((b.camera-a.camera)*1000/ms-speed))
   slip=Math.max(slip,Math.abs((b.x-b.camera)-(a.x-a.camera)))
  }
  click('pause');click('back')
  const round=v=>Number(v.toFixed(4))
  return {label,fps:round((rows.length-1)*1000/(last.ms-first.ms)),maxGapMs:round(gap),
   ticksPerSec:round(last.ticks*1000/last.ms),tickDrift:round(tickDrift),
   bodyError:round(bodyError),cameraError:round(cameraError),slipMm:round(1000*slip)}
 }
 async function loadCheck(){
  samples=[];ticks=0;from=performance.now()
  await document.getElementById('start').onclick()
  function sample(label){
   submit=true
   advance(3)
   if(submit||!engine.info.render.calls)throw Error('No WebGL draw during '+label)
   const size=engine.getDrawingBufferSize(new THREE.Vector2()),gl=engine.getContext()
   if(gl.drawingBufferWidth!==size.x||gl.drawingBufferHeight!==size.y)throw Error('Unexpected WebGL buffer')
   const box=engine.domElement.getBoundingClientRect()
   return {label,ratio:engine.getPixelRatio(),width:size.x,height:size.y,pixels:size.x*size.y,
    cssWidth:box.width,cssHeight:box.height}
  }
  advance(60)
  const normal=sample('normal')
  // Exactly ten live walkers just beyond arm's reach. Let them move
  // under the actual AI, protecting the observer against accidental bites.
  game.p.inv=30
  for(let i=0;i<10;i++)game.spawn('walker',game.p.x+(i%5-2)*1.2,game.p.z+3+Math.floor(i/5)*1.3)
  advance(120)
  const crowded=sample('crowded')
  game.enemies.length=0
  advance(5*60)
  const grace=sample('quiet 5s')
  advance(2*60)
  const restored=sample('quiet 7s')
  return [normal,crowded,grace,restored]
 }
 const results=[await run('60 jitter',[13,20,17,16,12,22],20)]
 for(const hz of [60,90,120,144])results.push(await run(String(hz),[1000/hz],hz*2))
 results.push(await run('idle',[1000/60],120,false))
 return {results,phone,dpr:devicePixelRatio,introFps:introFrames/2,load:phone?await loadCheck():null,stepError}
}

async function check(browser,url,mobile){
 const page=await browser.newPage({locale:'ja-JP',isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',
  deviceScaleFactor:mobile?3:1,viewport:mobile?{width:390,height:844}:{width:1240,height:720}})
 try{
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.addInitScript(virtualDisplay)
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  const {results,phone,dpr,introFps,load,stepError}=await page.evaluate(measure)
  console.log(browser.browserType().name(),mobile?'phone':'desktop','DPR',dpr,'intro FPS',introFps)
  console.log('virtual Hz, game draws/s, fixed simulation steps and maximum motion errors (m/s)')
  console.table(results)
  if(load)console.table(load)
  assert.deepEqual(errors,[])
  if(process.argv.includes('--measure'))return
  assert.equal(phone,mobile)
  assert.equal(stepError,0,'Each simulation tick must remain exactly 1/60 second')
  if(mobile){
   assert.equal(dpr,3)
   assert(Math.abs(introFps-12)<1)
   const [normal,crowded,grace,restored]=load
   for(const r of load){
    assert(r.ratio>0&&r.ratio<=1.28&&r.pixels<=540000,JSON.stringify(r))
    assert.equal(r.cssWidth,390)
    assert.equal(r.cssHeight,844)
    assert(Math.abs(r.width-r.ratio*390)<1&&Math.abs(r.height-r.ratio*844)<1,JSON.stringify(r))
   }
   assert(normal.ratio>1)
   assert(crowded.ratio<=.96&&crowded.pixels<normal.pixels)
   assert.equal(grace.pixels,crowded.pixels,'Avoid rapid switching during a lull')
   assert.equal(restored.pixels,normal.pixels,'Recover after six quiet seconds')
  }
  for(const r of results){
   assert(Math.abs(r.fps-(mobile?30:60))<1,JSON.stringify(r))
   assert(r.maxGapMs<=(mobile?35:23),JSON.stringify(r))
   assert(Math.abs(r.ticksPerSec-60)<1&&r.tickDrift<=1,JSON.stringify(r))
   // At steady speed, each frame should keep the follow distance within
   // half a millimetre of the previous one, even with irregular timestamps.
   assert(r.bodyError<.002&&r.cameraError<.03&&r.slipMm<.5,JSON.stringify(r))
  }
 }finally{await page.close()}
}

async function main(){
 const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  if(!wk)await check(browser,url,false)
  await check(browser,url,true)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
