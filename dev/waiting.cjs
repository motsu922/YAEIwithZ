'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const source=readFileSync(require.resolve('../coop-net.js'),'utf8')+'\n;ZCoopNet'
const root='projects/yaei-wild-camp-922/databases/(default)/documents'
// The server clock is deliberately unrelated to the machine running the test.
const readTime='2021-10-18T03:20:00.000Z'
const id=n=>n.toString(16).padStart(32,'0')
function row(key,players,age=1000){
 const fields={at:{timestampValue:new Date(Date.parse(readTime)-age).toISOString()}}
 if(players!==undefined)fields.players={integerValue:String(players)}
 return {readTime,document:{name:root+'/zDropins/'+key,fields}}
}
const fullPage=()=>Array.from({length:8},(_,i)=>row(id(10-i),2))
function client(...pages){
 const calls=[]
 async function fetch(url,options){
  calls.push({url,options,query:JSON.parse(options.body).structuredQuery})
  const page=pages.shift()
  if(typeof page==='function')return page(options)
  if(!page)throw Error('Unexpected request')
  return {ok:true,json:async()=>page}
 }
 const net=vm.runInNewContext(source,{
  fetch,AbortController,setTimeout,clearTimeout,location:{protocol:'https:'},RTCPeerConnection:class {}
 })
 return {net,calls}
}

test('waiting counts people in the public lobby and drop-ins, including legacy solo beacons',async()=>{
 const {net}=client([row('queue',3),row(id(1),2),row(id(2),1),row(id(3))])
 assert.equal(await net.waiting(),7)
 assert.equal(await client([row('queue')]).net.waiting(),0)
})

test('waiting uses server read time and includes only ages from zero through 40 seconds',async()=>{
 const {net}=client([row(id(1),3,-1),row(id(2),2,0),row(id(3),1,40000),row(id(4),3,40001)])
 assert.equal(await net.waiting(),3)
})

test('bad identifiers, invalid counts and duplicate rooms cannot inflate the total',async()=>{
 const invalidType=row(id(4))
 invalidType.document.fields.players={stringValue:'3'}
 const {net}=client([row('g'.repeat(32),1),row(id(1),0),row(id(2),4),
  row(id(3),'1.5'),invalidType,row(id(5),2),row(id(5),2)])
 assert.equal(await net.waiting(),2)
})

test('anonymous read pages past equal timestamps with an exclusive document cursor',async()=>{
 const first=fullPage(),last=first.at(-1).document
 const {net,calls}=client(first,[row(id(3),2,2000),row(id(2),3,2000),row(id(1),1,2000)])
 assert.equal(await net.waiting(),20) // id(3) already counted on page one
 assert.equal(calls.length,2)
 for(const {url,options,query} of calls){
  assert.equal(url,'https://firestore.googleapis.com/v1/'+root+':runQuery')
  assert.equal(options.method,'POST')
  assert.equal(options.credentials,'omit')
  assert.equal(options.cache,'no-store')
  assert.ok(!Object.keys(options.headers).some(key=>key.toLowerCase()==='authorization'))
  assert.deepEqual(query.from,[{collectionId:'zDropins'}])
  assert.equal(query.limit,8)
  assert.deepEqual(query.orderBy,['at','__name__'].map(fieldPath=>({field:{fieldPath},direction:'DESCENDING'})))
 }
 assert.equal(calls[0].query.startAt,undefined)
 assert.equal(JSON.parse(calls[1].options.body).readTime,readTime)
 assert.deepEqual(calls[1].query.startAt,{before:false,values:[last.fields.at,{referenceValue:last.name}]})
})

test('a full page ending in an expired beacon needs no further reads',async()=>{
 const rows=fullPage()
 rows[7]=row(id(3),2,41000)
 const {net,calls}=client(rows)
 assert.equal(await net.waiting(),14)
 assert.equal(calls.length,1)
})

test('an empty result is zero, a failed or incomplete read is unknown',async()=>{
 for(const rows of [[],[{readTime}]])assert.equal(await client(rows).net.waiting(),0)
 assert.equal(await client({}).net.waiting(),null)
 assert.equal(await client([row('queue',2),{error:{status:'UNAVAILABLE'}}]).net.waiting(),null)
 assert.equal(await client(()=>{throw Error('Offline')}).net.waiting(),null)
 assert.equal(await client(fullPage(),()=>({ok:false,status:503})).net.waiting(),null)
})

test('cancel before fetching or during a later page never publishes a partial count',async()=>{
 const stop=new AbortController()
 const {net,calls}=client(fullPage(),()=>({ok:true,json:async()=>{
  stop.abort()
  return [row(id(1),3)]
 }}))
 assert.equal(await net.waiting({signal:stop.signal}),null)
 assert.equal(calls.length,2)
 assert.ok(calls[1].options.signal.aborted)
 assert.equal(await net.waiting({signal:stop.signal}),null)
 assert.equal(calls.length,2)
})

test('discover never suggests the public queue as a drop-in invitation',async()=>{
 const {net}=client([row('queue',2)],[row('queue',2),row(id(7),1)])
 assert.equal(await net.discover(),null)
 assert.equal(await net.discover(),id(7))
})
