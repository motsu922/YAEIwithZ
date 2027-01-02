// node dev/local.cjs orientation [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')

async function check(){
 const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',viewport:{width:390,height:844},
   isMobile:wk,hasTouch:wk,reducedMotion:'no-preference',serviceWorkers:'block'})
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin&&r.request().method()==='GET'?r.continue():r.abort())
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  assert.equal(await page.locator('#intro .hero h1').innerText(),'炎を守り生き残れ')
  assert.equal(await page.locator('#intro [data-i18n="pitch"],#intro [data-i18n="objective"]').count(),0)
  await page.evaluate(()=>document.fonts.ready.then(()=>true))
  const shot=name=>page.screenshot({path:path.join(__dirname,(wk?'phone':'desk')+'-turn-'+name+'.jpg'),quality:93})
  const sample=ms=>page.evaluate(time=>{
   const cue=document.querySelector('.orientationHint')
   const animations=cue.getAnimations({subtree:true})
   for(const a of animations){a.pause();a.currentTime=time}
   const rect=cue.querySelector('rect').getBoundingClientRect()
   return [animations.length,rect.width>rect.height,+getComputedStyle(cue.querySelector('.phoneCheck')).opacity]
  },ms)
  assert.deepEqual(await sample(600),[2,false,1])
  await shot('upright')
  assert.equal((await sample(1310))[2],0)
  await shot('moving')
  assert.deepEqual(await sample(2400),[2,true,1])
  await shot('sideways')
  assert.deepEqual(await sample(4550),[2,false,1])
  const problems=[]
  const layouts=[[390,844],[844,390],[320,480],[568,320],[375,560],[667,375],[812,295],[915,550],[768,1024],[1024,768],[1240,720]]
  for(const [width,height] of layouts){
   await page.setViewportSize({width,height})
   for(const lang of ['ja','en','ko','zh','th','pt','es']){
    await page.selectOption('#language',lang)
    const bad=await page.evaluate(()=>{
     const hint=document.querySelector('.orientationHint'),r=hint.getBoundingClientRect()
     const issues=[]
     for(const b of document.querySelectorAll('#intro button,#intro a')){
      const box=b.getBoundingClientRect()
      if(box.left<-.5||box.right>innerWidth+.5||box.bottom>innerHeight+.5)issues.push('off screen '+b.className)
     }
     if(!hint.innerText.trim()||hint.innerText.trim()==='orientationHint'||r.top<0||r.left<0||r.right>innerWidth||r.bottom>innerHeight)issues.push('missing or clipped')
     for(const el of document.querySelectorAll('#system,.brand,.logo,.hero h1,#intro button,#intro a')){
      const b=el.getBoundingClientRect()
      if(b.left<r.right&&r.left<b.right&&b.top<r.bottom&&r.top<b.bottom&&b.width)issues.push(el.id||el.className)
     }
     return issues
    })
    if(bad.length)problems.push([width,height,lang,...bad])
    if(lang==='ja'&&[844,320,568,915,1240].includes(width)){
     // The mobile title scene redraws at a lower cadence than the DOM.
     await page.evaluate(()=>new Promise(done=>{
      const start=performance.now()
      requestAnimationFrame(function frame(t){if(t-start<100)requestAnimationFrame(frame);else done()})
     }))
     await shot(width)
    }
   }
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.deepEqual(await sample(0),[0,true,1])
  await page.selectOption('#language','ja')
  await page.locator('#start').click()
  assert(await page.locator('.orientationHint').isHidden())
  assert.deepEqual(errors,[])
  assert.deepEqual(problems,[])
  console.log(wk?'WebKit':'Edge','OK: phone rotation, reduced motion,',layouts.length,'layouts, 7 languages and game start')
 }finally{await browser.close()}
}
check().catch(e=>{console.error(e);process.exitCode=1})
