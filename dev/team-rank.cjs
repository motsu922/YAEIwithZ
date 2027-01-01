// node dev/team-rank.cjs [--webkit]
// Host the actual dialogs entirely in memory. No server or Firebase required.
'use strict'
const {chromium,webkit}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const wk=process.argv.includes('--webkit')
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
const url='http://127.0.0.1/z/'
const fixture=read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')
 .replace(/<link rel="stylesheet"[^>]+>/g,'')
 .replace('</head>','<style>'+['style','rank','coop','team-rank'].map(n=>read(n+'.css')).join('\n')+'</style></head>')
 .replace('</body>',()=>['lang','scores','rank','coop-lobby','team-rank'].map(n=>'<script>'+read(n+'.js')+'</script>').join('')+'</body>')

function mock(){
 const factory=createZScores
 const root='projects/yaei-wild-camp-922/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root
 const session={uid:'mocked-team-owner',token:'mocked-session'}
 const data=window.service={docs:{},auth:0,creates:0,edits:0,removed:0,offline:false,errors:[]}
 window.createZScores=()=>({...factory(),session:async()=>{data.auth++;return session}})
 function expect(test,why){if(!test){data.errors.push(why);throw Error(why)}}
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status})
 for(let n=1;n<=25;n++){
  const name=root+'/zTeamScores/'+String(n).padStart(32,'0')
  data.docs[name]={name,fields:{seconds:{integerValue:180},cleared:{integerValue:1},kills:{integerValue:0},size:{integerValue:2},score:{integerValue:4300}}}
 }
 window.fetch=async(url,options)=>{
  expect(url.startsWith(api),'unexpected endpoint')
  const query=url.slice(api.length),request=options.body&&JSON.parse(options.body)
  if(query===':runQuery'){
   const q=request.structuredQuery
   expect(q.from[0].collectionId==='zTeamScores'&&q.orderBy[0].field.fieldPath==='score'&&q.limit===25,'invalid team query')
   return reply(Object.values(data.docs).filter(d=>d.fields.score).sort((a,b)=>b.fields.score.integerValue-a.fields.score.integerValue)
    .slice(0,25).map(document=>({document})))
  }
  if(query.startsWith('/zTeam')){
   const found=data.docs[root+query]
   return reply(found||{},found?200:404)
  }
  expect(query===':commit'&&options.headers.Authorization==='Bearer '+session.token,'expected authenticated team commit')
  if(data.offline)return reply({},503)
  const [a,b]=request.writes
  if(a.delete){
   expect(a.delete.includes('/zTeamScores/')&&b.delete.includes('/zTeamOwners/')&&a.delete.slice(-32)===b.delete.slice(-32),'paired deletion')
   delete data.docs[a.delete];delete data.docs[b.delete];data.removed++
  }else if(a.updateMask){
   expect(!b&&a.updateMask.fieldPaths.join()==='nickname'&&a.currentDocument.exists,'name-only update')
   const f=data.docs[a.update.name].fields
   delete f.nickname;Object.assign(f,a.update.fields);data.edits++
  }else{
   const id=b.update.name.slice(-32)
   expect(a.update.name===root+'/zTeamOwners/'+id&&a.update.fields.uid.stringValue===session.uid,'private owner')
   expect(!a.currentDocument.exists&&!b.currentDocument.exists&&!data.docs[b.update.name],'one new score')
   expect(Object.keys(b.update.fields).sort().join()==='cleared,kills,score,seconds,size','anonymous public data')
   expect(b.updateTransforms[0].fieldPath==='at'&&b.updateTransforms[0].setToServerValue==='REQUEST_TIME','timestamp')
   data.docs[a.update.name]=a.update;data.docs[b.update.name]=b.update;data.creates++
  }
  return reply({})
 }
 ZSquadUI.init({leave:()=>ZSquadUI.reset()})
 ZTeamRank.init()
}
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge'})
 const errors=[]
 try{
  const page=await browser.newPage({viewport:{width:320,height:568},locale:'ja-JP',serviceWorkers:'block',hasTouch:true,isMobile:true})
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:fixture}):r.abort())
  await page.goto(url)
  await page.evaluate(mock)
  for(const code of ['en','ko','zh','es','pt','th','ja']){
   await page.selectOption('#language',code)
   await page.evaluate(()=>document.querySelector('#ranking').showModal())
   await page.click('#teamOpen')
   await page.waitForSelector('.teamRow:nth-child(26)')
   assert(await page.innerText('#teamTitle'))
   assert.equal(await page.locator('.teamRow').count(),26)
   assert(await page.isHidden('#teamEditor'))
   assert(await page.evaluate(()=>document.querySelector('#teamRanking').scrollWidth<=document.querySelector('#teamRanking').clientWidth+1))
   await page.click('#teamClose')
   await page.click('#ranking header button')
  }
  const show=async(id,host,score=1200)=>{
   await page.evaluate(([id,host,score])=>{
    const run={id,score,kills:2,seconds:(score-200)/10,cleared:0,size:4}
    ZSquadUI.finish(false,run.kills,run.seconds)
    ZTeamRank.finish(run,host)
    ZTeamRank.finish(run,host)
   },[id,host,score])
   return page.innerText('#squadResult')
  }
  const close=async()=>{await page.click('#teamClose');await page.click('#squadHome')}
  const first='a'.repeat(32),second='b'.repeat(32)
  const guest=await show(first,false)
  await page.click('#squadRanking')
  await page.waitForSelector('.teamRow:nth-child(26)')
  assert(await page.isHidden('#teamEditor'))
  assert.equal(await page.evaluate(()=>service.auth),0)
  await close()
  assert.equal(await show(first,true),guest)
  await page.click('#squadRanking')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.evaluate(()=>service.creates),1)
  assert.equal(await page.locator('.teamRow.mine span:first-child').innerText(),'25+')
  await page.fill('#teamName','<svg>')
  assert(await page.isDisabled('#teamSave'))
  await page.fill('#teamName','紅葉 7')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/紅葉 7/)
  await close()
  await page.evaluate(()=>{service.offline=true})
  await show(second,true,240)
  await page.waitForFunction(()=>service.auth>=3)
  await page.click('#squadRanking')
  await page.waitForFunction(()=>document.querySelector('#teamStatus').textContent.includes('接続'))
  await page.evaluate(()=>{service.offline=false;dispatchEvent(new Event('online'))})
  await page.waitForFunction(()=>service.creates===2)
  await page.click('#teamRefresh')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'')
  assert.equal(await page.inputValue('#teamPick'),second)
  await page.selectOption('#teamPick',first)
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'紅葉 7')
  await page.fill('#teamName','')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/Z-AAAAAA/)
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamPick'),second)
  await page.evaluate(()=>ZTeamRank.finish({id:'bad',score:10,kills:0,seconds:1,cleared:0,size:2},true))
  assert.deepEqual(await page.evaluate(()=>[service.creates,service.edits,service.removed,service.errors,localStorage.getItem('yaeiwithz.v2.best')]),[2,2,1,[],null])
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK: seven languages, one host post, read-only guests, 25+, offline retry, names per match, removal, solo scores untouched')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
