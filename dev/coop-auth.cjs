// node --test dev/coop-auth.cjs — isolated identities, no network or device storage.
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const source=name=>fs.readFileSync(__dirname+'/../'+name+'.js','utf8')
const scores=source('scores'),network=source('coop-net')
const key='yaeiwithz.v1.rank-session'
const saved={id:'a'.repeat(32),uid:'owner',refresh:'saved-token'}
const original=JSON.stringify(saved)

function world({record,problem,quota=false}={}){
 const records=new Map(),signups=[],refreshes=[]
 if(record!==undefined)records.set(key,record)
 const localStorage={
  getItem:k=>records.get(k)??null,
  setItem(k,v){
   if(quota)throw new DOMException('Full','QuotaExceededError')
   records.set(k,String(v))
  },
  removeItem:k=>records.delete(k)
 }
 const fetch=async(url,opts)=>{
  const {host,pathname}=new URL(url)
  if(host==='identitytoolkit.googleapis.com'&&pathname==='/v1/accounts:signUp'){
   assert.equal(JSON.parse(opts.body).returnSecureToken,true)
   const uid='fresh'+(signups.length+1)
   signups.push(uid)
   return Response.json({localId:uid,idToken:'access-'+uid,refreshToken:'refresh-'+uid,expiresIn:'3600'})
  }
  assert.equal(host,'securetoken.googleapis.com')
  assert.equal(pathname,'/v1/token')
  const form=new URLSearchParams(opts.body)
  assert.equal(form.get('grant_type'),'refresh_token')
  const token=form.get('refresh_token')
  refreshes.push(token)
  if(token===saved.refresh&&problem){
   if(problem==='network')throw new TypeError('Failed to fetch')
   if(problem==='mismatch')return Response.json({user_id:'other',id_token:'access-other',refresh_token:'refresh-other'})
   const status=typeof problem==='number'?problem:400
   return Response.json({error:{code:status,message:problem===429?'TOO_MANY_ATTEMPTS_TRY_LATER':problem===500?'INTERNAL_ERROR':problem}},{status})
  }
  const uid=token===saved.refresh?saved.uid:token?.replace(/^refresh-/,'')
  assert.ok(uid===saved.uid||signups.includes(uid),'Unrecognized refresh identity')
  return Response.json({user_id:uid,id_token:'access-'+uid,refresh_token:'refresh-'+uid,expires_in:'3600'})
 }
 const context=vm.createContext({location:{protocol:'https:'},crypto,fetch,localStorage,URLSearchParams,AbortController,setTimeout,clearTimeout})
 const create=vm.runInContext(scores+';createZScores',context)
 // A fresh scores client is constructed each time the player returns to matchmaking.
 return {play:()=>create().session({play:true}),context,create,signups,refreshes,rank:()=>records.get(key)}
}

test('public matchmaking requests a play session and uses its token to look up the room',async()=>{
 const {context,create}=world({quota:true})
 const ctrl=new AbortController(),options=[]
 const request=context.fetch
 let authorization
 context.document=new EventTarget()
 context.RTCPeerConnection=class {}
 context.createZScores=()=>{
  const client=create()
  return {...client,session:arg=>{options.push(arg?.play);return client.session(arg)}}
 }
 context.fetch=async(url,opts)=>{
  if(!url.endsWith('/zMatch/queue'))return request(url,opts)
  authorization=opts.headers.Authorization
  ctrl.abort() // End the isolated test before creating a room.
  return Response.json({}, {status:404})
 }
 const net=vm.runInContext(network+';ZCoopNet',context)
 await assert.rejects(net.open({mode:'public',signal:ctrl.signal}),/cancelled/)
 assert.deepEqual(options,[true])
 assert.equal(authorization,'Bearer access-fresh1')
})

for(const quota of [false,true])test('first play obtains a usable anonymous identity'+(quota?' with unavailable storage':''),async()=>{
 const w=world({quota})
 const {uid,token}=await w.play()
 assert.equal(uid,'fresh1')
 assert.equal(token,'access-fresh1')
 assert.equal((await w.play()).uid,uid,'A second room on this page should reuse the same guest')
 assert.equal(w.signups.length,1)
})

test('play refreshes the existing identity and rotates its refresh token',async()=>{
 const w=world({record:original})
 const session=await w.play()
 assert.equal(session.uid,saved.uid)
 assert.equal(session.token,'access-owner')
 assert.ok(w.refreshes.includes(saved.refresh))
 assert.equal(w.signups.length,0)
 assert.deepEqual(JSON.parse(w.rank()),{...saved,refresh:'refresh-owner'})
})

for(const problem of ['INVALID_REFRESH_TOKEN','TOKEN_EXPIRED','USER_NOT_FOUND','incomplete','malformed']){
 test('play reuses a separate anonymous session after '+problem+' without replacing ranking data',async()=>{
  const record=problem==='incomplete'?JSON.stringify({id:saved.id,uid:saved.uid}):problem==='malformed'?'{':original
  const w=world({record,problem})
  for(let i=0;i<2;i++){
   const session=await w.play()
   assert.equal(session.uid,'fresh1')
   assert.equal(session.token,'access-fresh1')
   assert.equal(w.rank(),record)
  }
  assert.equal(w.signups.length,1)
 })
}

test('private browser storage and unavailable Web Locks keep a single in-memory identity',async()=>{
 const w=world({quota:true})
 w.context.navigator={locks:{request(){throw new DOMException('Blocked','SecurityError')}}}
 const [a,b]=await Promise.all([w.play(),w.play()])
 assert.equal(a.uid,b.uid)
 assert.deepEqual(w.signups,['fresh1'])
})
for(const [problem,reason] of [[429,'authLimit'],['network','authNetwork'],[500,'authNetwork'],['USER_DISABLED','authFailed']]){
 test('an invitation reports the right sign-in error for '+problem,async()=>{
  const {context}=world({record:original,problem})
  context.document=new EventTarget()
  context.RTCPeerConnection=class {}
  const net=vm.runInContext(network+';ZCoopNet',context)
  await assert.rejects(net.open({mode:'private',signal:new AbortController().signal}),e=>e.message===reason)
 })
}
for(const problem of ['USER_DISABLED',429,500,'network','mismatch']){
 test('play cannot replace an identity on '+problem,async()=>{
  const w=world({record:original,problem})
  await assert.rejects(w.play())
  assert.ok(w.refreshes.includes(saved.refresh))
  assert.equal(w.signups.length,0)
  assert.equal(w.rank(),original)
 })
}
