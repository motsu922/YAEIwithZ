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
 .replace('</body>',()=>['lang','simulation','armory','scores','rank','coop-lobby','team-rank'].map(n=>'<script>'+read(n+'.js')+'</script>').join('')+'</body>')

function mock(){
 const factory=createZScores
 const root='projects/yaei-wild-camp-922/databases/(default)/documents',api='https://firestore.googleapis.com/v1/'+root
 const session={uid:'mocked-team-owner',token:'mocked-session'}
 const data=window.service={docs:{},auth:0,creates:0,edits:0,removed:0,offline:false,errors:[]}
 window.ZCoopNet={waiting:async()=>0}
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
   const q=request.structuredQuery,collection=q.from[0].collectionId
   expect(['zTeamScores','zCpuScores'].includes(collection)&&q.orderBy[0].field.fieldPath==='score'&&q.limit===25,'invalid team query')
   return reply(Object.values(data.docs).filter(d=>d.name.startsWith(root+'/'+collection+'/')).sort((a,b)=>b.fields.score.integerValue-a.fields.score.integerValue)
    .slice(0,25).map(document=>({document})))
  }
  if(/^\/z(Team|Cpu)(Scores|Owners)\//.test(query)){
   const found=data.docs[root+query]
   return reply(found||{},found?200:404)
  }
  expect(query===':commit'&&options.headers.Authorization==='Bearer '+session.token,'expected authenticated team commit')
  if(data.offline)return reply({},503)
  const [a,b]=request.writes
  const target=a.delete||b?.update.name||a.update.name
  const kind=target.startsWith(root+'/zCpuScores/')?'Cpu':'Team'
  expect(target.startsWith(root+'/z'+kind+'Scores/'),'public score path')
  const owner=root+'/z'+kind+'Owners/'+target.slice(-32)
  if(a.delete){
   expect(b.delete===owner,'paired deletion')
   delete data.docs[a.delete];delete data.docs[b.delete];data.removed++
  }else if(a.updateMask){
   expect(!b&&a.updateMask.fieldPaths.join()==='nickname'&&a.currentDocument.exists,'name-only update')
   const f=data.docs[a.update.name].fields
   delete f.nickname;Object.assign(f,a.update.fields);data.edits++
  }else{
   const fields=b.update.fields
   expect(a.update.name===owner&&a.update.fields.uid.stringValue===session.uid,'private owner')
   expect(!a.currentDocument.exists&&!b.currentDocument.exists&&!data.docs[b.update.name],'one new score')
   const cpu=kind==='Cpu'
   expect(Object.keys(fields).sort().join()===(cpu?'cleared,cpu,kills,score,seconds,size':'cleared,kills,score,seconds,size'),'anonymous public data')
   if(cpu)expect(fields.size.integerValue==='4'&&['1','2','3'].includes(fields.cpu.integerValue),'CPU count')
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
   assert.equal(await page.getAttribute('#teamHumanTab','aria-pressed'),'true')
   await page.click('#teamCpuTab')
   await page.waitForSelector('#teamRefresh:enabled')
   assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
   assert.equal(await page.locator('.teamRow').count(),0)
   assert(await page.innerText('#teamList'))
   assert(await page.isHidden('#teamEditor'))
   assert(await page.evaluate(()=>document.querySelector('#teamRanking').scrollWidth<=document.querySelector('#teamRanking').clientWidth+1))
   await page.click('#teamClose')
   await page.click('#ranking header button')
  }
  const show=async(id,host,score=1200,cpu=0)=>{
   await page.evaluate(([id,host,score,cpu])=>{
    const run={id,score,kills:2,seconds:(score-200)/10,cleared:0,size:4}
    if(cpu)run.cpu=cpu
    ZSquadUI.finish(false,run.kills,run.seconds)
    ZTeamRank.finish(run,host)
    ZTeamRank.finish(run,host)
   },[id,host,score,cpu])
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
  await close()
  // Both boards may contain the same ID. Tabs, retries, editing and deletion stay independent.
  const before=await page.evaluate(()=>service.auth)
  await page.evaluate(()=>{
   for(const [size,cpu] of [[4,0],[4,4],[4,1.5],[3,2],[4,'1']]){
    ZTeamRank.finish({id:'d'.repeat(32),score:10,kills:0,seconds:1,cleared:0,size,cpu},true)
   }
  })
  await show(second,false,1900,2)
  assert.match(await page.innerText('#squadRanking'),/CPU/)
  await page.click('#squadRanking')
  await page.waitForSelector('#teamRefresh:enabled')
  assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
  assert.equal(await page.locator('.teamRow').count(),0)
  assert(await page.isHidden('#teamEditor'))
  assert.equal(await page.evaluate(()=>service.auth),before)
  await close()
  await page.evaluate(()=>{service.offline=true})
  await show(second,true,1900,2)
  await page.click('#squadRanking')
  await page.waitForFunction(()=>document.querySelector('#teamStatus').textContent.includes('接続'))
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  await page.evaluate(()=>{service.offline=false;dispatchEvent(new Event('online'))})
  await page.waitForFunction(()=>service.creates===3)
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'240')
  await page.click('#teamCpuTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'1,900')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(3)'),'2+2')
  await page.fill('#teamName','雲海')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/雲海/)
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'')
  assert.equal(await page.locator('#teamPick option').count(),1)
  await close()
  for(const [id,n] of [[first,3],['c'.repeat(32),1]]){
   await show(id,true,2000+n*10,n)
   await page.click('#squadRanking')
   await page.waitForSelector('#teamName:enabled')
   assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
   assert.equal(await page.innerText('.teamRow.mine span:nth-child(3)'),(4-n)+'+'+n)
   assert(await page.evaluate(()=>document.querySelector('#teamRanking').scrollWidth<=document.querySelector('#teamRanking').clientWidth+1))
   await close()
  }
  await page.evaluate(()=>document.querySelector('#ranking').showModal())
  await page.click('#teamOpen')
  await page.waitForSelector('#teamRefresh:enabled')
  assert.equal(await page.getAttribute('#teamHumanTab','aria-pressed'),'true')
  await page.click('#teamCpuTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.locator('#teamPick option').count(),3)
  assert.deepEqual(await page.locator('.teamRow:not(.teamColumns) span:nth-child(3)').allTextContents(),['1+3','3+1','2+2'])
  await page.selectOption('#teamPick',second)
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'雲海')
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.locator('#teamPick option').count(),2)
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamPick'),second)
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'240')
  assert.deepEqual(await page.evaluate(id=>[service.creates,service.edits,service.removed,service.errors,
   localStorage.getItem('yaeiwithz.v1.cpu.'+id),JSON.parse(localStorage.getItem('yaeiwithz.v1.team.'+id)).pending],second),[5,3,2,[],null,false])
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK: seven languages, one host post, read-only guests, 25+, team and CPU isolation, 1+3/2+2/3+1, offline retry, names per match, removal, solo scores untouched')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
