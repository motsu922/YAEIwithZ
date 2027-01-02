// node dev/local.cjs coop-guide [--webkit]
const {chromium,webkit}=require('playwright')
const path=require('node:path'),assert=require('node:assert/strict')
async function main(){
 const wk=process.argv.includes('--webkit'),url=new URL(process.argv[2])
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 const errors=[]
 try{
  const p=await browser.newPage({locale:'ja-JP',hasTouch:true,isMobile:wk,viewport:{width:390,height:844},serviceWorkers:'block'})
  p.setDefaultTimeout(12000)
  p.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
  await p.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await p.goto(url.href,{timeout:60000})
  await p.waitForSelector('#start:enabled')
  const shot=label=>p.screenshot({path:path.join(__dirname,(wk?'phone':'desk')+'-coop-guide-'+label+'.jpg'),quality:94})
  const open=async()=>{
   await p.tap('#squadOpen')
   await p.waitForSelector('#squadIntro .bossPicker')
  }
  const [asset]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/assets/boss-guide.jpg')),open()])
  assert.ok(asset.ok())
  await p.evaluate(()=>document.fonts.ready.then(()=>true))
  await shot('first')
  const intro=p.locator('#squadIntro'),buttons=intro.locator('.bossPicker button')
  assert.equal(await buttons.count(),5)
  const first=await intro.innerText()
  assert.match(first,/WAVE制/)
  assert.match(first,/30秒.*10秒/)
  assert.match(first,/ワクチンで復活/)
  assert.doesNotMatch(first,/匿名|ランキング|誤射|ホストの退出/)
  const initial=await p.locator('#squadHost').boundingBox()
  for(const [i,name] of ['ハウラー','チャージャー','スピッター','ガード','ヘルハウンド'].entries()){
   await buttons.nth(i).tap()
   const pane=intro.locator('.bossReadout>div:visible')
   assert.equal(await pane.count(),1)
   assert.equal(await pane.locator('b').innerText(),name)
   assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true')
   assert.deepEqual(await p.locator('#squadHost').boundingBox(),initial)
  }
  for(const [w,h] of [[844,390],[320,568],[390,844],[667,375],[1280,800]]){
   await p.setViewportSize({width:w,height:h})
   await p.waitForTimeout(130)
   await shot(w)
   await p.tap('#squadCancel')
   for(const lang of ['ja','en','ko','zh','th','pt','es']){
    await p.selectOption('#language',lang)
    await open()
    const [over,extra,bad]=await p.evaluate(()=>{
     const box=document.querySelector('#squadLobby')
     const bad=[...document.querySelectorAll('#squadIntro [data-squad]')].filter(el=>!el.textContent.trim()||el.textContent===el.dataset.squad).map(el=>el.dataset.squad)
     return [box.scrollWidth-box.clientWidth,box.scrollHeight-box.clientHeight,bad]
    })
    assert.equal(over,0,[lang,w,over].join(' '))
    assert.deepEqual(bad,[])
    if(lang==='ja')console.log(w,h,'vertical scroll',extra)
    await p.tap('#squadCancel')
   }
   await p.selectOption('#language','ja')
   await open()
  }
  await p.tap('#squadIntro summary')
  await p.waitForSelector('#squadNotice')
  await p.tap('#squadIntro summary')
  await p.tap('#squadCpu')
  await p.waitForSelector('#squadCpuLocal')
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','five portraits and tactics, 7 languages, 5 layouts, connection info, CPU choices OK')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
