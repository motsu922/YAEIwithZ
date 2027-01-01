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
async function rules(){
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
  {uid:str(host)},{room:str(random())},{xHandle:str('No')},{nickname:str('<bad>')},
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
