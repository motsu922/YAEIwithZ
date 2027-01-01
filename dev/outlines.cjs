// node dev/local.cjs outlines [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['yaei-wild-camp-922.web.app','motsu922.github.io'].includes(url.hostname))
async function main(){
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',isMobile:phone,hasTouch:phone,
   viewport:phone?{width:390,height:844}:{width:960,height:600}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error'&&!e.location().url.endsWith('favicon.ico'))errors.push(e.text())})
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  // Test both sides of the light boundary in a single rendered frame.
  await page.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>{
    window.live=start(...args)
    window.land=args[4]
    land.roots.length=0
    for(const [kind,x,z] of [['branch',-1.85,3.8],['root',2.25,6.3]]){
     land.roots.push({kind,x,z,r:1.4,dx:1,dz:0,half:1.15})
    }
    live.items.length=0
    live.p.inv=90
    const tick=live.tick
    live.tick=(...input)=>{tick(...input);live.enemies.length=0}
    return live
   }
   document.querySelector('#start').click()
  })
  await page.waitForFunction(()=>!!window.live,null,{polling:50})
  const sample=async (name,t,lit,fire,cliff=false)=>{
   await page.evaluate(({t,lit,fire,cliff})=>{
    live.t=t;live.p.lantern=lit;live.fire=fire
    if(cliff){
     const c=land.cliffs[0]
     Object.assign(live.p,{x:c.x,z:c.z,y:c.h})
    }
   },{t,lit,fire,cliff})
   for(let i=0;i<(cliff?10:5);i++)await page.clock.fastForward(140)
   const shot=await page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-outline-'+name+'.png')})
   return page.evaluate(async src=>{
    const img=new Image()
    img.src='data:image/png;base64,'+src
    await img.decode()
    const w=img.width,h=img.height,c=document.createElement('canvas')
    c.width=w;c.height=h
    const ctx=c.getContext('2d')
    ctx.drawImage(img,0,0)
    const pixels=ctx.getImageData(0,0,w,h).data,count=[0,0]
    for(let y=Math.floor(h*.37);y<h*(w>h?.815:.7);y++)for(let x=0;x<w;x++){
     const i=(y*w+x)*4
     if(pixels[i]>202&&pixels[i+1]<49&&pixels[i+2]<42)count[+(x>w*.5)]++
    }
    return count
   },shot.toString('base64'))
  }
  const dusk=await sample('dusk',0,false,50)
  const dark=await sample('dark',70,false,0)
  const out=await sample('out',71,true,0)
  const morning=await sample('morning',181,true,0)
  const lamp=await sample('lamp',71,true,50)
  const fire=await sample('fire',72,false,50)
  const cliff=await sample('cliff',1,false,50,true)
  console.log(phone?'WebKit':'Edge',{dusk,dark,out,morning,lamp,fire,cliff})
  assert.deepEqual(errors,[])
  for(const bright of [dusk,lamp,cliff])assert(bright.every(n=>n>25))
  for(const unlit of [dark,out,morning])assert.deepEqual(unlit,[0,0])
  assert(fire[0]>25&&fire[1]===0)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
