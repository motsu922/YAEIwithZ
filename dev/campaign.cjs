// Test the day transition, night visibility, and optional leaderboard in a
// disposable browser. No auth, postings or writes to a live database.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
const remote=url.protocol==='https:'&&['yaei-wild-camp-922.web.app','motsu922.github.io'].includes(url.hostname)
assert(remote||url.hostname==='127.0.0.1')
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:wk?'es-ES':'ja-JP',hasTouch:wk,isMobile:wk,viewport:wk?{width:390,height:844}:{width:1240,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('favicon.ico'))errors.push(m.text())})
  const shot=n=>page.screenshot({path:path.join(__dirname,(wk?'phone-':'desk-')+n+'.jpg'),quality:89})
  await page.route('**/*.googleapis.com/**',async route=>{
   const request=route.request()
   if(request.url().endsWith(':runQuery')){
    if(remote)return route.continue()
    return route.fulfill({json:[{document:{name:'zScores/a6bb9611234567',fields:{score:{integerValue:'25000'},cleared:{integerValue:'5'},kills:{integerValue:'35'},seconds:{integerValue:'900'}}}}]})
   }
   errors.push('unexpected network '+new URL(request.url()).hostname)
   await route.abort()
  })
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.evaluate(()=>{
   const begin=ZGame.start
   ZGame.start=(...args)=>{
    window.terrain=args[4]
    return window.live=begin(...args)
   }
  })
  assert.equal(await page.locator('#language').inputValue(),wk?'es':'ja')
  for(const lang of ['en','zh','ko','th','pt','es','ja']){
   await page.selectOption('#language',lang)
   assert(await page.evaluate(()=>document.querySelector('#start').textContent.length>1&&document.querySelectorAll('#tools .holdLabel').length===3&&!document.querySelector('#craftMenu')))
  }
  if(wk)await page.selectOption('#language','es')
  await shot('intro')
  await page.click('#intro .openRanks')
  await page.waitForFunction(()=>document.querySelector('#posts').textContent!=='…')
  assert(!(await page.locator('#unpost').isVisible()))
  assert(!(await page.locator('#postBest').isVisible()),'Ranking unavailable')
  if(!remote)assert.match(await page.locator('#posts').textContent(),/A6BB96/)
  await page.click('#ranking header button')
  await page.click('#start')
  const roots=await page.evaluate(()=>terrain.roots)
  assert.equal(roots.length,8)
  await page.evaluate(()=>{
   live.t=92;live.fire=75;live.rush=1;live.p.inv=60
   Object.assign(live.p,{x:6,z:5,a:-Math.PI*.5})
   live.spawn('walker',2,6)
  })
  await page.waitForTimeout(950);await shot('dark')
  await page.click('#lamp')
  await page.waitForFunction(()=>live.p.lantern&&live.p.oil<19.4)
  await shot('lit')
  await page.evaluate(()=>{
   live.enemies=[];live.t=179.99;live.fire=30
   Object.assign(live.p,{x:0,z:3})
  })
  await page.waitForSelector('body[data-mode=win]')
  await page.waitForTimeout(1800);await shot('rescue')
  await page.click('#victory .openRanks')
  await page.waitForSelector('#postBest:enabled')
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('yaeiwithz.v2.best')).score),4300)
  await shot('ranking')
  await page.click('#ranking header button')
  await page.click('#again')
  assert.equal(await page.evaluate(()=>live.day),2)
  const later=await page.evaluate(()=>terrain.roots)
  assert.equal(later.length,9)
  assert.deepEqual(later.slice(0,8),roots)
  await page.evaluate(()=>{live.spawn('runner',live.p.x+1,live.p.z)})
  await page.waitForSelector('body[data-mode=lose]')
  await page.click('#panel .openRanks')
  await page.waitForSelector('#postBest:enabled')
  await page.click('#ranking header button')
  await page.click('#go')
  assert.equal(await page.evaluate(()=>live.day),1)
  const fresh=await page.evaluate(()=>terrain.roots)
  assert.equal(fresh.length,8)
  assert.notDeepEqual(fresh,roots)
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK',url.hostname,'7 languages, no automatic post, lamp, helicopter, day 2, loss, retry')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
