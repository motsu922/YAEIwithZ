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
  const name=root+'/zTeamWaveScores/'+String(n).padStart(32,'0')
  data.docs[name]={name,fields:{waves:{integerValue:8},kills:{integerValue:3},size:{integerValue:2},score:{integerValue:4300}}}
  // Old anonymous scores and malformed optional lists still count.
  if(n===1)data.docs[name].fields.players={arrayValue:{values:[{stringValue:'<img>'}]}}
  if(n===2)data.docs[name].fields.players={arrayValue:{values:['A','B','C'].map(stringValue=>({stringValue}))}}
 }
 window.fetch=async(url,options)=>{
  expect(url.startsWith(api),'unexpected endpoint')
  const query=url.slice(api.length),request=options.body&&JSON.parse(options.body)
  if(query===':runQuery'){
   const q=request.structuredQuery,collection=q.from[0].collectionId
   expect(['zTeamScores','zCpuScores','zTeamWaveScores','zCpuWaveScores','zWaveScores'].includes(collection)&&q.orderBy[0].field.fieldPath==='score'&&
    q.orderBy[0].direction==='DESCENDING'&&q.limit===25,'invalid team query')
   return reply(Object.values(data.docs).filter(d=>d.name.startsWith(root+'/'+collection+'/')).sort((a,b)=>b.fields.score.integerValue-a.fields.score.integerValue)
    .slice(0,25).map(document=>({document})))
  }
  if(/^\/z(Team|Cpu|TeamWave|CpuWave|Wave)(Scores|Owners)\//.test(query)){
   const found=data.docs[root+query]
   return reply(found||{},found?200:404)
  }
  expect(query===':commit'&&options.headers.Authorization==='Bearer '+session.token,'expected authenticated team commit')
  if(data.offline)return reply({},503)
  const [a,b]=request.writes
  const target=a.delete||b?.update.name||a.update.name
  const kind=['Team','Cpu','TeamWave','CpuWave','Wave'].find(k=>target.startsWith(root+'/z'+k+'Scores/'))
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
   const cpu=kind.startsWith('Cpu')
   const fieldList=kind.endsWith('Wave')?['kills','score','waves']:['cleared','kills','score','seconds']
   if(kind!=='Wave')fieldList.push('size')
   if(cpu)fieldList.push('cpu')
   if(fields.players){
    const values=fields.players.arrayValue.values
    expect(['TeamWave','CpuWave'].includes(kind)&&values.length>0&&values.length<=fields.size.integerValue-(fields.cpu?.integerValue||0),'human seats only')
    expect(values.every(v=>Object.keys(v).join()==='stringValue'&&v.stringValue&&createZScores().nickname(v.stringValue)===v.stringValue),'clean player names')
    fieldList.push('players')
   }
   expect(Object.keys(fields).sort().join()===fieldList.sort().join(),'public data')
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
  await page.evaluate(()=>{window.ZAssets={};ZTeamRank.init();delete window.ZAssets})
  assert.equal(await page.locator('#teamTitleOpen,#teamRanking').count(),0,'No online ranking entry in standalone mode')
  await page.evaluate(mock)
  for(const code of ['en','ko','zh','es','pt','th','ja']){
   await page.selectOption('#language',code)
   // The title opens the board directly, with neither the lobby nor the solo board behind it.
   for(const [width,height] of [[320,480],[568,320]]){
    await page.setViewportSize({width,height})
    assert(await page.evaluate(()=>{
     const links=[...document.querySelectorAll('#intro .campLinks > *')]
     return links.length===3&&links[1].id==='teamTitleOpen'&&links.every(el=>{
      const r=el.getBoundingClientRect()
      return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&r.height>=44&&
       el.scrollWidth<=el.clientWidth+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
     })
    }),code+' title links at '+width+'×'+height)
   }
   await page.tap('#teamTitleOpen')
   await page.waitForSelector('.teamRow:nth-child(26)')
   assert.equal(await page.locator('.teamPlayers').count(),0)
   assert.equal(await page.innerText('#teamTitleOpen span'),await page.innerText('#teamTitle'))
   assert.equal(await page.getAttribute('#teamHumanTab','aria-pressed'),'true')
   assert.equal(await page.locator('dialog[open]').count(),1)
   await page.tap('#teamCpuTab')
   await page.waitForSelector('#teamRefresh:enabled')
   assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
   if(code==='en')await page.keyboard.press('Escape')
   else await page.tap('#teamClose')
   await page.waitForSelector('#teamRanking',{state:'hidden'})
   assert.equal(await page.locator('dialog[open]').count(),0)
   assert(await page.isVisible('#intro #teamTitleOpen'))
   await page.setViewportSize({width:320,height:568})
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
   assert.equal(await page.locator('#teamTabs button').count(),2)
   assert(await page.isHidden('#teamSeason'))
   assert.match(await page.innerText('#teamDetail'),/500/)
   if(code==='ja')assert.equal(await page.innerText('#teamTitle'),'co-opランキング')
   assert(await page.evaluate(()=>document.querySelector('#teamRanking').scrollWidth<=document.querySelector('#teamRanking').clientWidth+1))
   await page.click('#teamClose')
   await page.click('#ranking header button')
  }
  const show=async(id,host,score=1200,cpu=0,players)=>{
   await page.evaluate(([id,host,score,cpu,players])=>{
    const run={id,score,waves:Math.floor(score/500),kills:score%500/100,size:4}
    if(cpu)run.cpu=cpu
    if(players)run.players=players
    ZSquadUI.finish(false,run.kills,run.waves)
    ZTeamRank.finish(run,host)
    ZTeamRank.finish(run,host)
   },[id,host,score,cpu,players])
   return page.innerText('#squadResult')
  }
  const close=async()=>{await page.click('#teamClose');await page.click('#squadHome')}
  const first='a'.repeat(32),second='b'.repeat(32)
  const full=['山'.repeat(16),'Wild Camper','جبل','W'.repeat(16)],duo=['Kaito','하늘']
  const players=()=>page.locator('.teamRow.mine .teamPlayers bdi').allTextContents()
  const guest=await show(first,false,1200,0,full)
  await page.click('#squadRanking')
  await page.waitForSelector('.teamRow:nth-child(26)')
  assert(await page.isHidden('#teamEditor'))
  assert.equal(await page.evaluate(()=>service.auth),0)
  await close()
  assert.equal(await show(first,true,1200,0,full),guest)
  await page.click('#squadRanking')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.evaluate(()=>service.creates),1)
  assert.equal(await page.locator('.teamRow.mine span:first-child').innerText(),'25+')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(5)'),'2')
  assert.deepEqual(await players(),full)
  for(const [width,height] of [[568,320],[320,568]]){
   await page.setViewportSize({width,height})
   assert(await page.evaluate(()=>['#teamRanking','.teamPlayers','.teamPlayers bdi'].every(s=>
    [...document.querySelectorAll(s)].every(el=>el.scrollWidth<=el.clientWidth+1))),'player names fit '+width)
  }
  await page.fill('#teamName','<svg>')
  assert(await page.isDisabled('#teamSave'))
  await page.fill('#teamName','紅葉 7')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/紅葉 7/)
  assert.deepEqual(await players(),full)
  await close()
  await page.evaluate(()=>{service.offline=true})
  await show(second,true,200)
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
  assert.deepEqual(await players(),full,'clearing the team name does not remove the player list')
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
    ZTeamRank.finish({id:'d'.repeat(32),score:100,kills:1,waves:0,size,cpu},true)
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
  await show(second,true,1900,2,duo)
  await page.click('#squadRanking')
  await page.waitForFunction(()=>document.querySelector('#teamStatus').textContent.includes('接続'))
  assert.deepEqual(await page.evaluate(id=>JSON.parse(localStorage.getItem('yaeiwithz.v1.cpuwave.'+id)).players,second),duo)
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  await page.evaluate(()=>{service.offline=false;dispatchEvent(new Event('online'))})
  await page.waitForFunction(()=>service.creates===3)
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'200')
  await page.click('#teamCpuTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.innerText('.teamRow.mine span:last-of-type'),'1,900')
  assert.deepEqual(await players(),duo)
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('yaeiwithz.v1.cpuwave.'+id)).players,second),undefined)
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(3)'),'2+2')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(5)'),'3')
  await page.fill('#teamName','雲海')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/雲海/)
  assert.deepEqual(await players(),duo)
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'')
  assert.equal(await page.locator('#teamPick option').count(),1)
  await close()
  for(const [id,n] of [[first,3],['c'.repeat(32),1]]){
   await show(id,true,2000+n*100,n,n===3?duo:['A','<script>'])
   await page.click('#squadRanking')
   await page.waitForSelector('#teamName:enabled')
   assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
   assert.equal(await page.innerText('.teamRow.mine span:nth-child(3)'),(4-n)+'+'+n)
   assert.deepEqual(await players(),[],'excess or malformed player names must never upload')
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
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'200')
  assert.deepEqual(await page.evaluate(id=>[service.creates,service.edits,service.removed,service.errors,
   localStorage.getItem('yaeiwithz.v1.cpuwave.'+id),JSON.parse(localStorage.getItem('yaeiwithz.v1.teamwave.'+id)).pending],second),[5,3,2,[],null,false])
  await page.click('#teamClose')
  await page.click('#ranking header button')
  // Waiting uses the same CPU leaderboard. A partial wave grants no completion bonus.
  const local='d'.repeat(32),waiting='e'.repeat(32)
  await page.evaluate(id=>{
   const valid={id,waves:0,kills:7,score:700,size:4,cpu:3}
   for(const fields of [
    {score:701},{waves:1.5,score:1450},{waves:-1,score:200},{kills:-1,score:-100},
    {kills:481,score:48100},{waves:2,kills:1441,score:145100},
    {kills:'7'},{size:3},{cleared:1},{seconds:30},{cpu:2},{id:'bad'}
   ])ZTeamRank.recordCpu({...valid,...fields})
   const legacy={id,waves:0,kills:7,score:700}
   ZTeamRank.finish(legacy,true)
   ZTeamRank.recordCpu(legacy)
   ZTeamRank.recordCpu(valid)
   ZTeamRank.recordCpu(valid)
  },local)
  await page.waitForFunction(()=>service.creates===6)
  assert(await page.isHidden('#squadRanking'))
  assert(await page.isHidden('#teamRanking'))
  await page.evaluate(id=>{
   service.offline=true
   ZTeamRank.recordCpu({id,waves:12,kills:67,score:12700,size:4,cpu:3,players:['Solo']})
   ZTeamRank.openCpu()
  },waiting)
  await page.waitForFunction(()=>document.querySelector('#teamStatus').textContent.includes('接続'))
  assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'200')
  await page.evaluate(()=>{service.offline=false;dispatchEvent(new Event('online'))})
  await page.waitForFunction(()=>service.creates===7)
  await page.click('#teamCpuTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.locator('#teamPick option').count(),4)
  assert.equal(await page.inputValue('#teamPick'),waiting)
  assert.deepEqual(await page.locator('.teamRow.mine span').allTextContents(),['1','Z-EEEEEE','1+3','67','12','12,700'])
  assert.deepEqual(await players(),['Solo'])
  assert.deepEqual(await page.locator('.teamRow:last-child span').allTextContents(),['4','Z-DDDDDD','1+3','7','0','700'])
  assert(await page.isHidden('#teamSeason'))
  assert(await page.evaluate(()=>!Object.keys(service.docs).some(k=>k.includes('/zWave'))))
  assert(await page.evaluate(()=>document.querySelector('#teamRanking').scrollWidth<=document.querySelector('#teamRanking').clientWidth+1))
  await page.fill('#teamName','焚き火')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/焚き火/)
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamPick'),local)
  assert.equal(await page.locator('#teamPick option').count(),3)
  assert.deepEqual(await page.evaluate(id=>[service.creates,service.edits,service.removed,service.errors,
   localStorage.getItem('yaeiwithz.v1.cpuwave.'+id)],waiting),[7,4,3,[],null])
  await page.click('#teamClose')
  // Pending rescues and practice runs still retry on their original boards.
  // Use the same IDs as the new records to exercise cross-board isolation.
  const archived=await page.evaluate(([a,b])=>{
   const old={seconds:600,kills:6,cleared:1,score:9100,size:4,isHost:true,time:1}
   localStorage.setItem('yaeiwithz.v1.cpu.'+a,JSON.stringify({...old,id:a,pending:true,cpu:2}))
   localStorage.setItem('yaeiwithz.v1.team.'+b,JSON.stringify({...old,id:b,pending:false}))
   const training={waves:12,kills:67,score:12700,isHost:true,time:1}
   localStorage.setItem('yaeiwithz.v1.wave.'+a,JSON.stringify({...training,id:a,pending:true}))
   localStorage.setItem('yaeiwithz.v1.wave.'+b,JSON.stringify({...training,id:b,pending:false,time:2}))
   return service.docs
  },[first,second])
  await page.reload()
  await page.evaluate(mock)
  await page.waitForFunction(()=>service.creates===2)
  await page.evaluate(([docs,b])=>{
   Object.assign(service.docs,docs)
   const name='projects/yaei-wild-camp-922/databases/(default)/documents/zTeamScores/'+b
   service.docs[name]={name,fields:{seconds:{integerValue:600},cleared:{integerValue:1},kills:{integerValue:6},size:{integerValue:4},score:{integerValue:9100}}}
   const practice='projects/yaei-wild-camp-922/databases/(default)/documents/zWaveScores/'+b
   service.docs[practice]={name:practice,fields:{waves:{integerValue:12},kills:{integerValue:67},score:{integerValue:12700},nickname:{stringValue:'旧記録'}}}
   document.querySelector('#ranking').showModal()
  },[archived,second])
  await page.click('#teamOpen')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamSeason'),'waves')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(5)'),'0')
  await page.selectOption('#teamSeason','legacy')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(5)'),'10:00')
  await page.fill('#teamName','昔の記録')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/昔の記録/)
  await page.click('#teamCpuTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.innerText('.teamRow.mine span:nth-child(5)'),'10:00')
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamRefresh:enabled')
  assert.equal(await page.locator('.teamRow').count(),0)
  await page.selectOption('#teamSeason','waves')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.locator('.teamRow:not(.teamColumns)').count(),3)
  await page.selectOption('#teamSeason','practice')
  await page.waitForSelector('#teamName:enabled')
  assert(await page.isHidden('#teamTabs'))
  assert.equal(await page.inputValue('#teamName'),'旧記録')
  assert.equal(await page.inputValue('#teamPick'),second)
  assert.equal(await page.locator('#teamPick option').count(),2)
  await page.fill('#teamName','旧記録 2')
  await page.click('#teamSave')
  await page.waitForSelector('#teamName:enabled')
  assert.match(await page.innerText('.teamRow.mine'),/旧記録 2/)
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamPick'),first)
  assert.deepEqual(await page.locator('.teamRow.mine span').allTextContents(),['1','Z-AAAAAA','12','67','12,700'])
  await page.click('#teamRemove')
  await page.click('#teamRemove')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.locator('#teamSeason option[value=practice]').count(),0)
  assert.equal(await page.inputValue('#teamSeason'),'waves')
  assert.equal(await page.getAttribute('#teamCpuTab','aria-pressed'),'true')
  assert.equal(await page.locator('.teamRow:not(.teamColumns)').count(),3)
  await page.click('#teamHumanTab')
  await page.waitForSelector('#teamName:enabled')
  assert.equal(await page.inputValue('#teamName'),'')
  assert.equal(await page.innerText('.teamRow.mine span:last-child'),'200')
  assert.deepEqual(await page.evaluate(()=>[service.creates,service.edits,service.removed,service.errors]),[2,2,3,[]])
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK: seven languages, one host post, read-only guests, 25+, shared CPU board including waiting, legacy practice and rescue owner edits, 1+3/2+2/3+1, offline retry, completed waves, names, removal, solo scores untouched')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
