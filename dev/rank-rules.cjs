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
 let saved=null
 const uid='test-'+crypto.randomUUID(),localStorage={getItem(){return saved},setItem(k,v){saved=v}}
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
 await a.scores.remove()
 assert(!(await b.scores.list()).rows.some(r=>r.id===a.scores.id()))
 await b.scores.remove()
 console.log('OK: anonymous auto-post, public top 25, ownership, private UID, score and X validation, multilingual profiles, edits, concurrent best, clear, delete')
}
testRules().catch(e=>{console.error(e);process.exitCode=1})
