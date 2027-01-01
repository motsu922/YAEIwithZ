// Capture the actual WebGL frames of a sideways walk, before compositing HUD.
// node dev/local.cjs walk-view [--live] [--wide] [--sprint] [--film --stall] [--before]
const {webkit}=require('playwright'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const url=new URL(process.argv[2]),flag=k=>process.argv.includes('--'+k)
assert.equal(url.hostname,'127.0.0.1')
async function run(){
 const browser=await webkit.launch()
 try{
  const page=await browser.newPage({viewport:flag('wide')?{width:844,height:390}:{width:390,height:844},
   locale:'ja-JP',isMobile:true,hasTouch:true,serviceWorkers:'block',deviceScaleFactor:2})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const before=flag('before'),film=flag('film')
  // Use the pre-fix rig and renderer, the same terrain seed and identical
  // input to compare motion. No historical code is loaded over the network.
  await page.route('**/*',r=>{
   const dest=new URL(r.request().url())
   if(dest.origin!==url.origin)return r.abort()
   const file=dest.pathname.split('/').at(-1)
   if(before&&['actors.js','view.js'].includes(file)){
    const body=require('node:child_process').execFileSync('git',['-C',path.join(__dirname,'..'),'show','42e5a67:'+file])
    return r.fulfill({body,contentType:'text/javascript'})
   }
   return r.continue()
  })
  await page.addInitScript(()=>{
   let seed=502
   Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  })
  const live=flag('live')
  if(!live)await page.addInitScript(()=>{
   let now=10000,serial=0
   const waiting=new Map()
   Object.defineProperty(performance,'now',{value:()=>now})
   window.requestAnimationFrame=fn=>{waiting.set(++serial,fn);return serial}
   window.cancelAnimationFrame=id=>waiting.delete(id)
   window.pump=ms=>{
    now+=ms
    const frames=[...waiting.values()]
    waiting.clear()
    for(const fn of frames)fn(now)
   }
  })
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  const count=film?100:20
  await page.evaluate(({live,sprint,count,cached})=>{
   const scale=1.5,crop=190,w=crop*scale,h=144*scale
   const film=window.film=document.createElement('canvas')
   const columns=count===20?5:10
   film.width=w*columns;film.height=h*count/columns
   const ctx=film.getContext('2d'),samples=window.samples=[]
   const render=THREE.Scene.prototype.onAfterRender
   let start,prev,frame=0,shadowTime=-1
   // Force sparse shadow updates to exercise the same path as a moving
   // infected when the player is stationary, independent of shadow cadence.
   if(cached)THREE.Scene.prototype.onBeforeRender=function(renderer,scene,camera){
    if(window.game&&camera.isPerspectiveCamera)renderer.shadowMap.needsUpdate=frame%12===0
   }
   THREE.Scene.prototype.onAfterRender=function(renderer,scene,camera,...rest){
    render.call(this,renderer,scene,camera,...rest)
    if(!window.game||!camera.isPerspectiveCamera||samples.length===count)return
    const now=performance.now()
    const sun=scene.children.find(o=>o.isDirectionalLight)
    const shadow=sun.shadow.camera.position.x
    if(shadow!==prev){prev=shadow;shadowTime=now}
    start??=now
    if(++frame<=(live?12:18))return
    if(!live&&count===20&&frame%2)return
    const hero=scene.getObjectByName('player')
    // Measure the actual skinning palette used for the draw, not just
    // the group position. The two can disagree after a shadow pass.
    const sk=hero.children[0].skeleton
    const hip=new THREE.Matrix4().multiplyMatrices(sk.bones[0].matrixWorld,sk.boneInverses[0])
    const err=Math.hypot(...[12,13,14].map(i=>sk.boneMatrices[i]-hip.elements[i]))
    const v=hero.position.clone();v.y+=.8;v.project(camera)
    const canvas=renderer.domElement,index=samples.length
    const cx=canvas.width*(1+v.x)/2,cy=canvas.height*(1-v.y)/2
    const x=index%columns*w,y=Math.floor(index/columns)*h
    const ratio=renderer.getPixelRatio()/1.65
    ctx.drawImage(canvas,(canvas.width-crop*ratio)/2,cy-72*ratio,crop*ratio,144*ratio,x,y,w,h)
    if(count===20){
     ctx.fillStyle='#071720';ctx.fillRect(x,y,110,19)
     ctx.fillStyle=now===shadowTime?'#ffee44':'#eeeeee';ctx.font='13px monospace'
     ctx.fillText(index+'  '+Math.round(now-start)+'ms',x+7,y+14)
    }
    samples.push({t:Math.round(now-start),cx:cx/ratio,ratio,err,offset:hero.position.x-(shadow+10),stale:now!==shadowTime})
   }
   const create=ZGame.start
   ZGame.start=(...args)=>window.game=create(...args)
   document.querySelector('#start').click()
   Object.assign(game.p,{x:-3,z:4.9,a:Math.PI/2,inv:60})
   if(sprint)document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,code:'ShiftLeft'}))
   document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,code:'KeyD'}))
  },{live,sprint:flag('sprint'),count,cached:flag('cached')})
  if(!live)await page.evaluate(({count,stall})=>{
   // Give both versions the same stream of frame times and one optional
   // 80 ms stall. WebGL still renders every frame, including all shadows.
   for(let i=0;i<18+(count===20?40:count);i++)pump(stall&&i===61?80:16)
  },{count,stall:flag('stall')})
  else await page.waitForFunction(count=>samples.length===count,count)
  const {data,rows}=await page.evaluate(movie=>({data:film.toDataURL(movie?'image/jpeg':'image/png',.94).split(',')[1],rows:samples}),film)
  assert.equal(rows.length,count)
  const missed=rows.map((r,i)=>r.err>.0001?i+1:0).filter(Boolean)
  console.log('Out-of-date poses',missed.length,'at',missed.slice(0,16),'max offset (cm)',(Math.max(...rows.map(r=>r.err))*100).toFixed(2))
  if(!before)assert.deepEqual(missed,[],'Bones and the rendered skin must agree in every frame')
  if(!live&&!before){
   if(flag('cached'))assert.ok(rows.some(r=>r.stale),'Expected cached shadows')
   else assert.ok(rows.every(r=>!r.stale),'A moving silhouette must never use the previous frame')
   assert.ok(rows.every(r=>r.ratio===1),'Keep full resolution during a smooth walk')
  }
  const label='walk-'+(live?'live':flag('stall')?'stall':'step')+(flag('wide')?'-wide':'')+(flag('sprint')?'-sprint':'')+(flag('cached')?'-cached':'')+(flag('before')?'-before':'')
  fs.writeFileSync(path.join(__dirname,label+(film?'.jpg':'.png')),Buffer.from(data,'base64'))
  assert.deepEqual(errors,[])
  if(film){
   console.log(label,count,'frames, reused shadow maps',rows.filter(r=>r.stale).length)
   if(flag('stall'))assert.equal(rows.findIndex((r,i)=>i>0&&r.t-rows[i-1].t>=75),43)
   return
  }
  console.log(label,'time (ms)',rows.map(r=>r.t).join(' '),'\nbody screen X',rows.map(r=>r.cx.toFixed(1)).join(' '),'\nbody minus shadow centre (m)',rows.map(r=>r.offset.toFixed(2)).join(' '))
  console.log('render scales',Array.from(new Set(rows.map(r=>r.ratio))))
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
