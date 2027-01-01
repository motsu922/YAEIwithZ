// Disposable leaderboard. Only a remote game's first public list query
// may reach Firestore. Identities, updates and all later reads are local.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
const remote=url.protocol==='https:'&&['yaei-wild-camp-922.web.app','motsu922.github.io'].includes(url.hostname)
assert(remote||url.protocol==='http:'&&url.hostname==='127.0.0.1')
const firestore='firestore.googleapis.com'
const base='/v1/projects/yaei-wild-camp-922/databases/(default)/documents'
async function shareLink(page,container,day,score){
 const anchor=page.locator(container+' a.shareX')
 assert(await anchor.isVisible())
 const link=new URL(await anchor.getAttribute('href'))
 assert.equal(link.origin+link.pathname,'https://x.com/intent/tweet')
 assert.equal(link.searchParams.get('url'),'https://yaei-wild-camp-922.web.app/z/')
 const text=link.searchParams.get('text')||''
 assert(text.includes('#YAEIwithZ'),text)
 assert(text.replace(/[.,\u00a0\u202f](?=\d{3}(?!\d))/g,'').includes('DAY '+day+' · '+score+' PT'),text)
}
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:wk?'es-ES':'ja-JP',hasTouch:wk,isMobile:wk,serviceWorkers:'block',
   viewport:wk?{width:390,height:844}:{width:1240,height:720}})
  const errors=[],scores=[]
  let auth=0,signups=0,lists=0,mine=null
  const legacy={name:'zScores/a6bb9611234567',fields:{score:{integerValue:'25000'},cleared:{integerValue:'5'},kills:{integerValue:'35'},seconds:{integerValue:'900'}}}
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('favicon.ico'))errors.push(m.text())})
  const shot=n=>page.screenshot({path:path.join(__dirname,(wk?'phone-':'desk-')+n+'.jpg'),quality:89})
  await page.context().route('**/*',async route=>{
   const req=route.request(),dest=new URL(req.url()),method=req.method()
   if(dest.origin===url.origin&&['GET','HEAD'].includes(method))return route.continue()
   const mock=json=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, GET, OPTIONS'}})
   if(method==='OPTIONS')return mock({})
   if(method==='POST'&&dest.hostname==='identitytoolkit.googleapis.com'){
    auth++;signups++
    return mock({localId:'mock-camper',idToken:'mock',refreshToken:'mock'})
   }
   if(method==='POST'&&dest.hostname==='securetoken.googleapis.com'){
    auth++
    return mock({user_id:'mock-camper',id_token:'mock',refresh_token:'mock'})
   }
   if(dest.hostname===firestore){
    if(method==='POST'&&dest.pathname===base+':runQuery'){
     lists++
     if(remote&&lists===1&&!auth&&!mine&&req.postDataJSON()?.structuredQuery?.from?.[0]?.collectionId==='zScores')
      return route.continue()
     return mock((mine?[legacy,mine]:[legacy]).map(document=>({document})))
    }
    if(method==='GET'&&dest.pathname.startsWith(base+'/zScores/'))
     return mock(mine&&dest.pathname==='/v1/'+mine.name?mine:{})
    if(method==='POST'&&dest.pathname===base+':commit'){
     const writes=req.postDataJSON().writes
     const op=writes.find(w=>w.update?.name.includes('/zScores/'))
     if(op){
      if(mine&&mine.name!==op.update.name)errors.push('New public ID on the same device')
      if(await req.headerValue('authorization')!=='Bearer mock')errors.push('Missing mock identity')
      if(op.updateMask&&mine){
       for(const key of op.updateMask.fieldPaths)delete mine.fields[key]
       Object.assign(mine.fields,op.update.fields)
      }else mine=op.update
      if('nickname' in mine.fields||'xHandle' in mine.fields)errors.push('Profile sent without input')
      scores.push(Number(mine.fields.score?.integerValue))
      return mock({})
     }
    }
   }
   errors.push('Unexpected request '+method+' '+dest.hostname+dest.pathname)
   await route.abort()
  })
  const commit=()=>page.waitForResponse(r=>{
   const dest=new URL(r.url())
   return dest.hostname===firestore&&dest.pathname===base+':commit'&&r.request().method()==='POST'&&r.ok()
  },{timeout:12000})
  async function finishStamp(points,tip,value){
   await page.waitForSelector('#lastPlace[data-state=rank]',{timeout:6000})
   assert.equal((await page.locator('#lastPoints').textContent()).replace(/\D/g,''),String(points))
   const text=await page.locator('#lastPlace').innerText()
   assert.equal(text,wk?'2.º de 2':'2人中 2位')
   await page.waitForTimeout(870)
   const advice=page.locator('#report #lossTip')
   assert.equal(await advice.count(),1)
   assert.equal(await advice.textContent(),await page.evaluate(([key,n])=>ZLang.t(key,n),[tip,value]))
   assert.equal(await advice.locator('svg path').count(),1)
   assert.doesNotMatch(await advice.textContent(),/tip[A-Z]|\{\d+\}/)
   await shot('failed-rank')
   if(wk){
    const initial=page.viewportSize()
    for(const [width,height] of [[320,568],[568,320],[667,320],[844,390]]){
     await page.setViewportSize({width,height})
     const problems=await page.evaluate(()=>{
      const checks=['.failedMark','#panelTitle','#lossTip','#panel .shareX','#go','#back','#panel .openRanks','#panel .toYaei']
      return checks.filter(selector=>{
       const el=document.querySelector(selector),r=el.getBoundingClientRect()
       return r.x<0||r.right>innerWidth+1||r.y<0||r.bottom>innerHeight+1||
        !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
      })
     })
     if(problems.length||width===568)await shot('advice-'+width)
     assert.deepEqual(problems,[],'Result layout at '+width+'x'+height)
    }
    await page.setViewportSize(initial)
   }
  }
  const current=()=>page.evaluate(()=>ZGame.score(live).score)
  const best=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('yaeiwithz.v2.best')).score)
  async function verifyRow(container,score){
   await page.click(container+' .openRanks')
   await page.waitForSelector('#rankName:enabled')
   const row=page.locator('.rankRow.mine')
   await row.waitFor()
   assert.equal(await row.count(),1)
   assert.match(await row.innerText(),/Z-[0-9A-F]{6}/)
   assert.equal(await row.evaluate(el=>Number(el.lastElementChild.textContent.replace(/\D/g,''))),score)
   assert.equal(await page.locator('#rankName').inputValue(),'')
   assert.equal(await page.locator('#rankX').inputValue(),'')
  }
  await page.addInitScript(require('./returning-player.cjs'))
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
   assert.doesNotMatch(await page.locator('[data-i18n="objective"]').first().textContent(),/50/)
   const rescue=await page.locator('[data-i18n="guideRescue"]').textContent()
   assert.ok(rescue.trim())
   assert.doesNotMatch(rescue,/50/)
   assert(await page.evaluate(()=>document.querySelector('#start').textContent.length>1&&document.querySelectorAll('#tools .holdLabel').length===3&&!document.querySelector('#craftMenu')))
  }
  if(wk)await page.selectOption('#language','es')
  const home=url.hostname==='motsu922.github.io'?'https://motsu922.github.io/himitsukichi-seven-days/':'https://yaei-wild-camp-922.web.app/'
  const checkHome=async selector=>{
   const link=page.locator(selector+' .toYaei')
   assert.equal(await link.evaluate(a=>a.href),home)
   assert.match(await link.innerText(),/YAEI/)
   assert(await link.evaluate(a=>{
    const r=a.getBoundingClientRect()
    return r.height>=44&&a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   }))
  }
  await checkHome('#intro')
  await shot('intro')
  await page.click('#intro .openRanks')
  await page.waitForFunction(()=>document.querySelector('#posts').textContent!=='…')
  assert(!(await page.locator('#unpost').isVisible()))
  assert.equal(auth,0,'Viewing a ranking must not create an account')
  assert.equal(scores.length,0)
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
  assert.equal(auth,0,'Nothing to publish before a result')
  const first=commit()
  await page.evaluate(()=>{
   live.enemies=[];live.t=179.99;live.fire=30
   Object.assign(live.p,{x:0,z:3})
  })
  await Promise.all([first,page.waitForSelector('body[data-mode=win]')])
  await page.waitForTimeout(1800);await shot('rescue')
  assert.equal(await page.evaluate(()=>localStorage.getItem('yaeiwithz.v1.nights')),'1')
  assert.doesNotMatch(await page.locator('#victory > b').innerText(),/\/\s*50/)
  assert.deepEqual(scores,[4300])
  assert.equal(signups,1)
  assert.equal(await best(),4300)
  assert.equal(await current(),4300)
  await shareLink(page,'#victory',1,4300)
  await verifyRow('#victory',4300)
  await shot('ranking')
  await page.click('#ranking header button')
  await page.click('#again')
  assert.equal(await page.evaluate(()=>live.day),2)
  const later=await page.evaluate(()=>terrain.roots)
  assert.equal(later.length,9)
  assert.deepEqual(later.slice(0,8),roots)
  const second=commit()
  await page.evaluate(()=>{live.t=3;live.p.food=12;live.spawn('runner',live.p.x+1,live.p.z)})
  await Promise.all([second,page.waitForSelector('body[data-mode=lose]')])
  const high=await current()
  assert(high>4300)
  assert.deepEqual(scores,[4300,high])
  assert.equal(await best(),high)
  await shareLink(page,'#panel',2,high)
  await checkHome('#panel')
  await finishStamp(high,'tipMeal',12)
  await verifyRow('#panel',high)
  await shot('ranking-day2')
  await page.click('#ranking header button')
  await page.click('#go')
  assert.equal(await page.evaluate(()=>live.day),1)
  const fresh=await page.evaluate(()=>terrain.roots)
  assert.equal(fresh.length,8)
  assert.notDeepEqual(fresh,roots)
  await page.evaluate(()=>{
   live.t=2
   live.spawn('runner',live.p.x+1,live.p.z)
   live.spawn('walker',live.p.x-1,live.p.z+2)
   live.spawn('walker',live.p.x+1,live.p.z+2)
  })
  await page.waitForSelector('body[data-mode=lose]')
  const lower=await current()
  assert(lower>0&&lower<high)
  await shareLink(page,'#panel',1,lower)
  await finishStamp(lower,'tipGrenade',3)
  await verifyRow('#panel',high)
  assert.equal(await best(),high)
  assert.equal(signups,1)
  assert.deepEqual(scores,[4300,high],'A lower run must not replace a best')
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK',url.hostname,'7 languages, lamp, rescue, day 2, loss, retry, X links, mocked anonymous best',scores)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
