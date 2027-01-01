// node dev/local.cjs pacing [--webkit] [--measure]
// A virtual display drives the real input, game loop, interpolation and camera.
// This tests scheduling and motion continuity, not device GPU throughput.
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

function measure(){
 const original=THREE.Scene.prototype.onBeforeRender
 let engine
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera,...rest){
  if(camera.isPerspectiveCamera)engine=renderer
  return original.call(this,renderer,scene,camera,...rest)
 }
 refresh(50)
 THREE.Scene.prototype.onBeforeRender=original
 if(!engine)throw Error('No Three.js frame')
 let player,samples,from
 // Capture the exact transforms handed to Three without submitting hundreds
 // of renders to a software GPU. Preserve the camera transform for the HUD.
 engine.render=(scene,camera)=>{
  camera.updateMatrixWorld()
  if(document.body.dataset.mode!=='play'||!camera.isPerspectiveCamera)return
  player??=scene.getObjectByName('player')
  samples.push({ms:performance.now()-from,x:player.position.x,camera:camera.position.x})
 }
 const start=ZGame.start
 let game
 ZGame.start=(...args)=>game=start(...args)
 const key=type=>document.body.dispatchEvent(new KeyboardEvent(type,{code:'KeyD',key:'d',bubbles:true}))
 const click=id=>document.getElementById(id).click()
 function run(label,intervals,loops,walk=true){
  samples=[]
  click('start')
  // Straight, level route through the clearing, no collision or sprint cost.
  Object.assign(game.p,{x:-3.7,z:4,a:Math.PI/2})
  from=performance.now()
  if(walk)key('keydown')
  for(let i=0;i<loops;i++)for(const ms of intervals)refresh(ms)
  if(walk)key('keyup')
  const rows=samples.filter(s=>s.ms>600) // allow the follow camera to settle
  if(rows.length<2)throw Error('Game stopped rendering on '+label)
  const first=rows[0],last=rows.at(-1),speed=walk?3.85:0
  let gap=0,bodyError=0,cameraError=0,slip=0
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],ms=b.ms-a.ms
   gap=Math.max(gap,ms)
   bodyError=Math.max(bodyError,Math.abs((b.x-a.x)*1000/ms-speed))
   cameraError=Math.max(cameraError,Math.abs((b.camera-a.camera)*1000/ms-speed))
   slip=Math.max(slip,Math.abs((b.x-b.camera)-(a.x-a.camera)))
  }
  click('pause');click('back')
  const round=v=>Number(v.toFixed(4))
  return {label,fps:round((rows.length-1)*1000/(last.ms-first.ms)),maxGapMs:round(gap),
   bodyError:round(bodyError),cameraError:round(cameraError),slipMm:round(1000*slip)}
 }
 const results=[run('60 jitter',[13,20,17,16,12,22],20)]
 for(const hz of [60,90,120,144])results.push(run(String(hz),[1000/hz],hz*2))
 if(matchMedia('(pointer:coarse)').matches)results.push(run('idle',[1000/60],120,false))
 return results
}

async function main(){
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
  await page.addInitScript(virtualDisplay)
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  const results=await page.evaluate(measure)
  console.log(wk?'WebKit':'Edge','virtual Hz, game draws/s and maximum motion errors (m/s)')
  console.table(results)
  assert.deepEqual(errors,[])
  if(process.argv.includes('--measure'))return
  for(const r of results){
   const idle=r.label==='idle'
   assert(Math.abs(r.fps-(idle?30:60))<1,JSON.stringify(r))
   assert(r.maxGapMs<=(idle?35:23),JSON.stringify(r))
   // At steady speed, each frame should keep the follow distance within
   // half a millimetre of the previous one, even with irregular timestamps.
   assert(r.bodyError<.002&&r.cameraError<.03&&r.slipMm<.5,JSON.stringify(r))
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
