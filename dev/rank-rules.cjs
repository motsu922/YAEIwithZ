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
 assert(!JSON.stringify(record).includes(a.uid))
 await assert.rejects(a.scores.publish({...first,score:321}),/403/)
 await assert.rejects(a.scores.publish({...first,score:2820,cleared:1}),/403/)
 await b.scores.publish({...first,score:430,seconds:23},'  山猫 ・ 12 ')
 assert.equal((await a.scores.list()).rows.find(r=>r.id===b.scores.id()).nickname,'山猫 ・ 12')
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
 assert.equal((await fetch(test+'/zOwners/'+a.uid,{headers})).status,403)
 assert.equal((await fetch(test+'/zScores?pageSize=26')).status,403)
 await a.scores.remove()
 assert(!(await b.scores.list()).rows.some(r=>r.id===a.scores.id()))
 await b.scores.remove()
 console.log('OK: public top 25, two owners, best only, valid score, private UID, multilingual names, rename, clear, validation, delete')
}
testRules().catch(e=>{console.error(e);process.exitCode=1})
