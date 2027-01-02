// Test only the local Firestore emulator with the hosting repository's rules.
'use strict'
const assert=require('node:assert/strict')
const root='projects/demo-yaei-z/databases/(default)/documents'
const test='http://127.0.0.1:'+(process.argv.includes('--alt-port')?'18535':'18533')+'/v1/'+root
const random=()=>crypto.randomUUID().replaceAll('-','')
const host=random(),guest=random()
function headers(uid){
 const out={'Content-Type':'application/json'}
 if(uid){
  const jwt=part=>Buffer.from(JSON.stringify(part)).toString('base64url')
  out.Authorization='Bearer '+jwt({alg:'none',typ:'JWT'})+'.'+jwt({sub:uid,user_id:uid,aud:'demo-yaei-z',
   iat:1,exp:3000000000,iss:'https://securetoken.google.com/demo-yaei-z',firebase:{sign_in_provider:'anonymous'}})+'.'
 }
 return out
}
const read=(path,uid)=>fetch(test+path,{headers:headers(uid)})
const int=value=>({integerValue:String(value)})
const str=stringValue=>({stringValue})
const score=id=>'/zTeamScores/'+id
const owner=id=>'/zTeamOwners/'+id
const put=(path,fields)=>({update:{name:root+path,fields},currentDocument:{exists:false}})
const del=path=>({delete:root+path})
const own=(id,uid=host)=>put(owner(id),{uid:str(uid)})
const result=(id,fields={})=>({
 ...put(score(id),{score:int(5100),seconds:int(180),kills:int(8),cleared:int(1),size:int(4),...fields}),
 updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]
})
const survival=(seconds,cleared=0,kills=8,size=2)=>({
 seconds:int(seconds),cleared:int(cleared),kills:int(kills),size:int(size),score:int(seconds*10+kills*100+cleared*2500)
})
const rename=(id,name)=>({update:{name:root+score(id),fields:name?{nickname:str(name)}:{}},
 updateMask:{fieldPaths:['nickname']},currentDocument:{exists:true}})
