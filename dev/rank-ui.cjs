// Exercise the complete ranking dialog. The anonymous account and score
// service only exist in memory in this test. No external requests are sent.
'use strict'
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
assert.equal(url.hostname,'127.0.0.1')
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',hasTouch:wk,isMobile:wk,viewport:wk?{width:375,height:812}:{width:1240,height:720}})
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const legacy={name:'zScores/abcdef987654',fields:{score:{integerValue:'200'},kills:{integerValue:'1'},seconds:{integerValue:'10'},cleared:{integerValue:'0'}}}
  let mine=null,auth=0,interrupt=false
  await page.route('**/*',async route=>{
   const request=route.request(),dest=new URL(request.url())
   if(dest.origin===url.origin)return route.continue()
   const reply=(json,status=200)=>route.fulfill({status,json,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}})
   if(request.method()==='OPTIONS')return reply({})
   if(['securetoken.googleapis.com','identitytoolkit.googleapis.com'].includes(dest.hostname)){
    auth++
    return reply({localId:'test',user_id:'test',idToken:'mock',id_token:'mock',refreshToken:'mock',refresh_token:'mock'})
   }
   if(dest.hostname==='firestore.googleapis.com'){
    if(dest.pathname.endsWith(':runQuery'))return reply((mine?[mine,legacy]:[legacy]).map(document=>({document})))
    if(dest.pathname.includes('/zScores/'))return mine?reply(mine):reply({},404)
    if(dest.pathname.endsWith(':commit')){
     const ops=request.postDataJSON().writes
     if(interrupt)return reply({},503)
     writes.push(ops)
     const op=ops.find(w=>(w.delete||w.update.name).includes('/zScores/'))
     if(op.delete)mine=null
     else if(op.updateMask){
      for(const key of op.updateMask.fieldPaths)delete mine.fields[key]
      Object.assign(mine.fields,op.update.fields)
     }else mine=op.update
     return reply({})
    }
   }
   errors.push('Unexpected request to '+dest.hostname)
   await route.abort()
  })
  await page.addInitScript(()=>localStorage.setItem('yaeiwithz.v2.best',JSON.stringify({score:320,seconds:12,kills:2,cleared:0})))
  await page.goto(url.href)
  await page.waitForSelector('#start:enabled')
  const name=page.locator('#rankName'),x=page.locator('#rankX'),post=page.locator('#postBest'),own=page.locator('.rankRow.mine span:nth-child(2)')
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
  await page.click('#ranking header button')
  // Simulate a failed write, followed by a reconnect and a higher best.
  const finish=seconds=>page.evaluate(t=>ZRank.finish({seconds:0,t,totalKills:0,kills:4,day:1,result:'lose'}),seconds)
  interrupt=true
  await finish(24)
  await page.waitForFunction(()=>document.querySelector('#postBest').textContent==='再接続')
  assert.equal(mine.fields.score.integerValue,'320')
  interrupt=false
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await page.waitForFunction(()=>!localStorage.getItem('yaeiwithz.v2.best.pending'))
  await open()
  assert.equal(mine.fields.score.integerValue,'640')
  assert.equal(mine.fields.xHandle.stringValue,'Zcamp_1')
  assert.equal(mine.fields.nickname.stringValue,'月夜の山猫')
  assert.deepEqual(writes.at(-1)[0].updateMask.fieldPaths,['score','kills','seconds','cleared'])
  await page.click('#unpost')
  await page.click('#unpost')
  await page.waitForSelector('#rankName:enabled')
  assert.equal(await own.count(),0)
  assert.equal(mine,null)
  const count=writes.length
  await page.click('#ranking header button')
  await finish(100)
  await open()
  assert.equal(mine,null)
  assert.equal(writes.length,count)
  assert.equal(await name.inputValue(),'')
  assert.equal(await x.inputValue(),'')
  await post.click()
  await own.waitFor()
  assert.equal(mine.fields.score.integerValue,'1400')
  assert(!mine.fields.nickname&&!mine.fields.xHandle)
  assert.deepEqual(errors,[])
  console.log('OK: seven languages, opt-in nickname, X profile links, anonymous fallback, retry, deletion, restart, no external requests')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
