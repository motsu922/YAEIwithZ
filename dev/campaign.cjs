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
  const errors=[],scores=[],attempts=[]
  let auth=0,signups=0,lists=0
  const root=base.slice(4),publicPath=root+'/zScores/',ownerPath=root+'/zOwners/mock-camper/runs/'
  const legacy={name:publicPath+'a6bb9611234567',fields:{score:{integerValue:'25000'},cleared:{integerValue:'5'},kills:{integerValue:'35'},seconds:{integerValue:'900'}}}
  const records=new Map([[legacy.name,legacy]]),owners=new Map()
  const points=doc=>Number(doc.fields.score.integerValue)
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
     const {structuredQuery:q}=req.postDataJSON()
     if(q.from[0].collectionId==='zDropins')return mock([])
     lists++
     if(remote&&lists===1&&!auth&&q.from[0].collectionId==='zScores')
      return route.continue()
     if(q.from[0].collectionId!=='zScores')errors.push('Unexpected collection')
     const rows=[...records.values()].sort(q.orderBy[0].field.fieldPath==='score'?
      (a,b)=>points(b)-points(a):(a,b)=>a.name.localeCompare(b.name))
     return mock(rows.slice(0,q.limit).map(document=>({document})))
    }
    if(method==='GET'&&dest.pathname.startsWith(base+'/zScores/'))
     return mock(records.get(dest.pathname.slice(4))||{})
    if(method==='GET'&&dest.pathname.startsWith('/v1/'+ownerPath))
     return mock(owners.get(dest.pathname.slice(4))||{})
    if(method==='POST'&&dest.pathname===base+':commit'){
     const writes=req.postDataJSON().writes
     const op=writes.find(w=>w.update?.name.includes('/zScores/'))
     if(op){
      if(await req.headerValue('authorization')!=='Bearer mock')errors.push('Missing mock identity')
      const path=op.update.name,id=path.slice(publicPath.length)
      if(!path.startsWith(publicPath)||!/^([0-9a-f]{32})$/.test(id))errors.push('Invalid public run ID')
      const link=writes.find(w=>w.update?.name===ownerPath+id)
      if(!records.has(path)&&!link)errors.push('New run missing a private ownership link')
      if(link)owners.set(link.update.name,link.update)
      const mine=records.get(path)
      if(op.updateMask&&mine){
       for(const key of op.updateMask.fieldPaths)delete mine.fields[key]
       Object.assign(mine.fields,op.update.fields)
      }else records.set(path,op.update)
      const saved=records.get(path)
      if('nickname' in saved.fields||'xHandle' in saved.fields)errors.push('Profile sent without input')
      attempts.push(id)
      scores.push(points(saved))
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
  async function finishStamp(points,tip,value,total){
   await page.waitForSelector('#lastPlace[data-state=rank]',{timeout:6000})
   assert.equal((await page.locator('#lastPoints').textContent()).replace(/\D/g,''),String(points))
   const text=await page.locator('#lastPlace').innerText()
   assert.equal(text,wk?total+'.º de '+total:total+'件中 '+total+'位')
   assert(await page.locator('#panel .resultLinks #leaveName').isVisible())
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
      const checks=['.failedMark','#panelTitle','#lossTip','#panel .shareX','#go','#back','#panel .openRanks','#panel #leaveName','#panel .toYaei']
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
  async function verifyRow(container,score,button='.openRanks'){
   const before=auth
   await page.click(container+' '+button)
   await page.waitForSelector('#rankName:enabled')
   const row=page.locator('.rankRow.mine')
   await row.waitFor()
   assert.equal(await row.count(),1)
   assert((await row.innerText()).includes('Z-'+attempts.at(-1).slice(0,6).toUpperCase()))
   assert.equal(await row.evaluate(el=>Number(el.lastElementChild.textContent.replace(/\D/g,''))),score)
   assert.equal(await page.locator('.rankRow:not(.columns)').count(),records.size)
   assert.equal(Number((await page.locator('#personal strong').textContent()).replace(/\D/g,'')),await best())
   assert.equal(await page.locator('#rankName').inputValue(),'')
   assert.equal(await page.locator('#rankX').inputValue(),'')
   assert.equal(auth,before,'Reading a ranking must not refresh or create an identity')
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
   assert(await page.evaluate(()=>document.querySelector('#start').textContent.length>1&&document.querySelectorAll('#tools .holdLabel').length===4&&!document.querySelector('#craftMenu')))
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
  assert.equal(owners.size,1)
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
  await page.evaluate(()=>{live.t=90.1;live.fire=50;live.p.inv=3})
  await page.waitForFunction(()=>live.enemies.some(e=>e.elite))
  const boss=await page.evaluate(()=>live.enemies.filter(e=>e.elite).map(e=>e.elite))
  assert.equal(new Set(boss).size,1)
  assert.equal(boss.length,boss[0]==='hound'?2:1)
  await page.evaluate(()=>{
   live.enemies=[];live.p.inv=0;live.p.food=12
   live.spawn('runner',live.p.x+1,live.p.z)
  })
  await Promise.all([second,page.waitForSelector('body[data-mode=lose]')])
  const high=await current()
  assert(high>4300)
  assert.deepEqual(scores,[4300,high])
  assert.equal(attempts[0],attempts[1],'Day 2 continues the same ranked attempt')
  assert.equal(records.size,2)
  assert.equal(await best(),high)
  await shareLink(page,'#panel',2,high)
  await checkHome('#panel')
  await finishStamp(high,'tipMeal',12,2)
  await verifyRow('#panel',high)
  await shot('ranking-day2')
  await page.click('#ranking header button')
  await page.click('#go')
  assert.equal(await page.evaluate(()=>live.day),1)
  const fresh=await page.evaluate(()=>terrain.roots)
  assert.equal(fresh.length,8)
  assert.notDeepEqual(fresh,roots)
  const third=commit()
  await page.evaluate(()=>{
   live.t=2
   live.spawn('runner',live.p.x+1,live.p.z)
   live.spawn('walker',live.p.x-1,live.p.z+2)
   live.spawn('walker',live.p.x+1,live.p.z+2)
  })
  await Promise.all([third,page.waitForSelector('body[data-mode=lose]')])
  const lower=await current()
  assert(lower>0&&lower<high)
  await shareLink(page,'#panel',1,lower)
  await finishStamp(lower,'tipGrenade',3,3)
  assert.notEqual(attempts[2],attempts[0],'A retry needs a fresh public record')
  assert.equal(records.size,3)
  assert.equal(owners.size,2)
  assert.equal(points(records.get(publicPath+attempts[0])),high)
  assert.equal(points(records.get(publicPath+attempts[2])),lower)
  await verifyRow('#panel',lower,'#leaveName')
  assert.equal(await best(),high)
  assert.equal(signups,1)
  assert.deepEqual(scores,[4300,high,lower],'The lower attempt must be posted alongside the best')
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK',url.hostname,'7 languages, lamp, rescue, day 2, loss, retry, X links, separate anonymous attempts',scores)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
