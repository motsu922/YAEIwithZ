import test from 'node:test'
import assert from 'node:assert/strict'
import {readUsage,hasMoQ} from './usage.mjs'

const env={CF_ACCOUNT_ID:'0123456789abcdef'.repeat(2),CF_ANALYTICS_TOKEN:'dummy-test-only'}
const unavailable={message:'Realtime usage unavailable'}
const aliases=['turn0','sfu0','turn7','sfu7','turn14','sfu14','turn21','sfu21','turn28','sfu28']
const blank=()=>Object.fromEntries(aliases.map(k=>[k,[]]))
const row=egressBytes=>[{sum:{egressBytes}}]
const payload=(...accounts)=>({data:{viewer:{accounts}}})

test('only a complete, authenticated empty relay list establishes absence of MoQ',async t=>{
 const empty={success:true,errors:[],result:[],result_info:{count:0,total:0}}
 let answer=empty
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://api.cloudflare.com/client/v4/accounts/'+env.CF_ACCOUNT_ID+'/moq/relays')
  assert.equal(init.headers.Authorization,'Bearer '+env.CF_ANALYTICS_TOKEN)
  assert.equal(init.method,'GET')
  assert.equal(init.redirect,'manual')
  assert.equal(init.cache,'no-store')
  return Response.json(answer)
 })
 assert.equal(await hasMoQ(env),false)
 for(const result_info of [{count:0},{count:0,total:null},{count:0,total:'0'}]){
  answer={...empty,result_info}
  assert.equal(await hasMoQ(env),false)
 }
 answer={...empty,result:[{uid:'test'}],result_info:{count:1}}
 assert.equal(await hasMoQ(env),true)
 answer={...empty,result_info:{count:0,total:2}}
 assert.equal(await hasMoQ(env),true)
 for(answer of [null,{...empty,success:false},{...empty,errors:[{}]},{...empty,result:null},
  {...empty,result_info:null},{...empty,result_info:{total:0}},{...empty,result_info:{count:0,total:-1}},
  {...empty,result_info:{count:0,cursor:'next'}},{...empty,result_info:{count:0,cursors:{after:'next'}}},
  {...empty,result_info:{count:0,has_more:true}},{...empty,result:[{}]},{...empty,result_info:{count:0,total:'unknown'}}]){
  await assert.rejects(hasMoQ(env))
 }
})

test('fixed authenticated endpoint, no key restrictions, sums TURN and SFU over all 32 UTC dates',async t=>{
 let query
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'https://api.cloudflare.com/client/v4/graphql')
  assert.equal(options.method,'POST')
  assert.equal(options.redirect,'manual')
  assert.equal(options.cache,'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(options.headers.Authorization,'Bearer '+env.CF_ANALYTICS_TOKEN)
  const body=JSON.parse(options.body)
  assert.deepEqual(body.variables,{accountTag:env.CF_ACCOUNT_ID})
  query=body.query
  return Response.json(payload(Object.fromEntries(aliases.map((k,i)=>[k,row(100000000000+i)]))))
 })
 const now=Date.parse('2024-03-01T00:00:01+09:00')
 assert.equal(await readUsage(env,now),1000000000045)
 assert.doesNotMatch(query,/keyId|username|appId|dimensions|dummy-test-only/)
 const windows=[['2024-01-29','2024-02-05T00:00:00Z'],['2024-02-05','2024-02-12T00:00:00Z'],
  ['2024-02-12','2024-02-19T00:00:00Z'],['2024-02-19','2024-02-26T00:00:00Z'],['2024-02-26','2024-02-29T15:00:02Z']]
 for(const [prefix,node] of [['turn','callsTurnUsageAdaptiveGroups'],['sfu','callsUsageAdaptiveGroups']]){
  const lines=query.split('\n').filter(x=>x.includes(node))
  assert.equal(lines.length,5)
  windows.forEach(([start,end],i)=>assert.equal(lines[i].trim(),
   `${prefix}${7*i}: ${node}(limit: 1, filter: {datetime_geq: "${start}T00:00:00Z", datetime_lt: "${end}"}) { sum { egressBytes } }`))
 }
})

