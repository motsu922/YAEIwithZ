// node --test dev/position.cjs — all public scores and accounts stay in memory.
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const source=fs.readFileSync(__dirname+'/../scores.js','utf8')
const base='projects/yaei-wild-camp-922/databases/(default)/documents/zScores/'
const stamp='2027-01-01T01:02:03.123456Z'
const entry=(n,value=100)=>({name:base+String(n).padStart(32,'0'),fields:{score:{integerValue:String(value)}}})
function client(docs=[],self,modify){
 let session=self&&{id:self.name.split('/').pop()},signups=0
 const requests=[]
 const localStorage={getItem(){return session&&JSON.stringify(session)},setItem(k,v){session=JSON.parse(v)}}
 const fetch=async(url,opts)=>{
  if(url.includes('identitytoolkit.googleapis.com')){
   signups++
   return Response.json({localId:'test-uid',idToken:'test',refreshToken:'test'})
  }
  if(url.endsWith(':commit')){
   docs.push(JSON.parse(opts.body).writes.at(-1).update)
   return Response.json({})
  }
  if(url.includes('/zScores/'))return Response.json({}, {status:404})
  assert.ok(url.endsWith('/documents:runQuery'))
  assert.equal(opts.headers.Authorization,undefined)
  const {structuredQuery:q,readTime}=JSON.parse(opts.body)
  assert.equal(readTime,requests.length?stamp:undefined)
  assert.deepEqual(q.from,[{collectionId:'zScores'}])
  assert.deepEqual(q.select.fields,[{fieldPath:'score'}])
  assert.deepEqual(q.orderBy,[{field:{fieldPath:'__name__'},direction:'ASCENDING'}])
  assert(q.limit>0&&q.limit<=25)
  const offset=requests.length*25
  if(offset)assert.deepEqual(q.startAt,{values:[{referenceValue:docs[offset-1].name}],before:false})
  else assert.equal(q.startAt,undefined)
  requests.push(q.limit)
  const rows=docs.slice(offset,offset+q.limit).map(document=>({document,readTime:stamp}))
  if(!rows.length)rows.push({readTime:stamp})
  return modify?.(requests.length,rows)||Response.json(rows)
 }
 const api=vm.runInNewContext(source+';createZScores()',{location:{protocol:'http:'},fetch,localStorage,
  crypto,URLSearchParams,AbortController,setTimeout,clearTimeout})
 return {api,requests,signups:()=>signups}
}
test('an unpublished comparison includes one player and never creates an identity',async()=>{
 const x=client()
 assert.deepEqual({...await x.api.position(0)},{rank:1,total:1,registered:false})
 assert.equal(x.signups(),0)
})
test('the first automatic save is counted once without a separate identity',async()=>{
 const x=client([entry(1,500),entry(2,320)])
 await x.api.publish({score:320,seconds:12,kills:2,cleared:0})
 assert.deepEqual({...await x.api.position(320)},{rank:2,total:3,registered:true})
 assert.equal(x.signups(),1)
})
test('ties, the page boundary and an older personal best on a later page',async()=>{
 for(const size of [24,25,26,51,500,501]){
  const docs=Array.from({length:size},(_,i)=>entry(i,i%2?100:400))
  const mine=docs.at(-1)
  mine.fields.score.integerValue='2000'
  const x=client(docs,mine)
  const result=await x.api.position(100)
  assert.deepEqual({...result},{rank:1+Math.ceil((size-1)/2),total:size,registered:true})
  assert.equal(x.requests.length,1+Math.floor(size/25))
  assert.equal(x.signups(),0)
 }
})
test('a missing or removed player gets a comparison, not a published place',async()=>{
 const x=client([entry(1,800),entry(2,100),entry(3,100)],entry(4,1000))
 assert.deepEqual({...await x.api.position(100)},{rank:2,total:4,registered:false})
})
test('stop reading when the player leaves, never return partial results',async()=>{
 const docs=Array.from({length:501},(_,i)=>entry(i))
 const x=client(docs)
 await assert.rejects(x.api.position(100,()=>x.requests.length===0),/closed/)
 assert.deepEqual(x.requests,[25])
 await assert.rejects(client(docs,null,i=>i===2&&Response.json({}, {status:503})).api.position(100),/503/)
 await assert.rejects(client(docs,null,(i,rows)=>Response.json(rows.map(({document})=>({document})))).api.position(100),/snapshot/)
 await assert.rejects(client(docs,null,()=>Response.json([{error:{}}])).api.position(100),/Invalid ranking/)
 await assert.rejects(client().api.position(NaN),/Invalid score/)
})