async function commit(uid,...writes){
 const r=await fetch(test+':commit',{method:'POST',headers:headers(uid),body:JSON.stringify({writes})})
 if(r.status===200)return true
 if(r.status!==403)throw Error(r.status+' '+await r.text())
 return false
}
async function cpuRules(){
 const id=random()
 const cpu=write=>JSON.parse(JSON.stringify(write).replaceAll('/zTeam','/zCpu'))
 const fields={...survival(600,1,25,4),cpu:int(3)}
 const publish=changes=>cpu(result(id,{...fields,...changes})),pair=cpu(own(id))
 assert(!await commit(host,pair))
 assert(!await commit(host,publish()))
 assert(!await commit(null,pair,publish()))
 assert(!await commit(host,own(id),publish()))
 assert(!await commit(host,pair,result(id)))
 for(const change of [
  {cpu:undefined},{cpu:int(0)},{cpu:int(4)},{cpu:{doubleValue:2.1}},
  {size:int(3)},{score:int(999)},{nickname:str('<test>')},{room:str(id)},
  survival(180,1,2,4),survival(599,1,2,4),survival(601,0,2,4)
 ])assert(!await commit(host,pair,publish(change)),JSON.stringify(change))
 assert(await commit(host,pair,publish()))
 const path='/zCpuScores/'+id,privatePath='/zCpuOwners/'+id
 assert.equal((await read(score(id))).status,404)
 assert.equal((await read(privatePath,host)).status,200)
 assert.equal((await read(privatePath,guest)).status,403)
 assert.equal((await read('/zCpuOwners?pageSize=1',host)).status,403)
 assert.equal((await read('/zCpuScores?pageSize=26')).status,403)
 assert.equal((await read('/zCpuScores?pageSize=25')).status,200)
 const posted=await (await read(path)).json()
 assert.equal(posted.fields.cpu.integerValue,'3')
 assert(!JSON.stringify(posted).includes(host))
 assert(!await commit(guest,cpu(rename(id,'Other'))))
 assert(await commit(host,cpu(rename(id,'救助隊'))))
 const edit=cpu(rename(id,'Team'))
 edit.updateMask.fieldPaths.push('cpu');edit.update.fields.cpu=int(1)
 assert(!await commit(host,edit))
 assert(!await commit(guest,del(path),del(privatePath)))
 assert(!await commit(host,del(path)))
 assert(await commit(host,del(path),del(privatePath)))
 for(const n of [1,2]){
  assert(await commit(host,pair,publish({...survival(57,0,21,4),cpu:int(n)})))
  assert(await commit(host,del(path),del(privatePath)))
 }
 console.log('OK: independent CPU board, 1-3 bots, composition locked, 600s rescue, ownership and deletion')
}
async function waveRules(){
 const id=random(),path='/zWaveScores/'+id,privatePath='/zWaveOwners/'+id
 const pair=put(privatePath,{uid:str(host)})
 const round=(waves,kills)=>({waves:int(waves),kills:int(kills),score:int(waves*500+kills*100)})
 const publish=(fields={})=>({...put(path,{...round(12,67),...fields}),
  updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]})
 const name=nick=>{
  const change=rename(id,nick)
  change.update.name=root+path
  return change
 }
 assert(!await commit(null,pair,publish()))
 assert(!await commit(host,put(privatePath,{uid:str(guest)}),publish()))
 assert(!await commit(host,pair))
 assert(!await commit(host,publish()))
 assert(!await commit(host,own(id),publish()))
 assert(!await commit(host,pair,result(id)))
 const noStamp=publish()
 delete noStamp.updateTransforms
 assert(!await commit(host,pair,noStamp))
 for(const change of [
  {score:int(12701)},{waves:undefined},{kills:undefined},{score:undefined},round(-1,7),round(2,-1),
  {waves:{doubleValue:1.5},score:int(7450)},{kills:{doubleValue:6.5},score:int(6650)},
  {score:{doubleValue:12700.5}},round(0,481),round(2,1441),round(20000000000000,0),
  {uid:str(host)},{nickname:str('<bad>')},{room:str(random())},{size:int(4)},{cpu:int(3)},
  {seconds:int(10)},{cleared:int(1)}
 ])assert(!await commit(host,pair,publish(change)),JSON.stringify(change))
 for(const [waves,kills] of [[0,0],[0,480],[2,1440],[100000,123456]]){
  assert(await commit(host,pair,publish(round(waves,kills))))
  assert(await commit(host,del(path),del(privatePath)))
 }
 assert(await commit(host,pair,publish()))
 assert.equal((await read(privatePath,host)).status,200)
 for(const uid of [null,guest])assert.equal((await read(privatePath,uid)).status,403)
 assert.equal((await read('/zWaveOwners?pageSize=1',host)).status,403)
 assert.equal((await read('/zWaveScores?pageSize=26')).status,403)
 assert.equal((await read('/zWaveScores?pageSize=25')).status,200)
 const posted=await (await read(path)).json()
 assert.deepEqual(Object.keys(posted.fields).sort(),['at','kills','score','waves'])
 assert.equal(posted.fields.waves.integerValue,'12')
 assert.equal(posted.fields.score.integerValue,'12700')
 assert(!JSON.stringify(posted).includes(host))
 assert(!await commit(guest,name('Other')))
 assert(!await commit(host,name('<bad>')))
 assert(await commit(host,name('焚き火')))
 assert.equal((await (await read(path)).json()).fields.nickname.stringValue,'焚き火')
 const changed=name('A')
 changed.updateMask.fieldPaths.push('score','waves')
 Object.assign(changed.update.fields,{score:int(13200),waves:int(13)})
 assert(!await commit(host,changed))
 assert(await commit(host,name('')))
 assert(!await commit(guest,del(path),del(privatePath)))
 assert(!await commit(host,del(path)))
 assert(!await commit(host,del(privatePath)))
 // The same id on a different board must never grant name or removal rights.
 assert(await commit(guest,own(id,guest),result(id)))
 assert(!await commit(guest,name('Other')))
 assert(!await commit(host,rename(id,'Other')))
 assert(await commit(host,del(path),del(privatePath)))
 assert.equal((await read(path)).status,404)
 assert.equal((await read(score(id))).status,200)
 assert(await commit(guest,del(score(id)),del(owner(id))))
 console.log('OK: WAVE scores, completed + partial wave bounds, anonymous ownership, name editing and independent removal')
}
const roster=(...people)=>({players:{arrayValue:{values:people.map(str)}}})
async function coOpWaveRules(){
 const id=random()
 for(const kind of ['Team','Cpu']){
  const mixed=kind==='Cpu',other=mixed?'Team':'Cpu'
  const pub='/z'+kind+'WaveScores',owners='/z'+kind+'WaveOwners'
  const path=pub+'/'+id,privatePath=owners+'/'+id
  const pair=put(privatePath,{uid:str(host)})
  const publish=(changes={})=>({
   ...put(path,{score:int(12700),waves:int(12),kills:int(67),size:int(4),...(mixed?{cpu:int(2)}:{}),...changes}),
   updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]
  })
  assert(!await commit(null,pair,publish()))
  assert(!await commit(host,pair))
  assert(!await commit(host,publish()))
  assert(!await commit(host,put(privatePath,{uid:str(guest)}),publish()))
  for(const branch of [other+'Wave','Wave',kind]){
   assert(!await commit(host,put('/z'+branch+'Owners/'+id,{uid:str(host)}),publish()))
  }
  for(const change of [
   {players:str('Owner')},roster(),roster('Good','<bad>'),roster('a'.repeat(17)),
   roster('Good','9','More','越','限'),roster(''),roster('A','B','C',mixed?'D':'!'),
   {players:{arrayValue:{values:[int(1)]}}},
   {waves:undefined},{size:undefined},{size:int(1)},{size:int(5)},{size:{doubleValue:3.5}},
   {score:int(12701)},{seconds:int(60)},{cleared:int(1)},{uid:str(host)},{nickname:str('bad!')},
   {waves:int(0),kills:int(481),score:int(48100)},
   ...(mixed?[{size:int(3)},{cpu:undefined},{cpu:int(0)},{cpu:int(4)},{cpu:{doubleValue:1.5}}]:[{cpu:int(1)}])
  ])assert(!await commit(host,pair,publish(change)),JSON.stringify(change))
  const people=mixed?['森の猫','Sky']:['森の猫','Sky','가을','ดาว']
  assert(await commit(host,pair,publish(roster(...people))))
  const change=rename(id,'Name')
  change.update.name=root+path
  change.updateMask.fieldPaths.push('players')
  Object.assign(change.update.fields,roster('New'))
  assert(!await commit(host,change))
  assert.deepEqual((await (await read(path)).json()).fields.players,roster(...people).players)
  assert(await commit(host,del(path),del(privatePath)))
  for(const i of [1,2,3]){
   assert(await commit(host,pair,publish(mixed?{cpu:int(i)}:{size:int(i+1)})))
   const {fields}=await (await read(path)).json()
   assert.equal(fields.waves.integerValue,'12')
   assert.equal(fields.score.integerValue,'12700')
   assert.equal(fields.size.integerValue,mixed?'4':String(i+1))
   if(mixed)assert.equal(fields.cpu.integerValue,String(i))
   else assert(!fields.cpu)
   assert(!fields.seconds&&!fields.cleared&&!fields.uid)
   const edit=rename(id,'チーム7')
   edit.update.name=root+path
   assert(!await commit(guest,edit))
   assert(await commit(host,edit))
   edit.updateMask.fieldPaths.push('size')
   edit.update.fields.size=int(mixed?2:i===1?3:2)
   assert(!await commit(host,edit))
   assert(!await commit(guest,del(path),del(privatePath)))
   assert(!await commit(host,del(path)))
   assert(!await commit(host,del(privatePath)))
   assert(await commit(host,del(path),del(privatePath)))
  }
  assert.equal((await read(owners+'?pageSize=1',host)).status,403)
  assert.equal((await read(pub+'?pageSize=26')).status,403)
  assert.equal((await read(pub+'?pageSize=25')).status,200)
 }
 console.log('OK: separate co-op WAVE leaderboards, 2-4 humans, 1-3 CPU allies, immutable stats and paired private owners')
}
async function rules(){
 await coOpWaveRules()
 await waveRules()
 await cpuRules()
 const id=random()
 assert(!await commit(null,own(id),result(id)))
 assert(!await commit(host,own(id,guest),result(id)))
 assert(!await commit(host,own(id)))
 assert(!await commit(host,result(id)))
 assert(!await commit(host,own('bad-id'),result('bad-id')))
 const noStamp=result(id)
 delete noStamp.updateTransforms
 noStamp.update.fields.at={timestampValue:'2020-01-01T00:00:00Z'}
 assert(!await commit(host,own(id),noStamp))
 for(const invalid of [
  {cpu:int(2)},{uid:str(host)},{room:str(random())},{xHandle:str('No')},{nickname:str('<bad>')},
  {size:int(1)},{size:int(5)},{size:{doubleValue:2.1}},{score:int(5101)},
  {seconds:int(179),score:int(5090)},{seconds:int(181),score:int(5110)},
  {cleared:int(2),score:int(7600)},{kills:int(-1),score:int(4200)},
  survival(-1),survival(601),survival(599,1),survival(601,1),survival(600,0,600*4*2+1),
  {...survival(600),score:int(9300)},{...survival(600,1),score:int(6800)},
  {...survival(599),seconds:{doubleValue:599.5},score:int(5995+800)},
  {seconds:int(0),cleared:int(0),size:int(2),kills:int(9),score:int(900)}
 ])assert(!await commit(host,own(id),result(id,invalid)),JSON.stringify(invalid))
 for(const [seconds,cleared] of [[180,0],[181,0],[599,0],[600,0],[600,1]]){
  const run=random()
  assert(await commit(host,own(run),result(run,survival(seconds,cleared))),'survival seconds '+seconds+' cleared '+cleared)
  const {fields}=await (await read(score(run))).json()
  assert.equal(Number(fields.seconds.integerValue),seconds)
  assert.equal(Number(fields.cleared.integerValue),cleared)
  assert(!await commit(guest,rename(run,'Other')))
  assert(await commit(host,del(score(run)),del(owner(run))))
 }
 assert(await commit(host,own(id),result(id)))
 const other=random()
 assert(await commit(guest,own(other,guest),result(other,{seconds:int(0),cleared:int(0),size:int(2),kills:int(1),score:int(100)})))
 assert.equal((await read(owner(id),host)).status,200)
 for(const uid of [null,guest])assert.equal((await read(owner(id),uid)).status,403)
 assert.equal((await read('/zTeamOwners?pageSize=1',host)).status,403)
 assert.equal((await read('/zTeamScores?pageSize=26')).status,403)
 assert.equal((await read('/zTeamScores?pageSize=25')).status,200)
 const published=async()=>await (await read(score(id))).json()
 const initial=await published()
 assert.deepEqual(Object.keys(initial.fields).sort(),['at','cleared','kills','score','seconds','size'])
 assert(!JSON.stringify(initial).includes(host))
 assert(!await commit(guest,rename(id,'Other')))
 assert(!await commit(null,rename(id,'Other')))
 for(const name of ['𠮷野・ハンター','El Niño','산악대','夜'.repeat(16)]){
  assert(await commit(host,rename(id,name)))
  assert.equal((await published()).fields.nickname.stringValue,name)
 }
 for(const name of ['<bad>','_','山'.repeat(17),'@z'])assert(!await commit(host,rename(id,name)))
 const tamper=rename(id,'Test')
 tamper.updateMask.fieldPaths.push('size');tamper.update.fields.size=int(2)
 assert(!await commit(host,tamper))
 assert(await commit(host,rename(id,'')))
 assert.deepEqual((await published()).fields,initial.fields)
 assert(!await commit(host,del(score(id))))
 assert(!await commit(host,del(owner(id))))
 assert(!await commit(guest,del(score(id)),del(owner(id))))
 assert(await commit(host,del(score(id)),del(owner(id))))
 assert.equal((await read(score(id))).status,404)
 assert.equal((await read(score(other))).status,200)
 assert(await commit(guest,del(owner(other)),del(score(other))))
 console.log('OK: separate team board, anonymous paired creation, 600s rescue and legacy victories, public privacy, nickname edits and owner-only removal')
}
rules().catch(e=>{console.error(e);process.exitCode=1})
