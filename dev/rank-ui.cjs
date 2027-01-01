// Exercise the complete ranking dialog. The anonymous account and score
// service only exist in memory in this test. No external requests are sent.
'use strict'
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
assert.equal(url.hostname,'127.0.0.1')
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',hasTouch:wk,isMobile:wk,serviceWorkers:'block',viewport:wk?{width:375,height:812}:{width:1240,height:720}})
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const legacy={name:'zScores/abcdef987654',fields:{score:{integerValue:'200'},kills:{integerValue:'1'},seconds:{integerValue:'10'},cleared:{integerValue:'0'}}}
  const scores=new Map(),owners=new Map()
  let auth=0,interrupt=false
  const idOf=path=>path.split('/').pop()
  const value=doc=>Number(doc.fields.score.integerValue)
  const anonymous=doc=>!('nickname' in doc.fields)&&!('xHandle' in doc.fields)
  await page.route('**/*',async route=>{
   const request=route.request(),dest=new URL(request.url())
   if(dest.origin===url.origin&&request.method()==='GET'&&dest.pathname.startsWith(url.pathname))return route.continue()
   const reply=(json,status=200)=>route.fulfill({status,json,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}})
   if(request.method()==='OPTIONS')return reply({})
   if(['securetoken.googleapis.com','identitytoolkit.googleapis.com'].includes(dest.hostname)){
    auth++
    return reply({localId:'test',user_id:'test',idToken:'mock',id_token:'mock',refreshToken:'mock',refresh_token:'mock'})
   }
   if(dest.hostname==='firestore.googleapis.com'){
    if(dest.pathname.endsWith(':runQuery')){
     const rows=[...scores.values(),legacy].sort((a,b)=>value(b)-value(a))
     return reply(rows.map(document=>({document})))
    }
    if(request.method()==='GET'){
     if(dest.pathname.endsWith('/zOwners/test/runs')){
      const size=Number(dest.searchParams.get('pageSize'))
      if(size<1||size>25||await request.headerValue('authorization')!=='Bearer mock')return reply({},403)
      return reply({documents:[...owners.values()].slice(0,size)})
     }
     if(dest.pathname.endsWith('/zOwners/test'))return reply({},404)
     const doc=(dest.pathname.includes('/zScores/')?scores:owners).get(idOf(dest.pathname))
     return doc?reply(doc):reply({},404)
    }
    if(dest.pathname.endsWith(':commit')){
     const ops=request.postDataJSON().writes
     if(interrupt)return reply({},503)
     if(await request.headerValue('authorization')!=='Bearer mock')return reply({},403)
     writes.push(ops)
     for(const op of ops){
      const path=op.delete||op.update.name,id=idOf(path)
      if(!/^[0-9a-f]{32}$/.test(id))errors.push('Invalid attempt id')
      const isScore=path.endsWith('/zScores/'+id)
      if(!isScore&&!path.endsWith('/zOwners/test/runs/'+id))errors.push('Unexpected owner path')
      const docs=isScore?scores:owners,existing=docs.get(id)
      if(op.delete)docs.delete(id)
      else if(op.updateMask&&existing){
       for(const key of op.updateMask.fieldPaths)delete existing.fields[key]
       Object.assign(existing.fields,op.update.fields)
      }else{
       if(existing)errors.push('Previous attempt overwritten')
       docs.set(id,op.update)
      }
     }
     if(scores.size!==owners.size||[...scores.keys()].some(id=>!owners.has(id)))errors.push('Unpaired score and private owner')
     return reply({})
    }
   }
   errors.push('Unexpected request to '+dest.hostname)
   await route.abort()
  })
  await page.addInitScript(()=>{
   if(!localStorage.getItem('yaeiwithz.v2.best'))localStorage.setItem('yaeiwithz.v2.best',JSON.stringify({score:320,seconds:12,kills:2,cleared:0}))
  })
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  const name=page.locator('#rankName'),x=page.locator('#rankX'),post=page.locator('#postBest'),own=page.locator('.rankRow.mine span:nth-child(2)')
  const picker=page.locator('#rankPick')
  const close=()=>page.click('#ranking header button')
  const choose=async id=>{
   await picker.selectOption(id)
   await page.waitForSelector('#rankName:enabled')
   await own.waitFor()
   assert.equal(await picker.inputValue(),id)
  }
  const open=async()=>{
   await page.click('#intro .openRanks')
   await page.waitForSelector('#rankName:enabled')
   await page.waitForSelector('.rankRow:not(.columns)')
  }
  for(const code of ['en','zh','ko','th','pt','es','ja']){
   await page.selectOption('#language',code)
   await open()
   assert((await name.getAttribute('placeholder')).length)
   assert((await page.locator('#rankEditor label span').textContent()).length)
   assert((await page.locator('label[for=rankX]').textContent()).length)
   assert((await page.locator('#personal .shareX').getAttribute('aria-label')).length)
   assert.match(await page.locator('#posts').textContent(),/Z-ABCDEF/)
   await page.click('#ranking header button')
  }
  await open()
  for(const s of ['<svg>','A'.repeat(17)]){
   await name.fill(s)
   assert(await post.isDisabled())
   assert(await page.locator('#rankHint').isVisible())
  }
  await name.fill('  月夜の山猫  ')
  for(const s of ['<svg>','https://x.com/name','a'.repeat(16),'@','@@x','X_USER?','悪い']){
   await x.fill(s)
   assert(await post.isDisabled())
   assert(await page.locator('#rankXHint').isVisible())
  }
  await x.fill('@night_fox17')
  await name.press('Enter')
  assert.equal(auth,0)
  assert.equal(writes.length,0)
  assert.equal(await page.locator('body').getAttribute('data-mode'),'intro')
  assert(await post.isEnabled())
  await post.click()
  await own.waitFor()
  assert.equal(scores.size,1)
  const [[firstId,mine]]=scores
  assert.match(await own.textContent(),/月夜の山猫/)
  assert.equal(mine.fields.nickname.stringValue,'月夜の山猫')
  assert.equal(mine.fields.xHandle.stringValue,'night_fox17')
  assert.equal(await own.locator('a').getAttribute('href'),'https://x.com/night_fox17')
  assert.equal(await own.locator('a').getAttribute('rel'),'noopener noreferrer')
  assert(await post.isDisabled())
  await page.click('#ranking header button')
  await open()
  assert.equal(await name.inputValue(),'月夜の山猫')
  assert.equal(await x.inputValue(),'@night_fox17')
  const link=new URL(await page.locator('#personal .shareX').getAttribute('href'))
  assert.equal(link.origin+link.pathname,'https://x.com/intent/tweet')
  assert.equal(link.searchParams.get('url'),'https://yaei-wild-camp-922.web.app/z/')
  assert.match(link.searchParams.get('text'),/320 PT/)
  assert.doesNotMatch(link.searchParams.get('text'),/night_fox17|月夜の山猫/)
  await page.screenshot({path:path.join(__dirname,(wk?'phone-':'desk-')+'rank-name.jpg'),quality:90})
  await name.fill('山猫'.repeat(8))
  await post.click()
  await page.waitForSelector('#rankName:enabled')
  assert.match(await own.textContent(),/山猫山猫/)
  assert.deepEqual(writes.at(-1)[0].updateMask.fieldPaths,['nickname','xHandle'])
  assert(await page.locator('#ranking').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await name.fill('')
  await post.click()
  await page.waitForSelector('#rankName:enabled')
  assert.match(await own.textContent(),/Z-[0-9A-F]{6}/)
  assert(!mine.fields.nickname)
  assert.equal(mine.fields.score.integerValue,'320')
  assert.equal(mine.fields.xHandle.stringValue,'night_fox17')
  await x.fill('')
  await post.click()
  await page.waitForSelector('#rankName:enabled')
  assert(!mine.fields.xHandle&&!mine.fields.nickname)
  assert.equal(await own.locator('a').count(),0)
  await x.fill('Zcamp_1')
  await name.fill('月夜の山猫')
  await post.click()
  await page.waitForSelector('#rankName:enabled')
  assert.equal(mine.fields.xHandle.stringValue,'Zcamp_1')
  await close()
  // Two distinct attempts with the same score must survive a failed upload and reload.
  const finish=seconds=>page.evaluate(t=>ZRank.finish({seconds:0,t,totalKills:0,kills:4,day:1,result:'lose'}),seconds)
  interrupt=true
  for(let i=0;i<2;i++){
   const failed=page.waitForResponse(r=>r.url().endsWith(':commit')&&r.status()===503)
   await finish(24)
   await failed
   await page.waitForFunction(()=>document.querySelector('#postBest').textContent==='再接続')
  }
  assert.equal(scores.size,1)
  assert.equal(value(mine),320)
  interrupt=false
  await page.reload()
  await page.waitForSelector('#start:enabled')
  await open()
  await page.waitForSelector('#rankPick option:nth-child(3)',{state:'attached'})
  await own.waitFor()
  assert.equal(scores.size,3)
  const ties=[...scores].filter(([,doc])=>value(doc)===640)
  assert.equal(ties.length,2)
  assert(ties.every(([,doc])=>anonymous(doc)))
  const latest=await picker.inputValue()
  assert(ties.some(([id])=>id===latest))
  assert.equal(await name.inputValue(),'')
  assert.equal(await x.inputValue(),'')
  await choose(firstId)
  assert.equal(await name.inputValue(),'月夜の山猫')
  assert.equal(await x.inputValue(),'@Zcamp_1')
  // Edit one of the tied scores without changing the other or the original entry.
  const [earlier]=ties.find(([id])=>id!==latest)
  await choose(earlier)
  await name.fill('星')
  await x.fill('sky_9')
  await post.click()
  await page.waitForSelector('#rankName:enabled')
  assert.equal(scores.get(earlier).fields.nickname.stringValue,'星')
  assert.equal(scores.get(earlier).fields.xHandle.stringValue,'sky_9')
  assert(anonymous(scores.get(latest)))
  await page.click('#stayAnon')
  await page.waitForSelector('#rankName:enabled')
  assert(anonymous(scores.get(earlier)))
  assert.equal(await name.inputValue(),'')
  assert.equal(await x.inputValue(),'')
  // A new run always starts anonymous, even if the previous editor had an unsaved draft.
  for(const seconds of [24,8]){
   const ids=new Set(scores.keys())
   await name.fill('未公開')
   await x.fill('no_publish')
   await close()
   await finish(seconds)
   await open()
   await own.waitFor()
   const id=await picker.inputValue()
   assert.equal(scores.size,ids.size+1)
   assert(!ids.has(id))
   assert.equal(value(scores.get(id)),400+10*seconds)
   assert(anonymous(scores.get(id)))
   assert.equal(await name.inputValue(),'')
   assert.equal(await x.inputValue(),'')
  }
  assert.equal(scores.get(firstId).fields.xHandle.stringValue,'Zcamp_1')
  assert.equal(scores.get(firstId).fields.nickname.stringValue,'月夜の山猫')
  assert.equal(value(scores.get(firstId)),320)
  await page.click('#unpost')
  await page.click('#unpost')
  await page.waitForSelector('#rankName:enabled')
  assert.equal(await own.count(),0)
  assert.equal(scores.size,0)
  assert.equal(owners.size,0)
  const count=writes.length
  await close()
  await finish(100)
  await open()
  assert.equal(scores.size,0)
  assert.equal(writes.length,count)
  assert.equal(await name.inputValue(),'')
  assert.equal(await x.inputValue(),'')
  await post.click()
  await own.waitFor()
  assert.equal(scores.size,1)
  const [resumed]=scores.values()
  assert.equal(value(resumed),1400)
  assert(anonymous(resumed))
  assert.deepEqual(errors,[])
  console.log('OK: seven languages, separate attempts, opt-in nickname and X per score, retry after reload, deletion, restart, no external requests')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
