// node dev/local.cjs fullscreen [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const nativeMode=process.argv.includes('--native')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))

// Simulate Fullscreen API responses, never change the developer's actual display.
function installAPI(enabled){
 let active=null
 Object.defineProperties(document,{
  fullscreenEnabled:{value:enabled},webkitFullscreenEnabled:{value:false},
  fullscreenElement:{get:()=>active},webkitFullscreenElement:{get:()=>null}
 })
 const calls=window.fullscreenCalls=[]
 window.changeFullscreen=value=>{
  active=value?document.documentElement:null
  document.dispatchEvent(new Event('fullscreenchange'))
 }
 Element.prototype.requestFullscreen=enabled?async function(options){
  calls.push({target:this.tagName,navigationUI:options?.navigationUI})
  changeFullscreen(true)
 }:undefined
 Element.prototype.webkitRequestFullscreen=undefined
 document.exitFullscreen=enabled?async()=>{
  calls.push('exit')
  changeFullscreen(false)
 }:undefined
}

async function checkButton(page,playing){
 const result=await page.evaluate(playing=>{
  const b=document.querySelector('#fullscreen')
  const {left,right,top,bottom,width,height}=b.getBoundingClientRect()
  const x=left+width/2,y=top+height/2
  const issues=[]
  if(width<=0||height<=0||left<0||top<0||right>innerWidth||bottom>innerHeight||
    !b.contains(document.elementFromPoint(x,y)))issues.push('not tappable')
  for(const id of playing?['pause','radar','sound']:['language','sound']){
   const r=document.getElementById(id).getBoundingClientRect()
   if(!r.width||!r.height)issues.push('missing '+id)
   if(r.right>left+.5&&r.left<right-.5&&r.bottom>top+.5&&r.top<bottom-.5)
    issues.push('overlaps '+id)
  }
  return {issues,x,y}
 },playing)
 assert.deepEqual(result.issues,[],playing?'in game':'intro')
 return result
}

async function exercise(page,playing){
 const tap=async()=>{
  const {x,y}=await checkButton(page,playing)
  await page.touchscreen.tap(x,y)
  await page.clock.fastForward(120)
 }
 const mode=()=>page.locator('body').getAttribute('data-mode')
 const pressed=()=>page.locator('#fullscreen').getAttribute('aria-pressed')
 const guide=page.locator('#screenGuide')
 await tap()
 if(wk){
  assert(await guide.isVisible(),'Unsupported iPhone should show Safari help')
  assert.match(await guide.innerText(),/ツールバーを非表示/)
  if(playing){
   const before=await page.evaluate(()=>live.t)
   await page.clock.fastForward(160)
   assert.equal(await page.evaluate(()=>live.t),before,'Help must pause gameplay')
  }
  await page.locator('#screenClose').tap({timeout:3500})
  await page.clock.fastForward(100)
  assert(await guide.isHidden())
  assert.deepEqual(await page.evaluate(()=>fullscreenCalls),[])
 }else{
  assert.equal(await pressed(),'true')
  assert(await guide.isHidden())
  if(nativeMode)assert(await page.evaluate(()=>document.fullscreenElement===document.documentElement))
  await tap()
  assert.equal(await pressed(),'false')
  if(nativeMode){
   assert(await page.evaluate(()=>!document.fullscreenElement))
   assert.equal(await mode(),playing?'play':'intro')
   return
  }
  assert.deepEqual(await page.evaluate(()=>fullscreenCalls.splice(0)),[
   {target:'HTML',navigationUI:'hide'},'exit'
  ])
  // A browser-initiated transition must update the button too.
  for(const active of [true,false]){
   await page.evaluate(value=>changeFullscreen(value),active)
   await page.clock.fastForward(100)
   assert.equal(await pressed(),String(active))
  }
 }
 assert.equal(await mode(),playing?'play':'intro')
 if(playing){
  const time=await page.evaluate(()=>live.t)
  await page.clock.fastForward(160)
  assert(await page.evaluate(t=>live.t>t,time),'Game did not resume')
 }else{
  assert(await page.locator('#start:enabled').isVisible())
  assert(await page.evaluate(()=>!window.live),'Closing fullscreen help must not start the game')
 }
}

async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const safari='Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
  const page=await browser.newPage({locale:'ja-JP',hasTouch:true,isMobile:true,serviceWorkers:'block',
   viewport:{width:390,height:844},...(wk?{userAgent:safari}:{})})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  if(!nativeMode)await page.addInitScript(installAPI,!wk)
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  await page.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.live=start(...args)
  })
  await exercise(page,false)
  await page.locator('#start').tap({timeout:3500})
  await page.clock.fastForward(120)
  assert(await page.evaluate(()=>live.t>0))
  await exercise(page,true)
  for(const [width,height] of [[375,667],[320,568]]){
   await page.setViewportSize({width,height})
   await page.clock.fastForward(120)
   await checkButton(page,true)
  }
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit OK: Safari help, pause and resume':nativeMode?'Edge OK: native Fullscreen API entry and exit':'Edge OK: fullscreen request, state, exit',
   'and portrait controls')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
