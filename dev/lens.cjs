// node dev/local.cjs lens [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')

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
  const advance=async n=>{for(let i=0;i<n;i++)await page.clock.fastForward(150)}
  const shot=(suffix='')=>page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-lens'+suffix+'.jpg'),quality:92})
  const lens=page.locator('#bloodLens')
  const opacity=()=>lens.evaluate(el=>el.hidden?0:Number(getComputedStyle(el).opacity))
  const inspect=async()=>{
   const result=await lens.evaluate(el=>{
    const {width:w,height:h}=el
    const pixels=el.getContext('2d').getImageData(0,0,w,h).data
    let painted=0,center=0
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(pixels[(y*w+x)*4+3]){
     painted++
     if(x>=w*.3&&x<w*.7&&y>=h*.3&&y<h*.7)center++
    }
    return {painted,center,pointer:getComputedStyle(el).pointerEvents}
   })
   assert(result.painted>0,'Blood must be drawn on the lens')
   assert.equal(result.center,0,'Center 40% must stay clear')
   assert.equal(result.pointer,'none')
   return opacity()
  }
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  assert.equal(await opacity(),0,'Title must be clean')
  await page.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.live=start(...args)
   document.querySelector('#start').click()
   live.p.inv=60
  })
  // Approach 50 HP without any single injury of 30 or more.
  const setHP=async hp=>{
   await page.evaluate(hp=>{live.p.hp=hp},hp)
   await advance(5)
  }
  await setHP(75)
  await setHP(50)
  assert.equal(await opacity(),0)
  await setHP(30)
  const wounded=await inspect()
  assert(wounded>0)
  await shot()
  await setHP(7)
  const critical=await inspect()
  assert(critical>wounded,'Lower HP should intensify the effect')
  await shot('-critical')
  await page.keyboard.down('KeyQ')
  await advance(7)
  assert(await page.evaluate(()=>live.p.bleeding&&live.p.kit===1))
  await advance(2)
  await page.keyboard.up('KeyQ')
  await advance(4)
  assert(await page.evaluate(()=>live.p.bandaged&&!live.p.bleeding&&live.p.hp===53))
  const fading=await opacity()
  assert(fading>0&&fading<critical,'Treatment should fade the blood gradually')
  await advance(15)
  assert.equal(await opacity(),0,'Bandaged wound must clear the lens')
  await page.evaluate(()=>{live.p.hp=100;live.p.vaccine=1;live.p.inv=0;live.enemies.length=0})
  await advance(2)
  await page.evaluate(()=>{live.spawn('walker',live.p.x+1,live.p.z).windup=.08})
  await advance(3)
  assert(await page.evaluate(()=>live.p.hp===65&&!live.p.vaccine))
  assert(await inspect()>0,'A vaccine-protected bite is still a severe injury')
  await page.evaluate(()=>{
   for(const id of ['pause','back','start'])document.getElementById(id).click()
  })
  await advance(2)
  assert(await page.evaluate(()=>live.p.hp===100&&document.body.dataset.mode==='play'))
  assert.equal(await opacity(),0,'Fresh run must start clean')
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: blood lens, clear center, treatment, bite, restart',{wounded,critical,fading})
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