test('a second poll includes current-day traffic without gaps or double counting',async t=>{
 const timestamp=Date.parse('2027-01-01T15:48:29.825Z')
 const sampleTime=timestamp+28000
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const {query}=JSON.parse(options.body)
  const account=blank()
  const parts=[...query.matchAll(/(turn\d+): .*?datetime_geq: "([^"]+)", datetime_lt: "([^"]+)"/g)]
  assert.equal(parts.length,5)
  let previousEnd
  for(const [,name,from,to] of parts){
   const start=Date.parse(from),end=Date.parse(to)
   if(previousEnd!==undefined)assert.equal(start,previousEnd)
   assert.ok(end>start&&end-start<=7*86400000)
   if(start<=sampleTime&&sampleTime<end)account[name]=row(696)
   previousEnd=end
  }
  return Response.json(payload(account))
 })
 assert.equal(await readUsage(env,timestamp),0)
 assert.equal(await readUsage(env,timestamp+45000),696)
})

test('new year does not erase usage. Explicit empty windows and zero totals are valid',async t=>{
 const account=blank()
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const {query}=JSON.parse(options.body)
  assert.match(query,/datetime_geq: "2026-12-01T00:00:00Z"/)
  assert.match(query,/datetime_lt: "2027-01-02T00:00:00Z"/)
  return Response.json({...payload(account),errors:null})
 })
 const read=()=>readUsage(env,Date.UTC(2027,0,1,23,59,59))
 assert.equal(await read(),0)
 account.sfu28=row(0)
 account.turn7=row(132)
 assert.equal(await read(),132)
})

test('malformed credentials and timestamps fail before any network request',async t=>{
 const mock=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected request')})
 for(const e of [null,{}, {...env,CF_ACCOUNT_ID:'invalid'},{...env,CF_ANALYTICS_TOKEN:''},{...env,CF_ANALYTICS_TOKEN:'bad\rvalue'}]){
  await assert.rejects(readUsage(e),unavailable)
 }
 for(const time of [NaN,Infinity,null,-1])await assert.rejects(readUsage(env,time),unavailable)
 assert.equal(mock.mock.callCount(),0)
})

test('no partial results, absent accounts, nulls, wrong units, unsafe or negative totals',async t=>{
 let report
 t.mock.method(globalThis,'fetch',async()=>Response.json(report))
 for(report of [null,{},payload(),payload(null),payload(blank(),blank()),payload({}),
  {...payload(blank()),errors:[{message:'denied'}]}, {...payload(blank()),errors:'invalid'},
  {...payload(blank()),success:false}, {...payload(blank()),error:'denied'},
  payload({...blank(),turn7:row(Number.MAX_SAFE_INTEGER),sfu21:row(1)})]){
  await assert.rejects(readUsage(env),unavailable)
 }
 for(const key of aliases){
  for(const rows of [undefined,null,{},[null],[{}],[{sum:null}],[{sum:{}}],[...row(1),...row(2)],
   row('42'),row(null),row(-1),row(2.5),row(2**53)]){
   report=payload({...blank(),[key]:rows})
   await assert.rejects(readUsage(env),unavailable)
  }
 }
})

test('HTTP errors, redirects, timeouts and invalid JSON never escape as zero or sensitive messages',async t=>{
 let reply
 t.mock.method(globalThis,'fetch',async()=>reply())
 for(reply of [
  ...[206,302,401,403,429,500].map(status=>()=>Response.json(payload(blank()),{status})),
  ()=>({status:200,redirected:true,json:async()=>payload(blank())}),
  ()=>new Response('invalid'),()=>{throw Error(env.CF_ANALYTICS_TOKEN)}
 ])await assert.rejects(readUsage(env),unavailable)
})
