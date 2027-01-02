// node dev/local.cjs hud-size [--webkit]
'use strict'
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const path=require('node:path')
const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
 url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))

function geometry(){
 const elements=[...document.querySelectorAll('#status,#objective,#stick,#hud button,#system button')]
  .filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')
 const rects=new Map(),problems=[]
 for(const el of elements){
  const name=el.id||el.dataset.act,r=el.getBoundingClientRect()
  if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)
   problems.push(name+' clipped')
  for(const [key,b] of rects){
   if(Math.min(r.right,b.right)-Math.max(r.left,b.left)>.5&&
      Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>.5)
    problems.push(name+' overlaps '+key)
  }
  if(el.matches('button,#stick')){
   if(matchMedia('(pointer:coarse)').matches&&Math.min(r.width,r.height)<44)problems.push(name+' too small')
   const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
   if(el.id==='stick'?hit?.id!=='world':!el.contains(hit))problems.push(name+' inaccessible')
  }
  rects.set(name,r)
 }
 for(const name of ['status','objective','lamp','pause','flashbang','attack','interact','trap','cook','heal','swap','dodge'])
  if(!rects.has(name))problems.push(name+' missing')
 if(matchMedia('(pointer:coarse)').matches&&!rects.has('stick'))problems.push('stick missing')
 return {problems,widths:['status','attack'].map(k=>Math.round(rects.get(k)?.width))}
}

async function main(){
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const home=phone?{width:390,height:844}:{width:1240,height:720}
  // A fresh disposable context, including the reload which tests local preferences.
  const page=await browser.newPage({locale:'ja-JP',isMobile:phone,hasTouch:phone,viewport:home,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin&&
   r.request().method()==='GET'?r.continue():r.abort())
  const shot=id=>page.screenshot({path:path.join(__dirname,(phone?'phone':'desk')+'-size-'+id+'.jpg'),quality:90})
  const press=q=>phone?page.locator(q).tap({timeout:5000}):page.locator(q).click({timeout:5000})
  const settle=async()=>{
   await page.clock.fastForward(120)
   await page.clock.fastForward(100)
  }
  await page.addInitScript(require('./returning-player.cjs'))
  await page.clock.install()
  async function start(reload=false){
   if(reload){await page.clock.resume();await page.reload()}
   else await page.goto(url.href)
   await page.waitForSelector('#start:enabled')
   await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
   await page.evaluate(()=>{
    const begin=ZGame.start
    ZGame.start=(...args)=>window.live=begin(...args)
    document.querySelector('#start').click()
   })
   // Room discovery completes asynchronously. The preparation countdown
   // also deliberately freezes live.t, which the pause test measures.
   await page.waitForSelector('body[data-mode=play]')
   await page.evaluate(()=>{
    live.prepLeft=0
    Object.assign(live.p,{x:0,z:3.1,inv:120,flashbang:1,vaccine:1})
   })
   await settle()
  }
  const values=()=>page.evaluate(()=>['infoSize','controlSize'].map(id=>document.getElementById(id).valueAsNumber))
  async function edit(expected){
   await press('#pause')
   await press('#tuneHud')
   for(const q of ['#infoSize','#controlSize','#sizeAuto','#sizeDone'])assert(await page.locator(q).isVisible(),q)
   assert.deepEqual(await values(),expected)
   return page.evaluate(()=>live.t)
  }
  async function resume(before){
   await press('#sizeDone')
   assert.equal(await page.evaluate(()=>live.t),before,'Time advanced while editing')
   await press('#go')
   await settle()
   assert(await page.evaluate(t=>document.body.dataset.mode==='play'&&live.t>t,before),'Game did not resume')
  }
  const problems=[]
  async function check(width,height,label){
   await page.setViewportSize({width,height})
   await settle()
   const data=await page.evaluate(geometry)
   problems.push(...data.problems.map(msg=>width+'x'+height+' '+label+' '+msg))
   return data.widths
  }
  await start()
  const original=await check(home.width,home.height,'auto')
  let expected=[100,100]
  for(const [info,controls] of [[75,75],[125,125],[83,111]]){
   const before=await edit(expected)
   await page.locator('#infoSize').fill(String(info))
   await page.locator('#controlSize').fill(String(controls))
   await settle()
   expected=[info,controls]
   assert.deepEqual(await values(),expected)
   if(info===83)await shot('editor')
   await resume(before)
   const label=info+'-'+controls
   const widths=await check(home.width,home.height,label)
   console.log(label,'status / attack widths',widths)
   if(info===75)assert(widths.every((w,i)=>w<original[i]),'Smaller controls expected')
   if(info===125)assert(widths.every((w,i)=>w>original[i]),'Larger controls expected')
   await shot(label)
   const views=phone?[[844,390],[568,320],[320,480],[375,667],[667,375],[360,740],[768,1024]]:
    [[1024,768],[1440,900],[900,680]]
   for(const [w,h] of views){
    await check(w,h,label)
    if(w===568&&info===125)await shot('wide-large')
   }
   assert.deepEqual(await check(home.width,home.height,label),widths,'Rotation changed the chosen sizes')
  }
  const saved=await page.evaluate(geometry)
  await start(true)
  assert.deepEqual((await page.evaluate(geometry)).widths,saved.widths,'Settings lost on reload')
  const before=await edit(expected)
  await press('#sizeAuto')
  assert.deepEqual(await values(),[100,100])
  await resume(before)
  assert.deepEqual((await page.evaluate(geometry)).widths,original,'Automatic layout was not restored')
  assert.deepEqual(problems,[])
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: HUD sizes, play controls, saved settings, auto and resume')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
