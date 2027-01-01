// node dev/local.cjs last-shot [--webkit] [--brute] [--fall] [--wide]
const {webkit,chromium}=require('playwright')
const path=require('node:path'),assert=require('node:assert/strict')
const url=new URL(process.argv[2]),flag=k=>process.argv.includes('--'+k)
assert.equal(url.hostname,'127.0.0.1')
async function main(){
 const wk=flag('webkit'),wide=flag('wide'),fall=flag('fall'),kind=flag('brute')?'brute':flag('runner')?'runner':'walker'
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',hasTouch:wk,isMobile:wk,serviceWorkers:'block',
   viewport:wide?{width:844,height:390}:wk?{width:390,height:844}:{width:1100,height:665}})
  const errors=[]
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  const label=(wide?'wide':wk?'phone':'desk')+'-'+(fall?'fall':kind)
  const shot=name=>page.screenshot({path:path.join(__dirname,label+'-'+name+'.jpg'),quality:94})
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  const link=page.locator('#intro .toYaei')
  assert.equal(await link.getAttribute('href'),'https://yaei-wild-camp-922.web.app/')
  assert(await link.isVisible())
  await shot('intro')
  const end=await page.evaluate(({kind,fall})=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.live=start(...args)
   const render=THREE.Scene.prototype.onAfterRender
   THREE.Scene.prototype.onAfterRender=function(renderer,scene,camera,...args){
    if(camera.isPerspectiveCamera)window.world=scene
    return render.call(this,renderer,scene,camera,...args)
   }
   document.querySelector('#start').click()
   const p=live.p
   Object.assign(p,{x:0,z:4.9,a:0,inv:0,vaccine:0})
   live.t=38
   if(fall)Object.assign(p,{hp:1,dropFrom:4,y:.01,vy:-2})
   else{
    const e=live.spawn(kind,kind==='runner'?0:kind==='brute'?-1.05:1.05,kind==='runner'?5.96:4.9)
    e.windup=.01
   }
   for(let i=0;i<70&&!live.result;i++)live.tick(1/60)
   return {t:live.t,reason:live.reason,kind:live.biter?.kind}
  },{kind,fall})
  assert.equal(end.reason,fall?'fall':'bite')
  if(!fall)assert.equal(end.kind,kind)
  const tick=async n=>{for(let i=0;i<n;i++)await page.clock.fastForward(100)}
  await tick(1)
  assert.equal(await page.getAttribute('body','data-mode'),'dying')
  await tick(6);await shot('grab')
  await tick(4);await shot('impact')
  if(!fall){
   const gap=await page.evaluate(()=>{
    const biter=world.getObjectByName(live.biter.kind)
    const jaw=biter.getObjectByName('head').localToWorld(new THREE.Vector3(0,.022,.102))
    const chest=world.getObjectByName('player').getObjectByName('body')
    return Math.min(...[-1,1].map(side=>chest.localToWorld(new THREE.Vector3(side*.123,.413,.114)).distanceTo(jaw)))
   })
   assert(gap<.003,'Jaw missed the shoulder by '+gap)
  }
  assert.equal(await page.locator('#panel').isVisible(),false)
  await tick(9)
  assert.equal(await page.getAttribute('body','data-mode'),'dying')
  assert.match(await page.locator('#world').evaluate(el=>getComputedStyle(el).filter),/grayscale\(1\)/)
  await shot('mono')
  await tick(12)
  await page.waitForTimeout(850)
  await shot('failed')
  assert.equal(await page.getAttribute('body','data-mode'),'lose')
  assert.equal(await page.evaluate(()=>live.t),end.t)
  for(const sel of ['.failedMark','#go','#back','#panel .shareX','#panel .openRanks','#panel .toYaei']){
   const b=await page.locator(sel).boundingBox()
   assert(b&&b.y>=0&&b.y+b.height<=page.viewportSize().height+1&&b.x>=0&&b.x+b.width<=page.viewportSize().width+1,sel+JSON.stringify(b))
  }
  await page.evaluate(()=>document.querySelector('#go').click())
  await tick(1)
  assert.equal(await page.getAttribute('body','data-mode'),'play')
  assert.equal(await page.locator('.toYaei:visible').count(),0)
  assert.equal(await page.locator('#world').evaluate(el=>getComputedStyle(el).filter),'none')
  assert.deepEqual(errors,[])
  console.log(label,'OK: real fatal hit, frozen score, contact, grayscale, FAILED, retry')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
