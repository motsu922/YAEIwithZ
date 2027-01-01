// Start the Firestore emulator with --project_id demo-yaei-z and the
// hosting repository's firestore.rules. This test only addresses loopback.
'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const test='http://127.0.0.1:18533/v1/projects/demo-yaei-z/databases/(default)/documents'
const app='projects/yaei-wild-camp-922/databases/(default)/documents'
function token(uid){
 const jwt=part=>Buffer.from(JSON.stringify(part)).toString('base64url')
 return jwt({alg:'none',typ:'JWT'})+'.'+jwt({sub:uid,user_id:uid,aud:'demo-yaei-z',iat:1,exp:3000000000,iss:'https://securetoken.google.com/demo-yaei-z',firebase:{sign_in_provider:'anonymous'}})+'.'
}
function client(){
 const saved=new Map()
 const uid='test-'+crypto.randomUUID(),localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}
 const requests=[]
 async function fake(url,opts){
  const auth={localId:uid,idToken:token(uid),refreshToken:'local',refresh_token:'local',user_id:uid,id_token:token(uid)}
  if(/^https:\/\/(securetoken|identitytoolkit)\.googleapis\.com/.test(url))return Response.json(auth)
  assert(url.startsWith('https://firestore.googleapis.com/v1/'+app))
  if(opts.body)opts.body=opts.body.replaceAll('yaei-wild-camp-922','demo-yaei-z')
  const response=await fetch(test+url.slice(('https://firestore.googleapis.com/v1/'+app).length),opts)
  requests.push({url,opts,status:response.status})
  return response
 }
 const src=fs.readFileSync(__dirname+'/../scores.js','utf8')
 const scores=vm.runInNewContext(src+';createZScores()',{fetch:fake,location:{protocol:'http:'},crypto,localStorage,URLSearchParams,AbortController,setTimeout,clearTimeout})
 return {scores,uid,requests}
}
async function testRules(){
 const a=client(),b=client(),first={score:320,kills:2,seconds:12,cleared:0}
 await a.scores.list()
 assert(!a.scores.id())
 await a.scores.publish(first)
 const record=(await b.scores.list()).rows.find(r=>r.id===a.scores.id())
 assert.equal(record.score,320)
 assert.equal(record.nickname,'')
 assert.equal(record.xHandle,'')
 const firstWrite=JSON.parse(a.requests.find(r=>r.url.endsWith(':commit')).opts.body).writes.at(-1)
 assert.deepEqual(Object.keys(firstWrite.update.fields).sort(),['cleared','kills','score','seconds'])
 assert(!JSON.stringify(record).includes(a.uid))
 await assert.rejects(a.scores.publish({...first,score:321}),/403/)
 await assert.rejects(a.scores.publish({...first,score:2820,cleared:1}),/403/)
 await b.scores.publish({...first,score:430,seconds:23},'  山猫 ・ 12 ',' @Night_Owl23 ')
 const other=(await a.scores.list()).rows.find(r=>r.id===b.scores.id())
 assert.equal(other.nickname,'山猫 ・ 12')
 assert.equal(other.xHandle,'Night_Owl23')
 assert.equal(await a.scores.publish(first),false)
 const best={score:4500,kills:2,seconds:180,cleared:1}
 await a.scores.publish(best,'狐')
 const posted=(await a.scores.list()).mine
 assert.equal(posted.score,4500)
 assert.equal(posted.nickname,'狐')
 const write=a.requests.filter(r=>r.opts.method==='POST'&&r.url.endsWith(':commit')).at(-1)
 const body=write.opts.body.replace('"4500"','"4600"').replace('"kills":{"integerValue":"2"','"kills":{"integerValue":"3"')
 const headers={...write.opts.headers,Authorization:'Bearer '+token(b.uid)}
 assert.equal((await fetch(test+':commit',{method:'POST',headers,body})).status,403)
 for(const name of ['Roça','山道_23','별빛','小虎-1','ผู้รอดชีวิต','冒険'.repeat(8)]){
  await a.scores.publish(first,name)
  assert.deepEqual({...((await a.scores.list()).mine)},{...posted,nickname:name})
 }
 const patch=a.requests.filter(r=>r.url.endsWith(':commit')).at(-1)
 assert.equal((await fetch(test+':commit',{method:'POST',headers,body:patch.opts.body.replace('冒険'.repeat(8),'Other')})).status,403)
 const raw=JSON.parse(patch.opts.body)
 async function mutate(){
  return (await fetch(test+':commit',{...patch.opts,body:JSON.stringify(raw)})).status
 }
 for(const name of ['<script>',' @mail','x'.repeat(17),'あ'.repeat(17),'A\u202eB','A\nZ','___']){
  await assert.rejects(a.scores.publish(first,name),/Invalid nickname/)
  raw.writes[0].update.fields.nickname.stringValue=name
  assert.equal(await mutate(),403)
 }
 raw.writes[0].update.fields={nickname:{stringValue:'Changed'},kills:{integerValue:'1'}}
 raw.writes[0].updateMask.fieldPaths.push('kills')
 assert.equal(await mutate(),403)
 assert(await a.scores.publish(best,''))
 assert.deepEqual({...((await a.scores.list()).mine)},{...posted,nickname:''})
 const commits=c=>c.requests.filter(r=>r.url.endsWith(':commit'))
 const latest=c=>JSON.parse(commits(c).at(-1).opts.body).writes.at(-1)
 for(const [input,value] of [['',''],['  ',''],['@A','A'],['x_12','x_12'],[' @Zed_1 ','Zed_1'],['A'.repeat(15),'A'.repeat(15)]]){
  assert.equal(a.scores.handle(input),value)
 }
 assert(await a.scores.publish(first,'','@Camp_922'))
 assert.deepEqual({...((await a.scores.list()).mine)},{...posted,nickname:'',xHandle:'Camp_922'})
 const xPatch=latest(a)
 assert.deepEqual(xPatch.updateMask.fieldPaths,['nickname','xHandle'])
 assert.deepEqual(xPatch.update.fields,{xHandle:{stringValue:'Camp_922'}})
 assert(!xPatch.updateTransforms)
 async function send(op,auth=patch.opts.headers){
  return (await fetch(test+':commit',{method:'POST',headers:auth,body:JSON.stringify({writes:[op]})})).status
 }
 assert.equal(await send(xPatch,headers),403,'The other account cannot edit this profile')
 for(const value of ['@','@@test','two words','evil.com','a/b','a-b','Ａ','山','x'.repeat(16),'X\nY']){
  assert.equal(a.scores.handle(value),null)
  await assert.rejects(a.scores.publish(best,'',value),/Invalid X handle/)
 }
 for(const value of ['','@Test','foo.bar','-','@','a'.repeat(16),'名','x/y','x\ny']){
  xPatch.update.fields.xHandle={stringValue:value}
  assert.equal(await send(xPatch),403,'Invalid stored X handle '+value)
 }
 xPatch.update.fields.xHandle={integerValue:'123'}
 assert.equal(await send(xPatch),403)
 const better={score:4600,kills:3,seconds:180,cleared:1}
 const highest={score:4700,kills:4,seconds:180,cleared:1}
 assert(await a.scores.publish(first,'石の上','@Wolf_9'))
 const count=commits(a).length
 for(const attempt of [first,best])assert.equal(await a.scores.publish(attempt),false)
 assert.equal(commits(a).length,count,'Equal and lower auto-posts skip the write')
 assert(await a.scores.publish(better))
 const auto=latest(a)
 assert.deepEqual(auto.updateMask.fieldPaths,['score','kills','seconds','cleared'])
 assert.deepEqual({...((await a.scores.list()).mine)},{id:posted.id,...better,nickname:'石の上',xHandle:'Wolf_9'})
 assert(await a.scores.publish(highest,'Sora',''))
 assert.equal(await send(auto),403,'A delayed score must not overwrite a better one')
 assert.deepEqual({...((await a.scores.list()).mine)},{id:posted.id,...highest,nickname:'Sora',xHandle:''})
 // The old two-argument API updates only the name. A fresh profile and a
 // simultaneous auto-post must share one session and preserve both fields.
 const c=client()
 await Promise.all([c.scores.publish(first),c.scores.publish(best,'Robin','@bird_12'),c.scores.publish(better),c.scores.publish(first)])
 assert.equal(commits(c).length,3)
 assert.deepEqual({...((await c.scores.list()).mine)},{id:c.scores.id(),...better,nickname:'Robin',xHandle:'bird_12'})
 await c.scores.publish(first,'Bird')
 assert.equal((await c.scores.list()).mine.xHandle,'bird_12')
 await c.scores.publish(first,'','')
 assert.deepEqual({...((await c.scores.list()).mine)},{id:c.scores.id(),...better,nickname:'',xHandle:''})
 await c.scores.remove()
 assert.equal((await fetch(test+'/zOwners/'+a.uid,{headers})).status,403)
 assert.equal((await fetch(test+'/zScores?pageSize=26')).status,403)
 const legacyId=a.scores.id()
 await testRuns(a,b)
 assert(!(await b.scores.list()).rows.some(r=>r.id===legacyId))
 await b.scores.remove()
 console.log('OK: legacy best, separate anonymous runs, dawn snapshots, per-run names, private ownership, atomic batch removal')
}
async function testRuns(legacy,other){
 const a=client(),scores=a.scores,root=app.replace('yaei-wild-camp-922','demo-yaei-z')
 const owner='/zOwners/'+a.uid,links=owner+'/runs/',score='/zScores/'
 const page=size=>owner+'/runs?pageSize='+size
 const fresh=()=>crypto.randomUUID().replaceAll('-','')
 const headers=user=>({'Content-Type':'application/json',Authorization:'Bearer '+token(user.uid)})
 const read=(path,user)=>fetch(test+path,user?{headers:headers(user)}:{})
 const commit=async(user,...writes)=>(await fetch(test+':commit',{method:'POST',headers:headers(user),body:JSON.stringify({writes})})).status
 const stamped=(path,fields={})=>({update:{name:root+path,fields},updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]})
 const statWrite=({id,...stats})=>stamped(score+id,Object.fromEntries(Object.entries(stats).map(([key,value])=>[key,{integerValue:String(value)}])))
 const first={id:fresh(),score:320,kills:2,seconds:12,cleared:0}
 const lower={id:fresh(),score:60,kills:0,seconds:6,cleared:0}
 const tie={...lower,id:fresh()}
 const early={...lower,id:fresh(),score:0,seconds:0}
 const dawn={id:fresh(),score:4500,kills:2,seconds:180,cleared:1}
 const second={...dawn,score:4610,kills:3,seconds:181}
 const all=[first,lower,tie,early,dawn,{...lower,id:fresh()}]
 await scores.publish(first)
 await scores.publish(first,'ひとり','@Camp9')
 await Promise.all(all.slice(1).map(r=>scores.publish(r)))
 await scores.publish(lower)
 const rows=(await scores.list(lower.id)).rows
 assert.equal(rows.filter(row=>all.some(r=>r.id===row.id)).length,all.length,'Each distinct ID gets one row, even for ties or lower scores')
 for(const run of all){
  const row=rows.find(r=>r.id===run.id)
  assert.equal(row.score,run.score)
  assert.equal(row.nickname,run===first?'ひとり':'')
  assert.equal(row.xHandle,run===first?'Camp9':'')
 }
 assert.equal((await scores.list(lower.id)).mine.id,lower.id)
 assert.equal((await read(owner,a)).status,404,'A new client needs no legacy parent document')
 const privateDoc=await read(links+first.id,a)
 assert.equal(privateDoc.status,200)
 assert.deepEqual(Object.keys((await privateDoc.json()).fields),['at'])
 const publicDoc=await (await read(score+first.id)).json()
 assert(!JSON.stringify(publicDoc).includes(a.uid),'UID must stay private')
 for(const user of [null,other]){
  assert.equal((await read(links+first.id,user)).status,403)
  assert.equal((await read(page(5),user)).status,403)
 }
 assert.equal((await read(page(26),a)).status,403)
 assert.equal((await read(page(5),a)).status,200)
 const next={...first,id:fresh()}
 assert.equal(await commit(a,statWrite(next)),403,'Public score alone')
 assert.equal(await commit(a,stamped(links+next.id)),403,'Private link alone')
 assert.equal(await commit(a,stamped(links+next.id),statWrite({...next,score:321})),403,'Invalid total')
 assert.equal(await commit(a,stamped(links+next.id),statWrite({...next,score:0})),403,'Only a zero-second loss can score zero')
 assert.equal(await commit(a,stamped(links+next.id),statWrite(next),{update:{name:root+owner,fields:{id:{stringValue:next.id}}}}),403,'No dual legacy ownership')
 assert.equal(await commit(a,stamped(links+legacy.scores.id())),403,'Cannot claim an existing legacy record')
 assert.equal(await commit(other,stamped('/zOwners/'+other.uid+'/runs/'+first.id)),403,'Cannot claim an existing run')
 assert.equal(await commit(a,stamped(links+first.id)),403,'Link timestamp is immutable')
 const profile={update:{name:root+score+first.id,fields:{nickname:{stringValue:'Other'}}},updateMask:{fieldPaths:['nickname']}}
 assert.equal(await commit(other,profile),403,'Private profile edit by another client')
 profile.update.fields.nickname.stringValue='<bad>'
 assert.equal(await commit(a,profile),403,'Invalid nickname')
 const delScore={delete:root+score+first.id},delLink={delete:root+links+first.id}
 assert.equal(await commit(a,delScore),403)
 assert.equal(await commit(a,delLink),403)
 assert.equal(await commit(other,delScore,delLink),403)
 assert.equal(await commit(a,statWrite({...first,seconds:13,score:330})),403,'A completed loss cannot be overwritten')
 assert.equal(await commit(other,statWrite(second)),403,'Only the owner may advance a dawn checkpoint')
 assert.equal(await commit(a,statWrite({...dawn,seconds:211,kills:0,score:4610})),403,'Dawn progress cannot lose kills')
 await scores.publish(dawn,'Dawn','@Dawn1')
 await scores.publish(second)
 assert.equal(await scores.publish(dawn,'Stale','@Delayed'),false)
 assert.deepEqual({...((await scores.list(dawn.id)).mine)},{...second,nickname:'',xHandle:''},'Dawn identity must not carry over to the loss')
 await scores.publish(second,'Two','')
 await scores.publish(second)
 assert.deepEqual({...((await scores.list(dawn.id)).mine)},{...second,nickname:'Two',xHandle:''})
 assert.equal(await commit(a,statWrite({...second,seconds:182,score:4620})),403,'A second loss needs a fresh run ID')
 await scores.publish(first,'','')
 assert.deepEqual({...((await scores.list(first.id)).mine)},{...first,nickname:'',xHandle:''})
 // An upgraded client keeps its old best and can also own per-run rows.
 const migrated={...lower,id:fresh()}
 await legacy.scores.publish(migrated)
 assert.equal((await legacy.scores.list(migrated.id)).mine.nickname,'')
 assert.equal((await legacy.scores.list(legacy.scores.id())).mine.nickname,'Sora')
 await scores.remove()
 for(const r of all){
  assert.equal((await read(score+r.id)).status,404,'All public rows are deleted, including the second page')
  assert.equal((await read(links+r.id,a)).status,404)
 }
 assert.equal((await read(score+migrated.id)).status,200,'Other devices remain untouched')
 assert.equal((await read(score+other.scores.id())).status,200)
 await legacy.scores.remove()
 assert.equal((await read(score+migrated.id)).status,404,'Opting out removes new records as well as the legacy best')
}
testRules().catch(e=>{console.error(e);process.exitCode=1})
