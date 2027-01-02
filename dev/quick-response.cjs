// node --test dev/quick-response.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const rules=require('../simulation.js')
const teammates=require('../teammates.js')
const {dist}=rules,dt=1/60

// The opening preparation isolates orders from random threats and pickups.
// Movement, inventory transfers, builds and recovery still run in the real game.
function setup(count=3){
 const events=[],g=rules.start([],502,e=>events.push(e))
 g.joinSquad([0,1,2,3].slice(0,count+1))
 g.prepare()
 g.items=[]
 const [human,...bots]=g.squad
 Object.assign(human,{x:12,z:7})
 for(const m of bots)Object.assign(m,{cpu:true,x:2*m.slot,z:7,order:'guard',commander:0,duty:'none'})
 // The callers and couriers start with precise handoff quantities.
 const drive=teammates.create(502,{...rules,supplyWave:()=>0})
 function step(n=1){
  for(let i=0;i<n;i++){
   const controls={0:{}},view=g.p
   drive(g,dt,controls)
   assert.equal(g.p,view)
   g.tick(dt,controls[0],controls)
  }
 }
 function call(kind,actor=human){
  const view=g.p,answer=drive.signal(g,actor,kind)
  assert.equal(g.p,view,'Calls must not change the local player or camera')
  return answer
 }
 return {g,human,bots,step,call,drive,events}
}

test('social and unknown calls, invalid actors and completed matches issue no tasks',()=>{
 const {g,human,bots,call,drive}=setup()
 for(const kind of ['ok','thanks','follow','__proto__',null])assert.equal(call(kind),null)
 for(const actor of [...bots,{...human},null])assert.equal(call('help',actor),null)
 assert.equal(drive.signal(rules.start(),human,'rally'),null)
 Object.assign(human,{hp:0,down:1,eliminated:1})
 assert.equal(call('help'),null)
 Object.assign(human,{hp:100,down:0,eliminated:0})
 g.result='lose'
 assert.equal(call('fire'),null)
})

test('help draws the nearest living CPU away from guard duty without changing orders',()=>{
 const {human,bots:[far,near,out],step,call}=setup()
 Object.assign(out,{x:11,hp:0,down:1,eliminated:1})
 assert.deepEqual(call('help'),{slot:near.slot,kind:'ok'})
 step(165)
 assert.ok(dist(near,human)<5)
 assert.ok(dist(far,human)>8)
 assert.deepEqual([near.order,near.commander],['guard',0])
})

test('help for a downed human selects a vaccinated rescuer and waits for the full injection',()=>{
 const {g,human,bots:[far,medic,near],step,call}=setup()
 Object.assign(human,{hp:0,down:1,turn:6})
 Object.assign(near,{x:11,vaccine:0})
 Object.assign(medic,{x:7,vaccine:1})
 far.vaccine=1
 assert.deepEqual(call('help'),{slot:medic.slot,kind:'ok'})
 for(let i=0;i<150&&!human.rescue;i++)step()
 assert.equal(medic.reviving,human.slot)
 assert.ok(human.rescue>0&&dist(medic,human)<=2)
 g.prepLeft=0;g.t=rules.WAVE_CALM+.1;human.turn=.4
 step(178)
 assert.equal(human.turn,.4)
 assert.ok(!g.waves.quiet)
 assert.deepEqual([human.hp,medic.vaccine],[0,1])
 step()
 assert.deepEqual([human.hp,medic.vaccine,far.vaccine,medic.reviving],[35,0,1,null])
 assert.ok(human.riseLeft>0)
})

for(const [weapon,key] of [['axe','ammo'],['pistol','ammo'],['rifle','rounds'],['shotgun','shells']]){
 test('ammo request with '+weapon+' transfers one shot only within handoff range',()=>{
  const {g,human,bots:[far,donor,empty],call,step}=setup()
  Object.assign(human,{weapon,gun:weapon!=='axe',arsenal:['axe','pistol','rifle','shotgun'],[key]:2})
  Object.assign(empty,{x:11,[key]:0})
  donor[key]=3;far[key]=5
  const give=g.give,deliveries=[]
  g.give=(slot,item)=>{
   const range=dist(g.p,human)
   if(!give(slot,item))return false
   assert.ok(range<=2.5)
   deliveries.push([g.p.slot,slot,item])
   return true
  }
  assert.deepEqual(call('ammo'),{slot:donor.slot,kind:'ok'})
  step(24)
  assert.ok(dist(human,donor)>2.5)
  assert.deepEqual([human[key],donor[key],deliveries.length],[2,3,0])
  step(300)
  assert.deepEqual(deliveries,[[donor.slot,human.slot,key]])
  assert.deepEqual([human[key],donor[key],far[key],empty[key]],[3,2,5,0])
 })
}

test('no compatible stock means no acknowledgement, free ammunition or automatic weapon switch',()=>{
 const {human,bots,step,call}=setup()
 human.arsenal.push('rifle')
 Object.assign(human,{weapon:'rifle',gun:true,rounds:0})
 for(const m of bots)Object.assign(m,{ammo:12,shells:2,rounds:0})
 assert.equal(call('ammo'),null)
 step(180)
 assert.deepEqual([human.weapon,human.rounds,human.ammo],['rifle',0,7])
})

test('a guest can reserve the last compatible shot while the host calls the rest of the team',()=>{
 const {g,human,bots:[courier,other],call,step}=setup(2)
 const guest=g.addMember(3)
 guest.arsenal.push('rifle')
 Object.assign(guest,{weapon:'rifle',gun:true,rounds:0,x:12,z:7})
 Object.assign(human,{x:-9,z:7})
 courier.rounds=1;other.rounds=0
 assert.deepEqual(call('ammo',guest),{slot:courier.slot,kind:'ok'})
 assert.deepEqual(call('rally'),{slot:other.slot,kind:'ok'})
 step(230)
 assert.deepEqual([guest.rounds,courier.rounds,human.rounds],[1,0,0])
 assert.ok(dist(other,human)<5)
})

test('rally brings the team to the caller and expires after 12 seconds including preparation',()=>{
 const {g,human,bots,call,step}=setup()
 const reply=call('rally')
 assert.equal(reply?.kind,'ok')
 assert.ok(bots.some(m=>m.slot===reply.slot))
 step(710)
 assert.equal(g.prepLeft,0)
 assert.ok(g.t<2)
 assert.ok(bots.every(m=>dist(m,human)<6),'The rally should still be active')
 const before=bots.map(m=>dist(m,g.fireplace))
 step(90)
 assert.ok(g.t<rules.WAVE_CALM)
 assert.ok(bots.every((m,i)=>dist(m,g.fireplace)<before[i]-1),'Return to guard duty after 12 s')
 assert.ok(bots.every(m=>m.order==='guard'&&m.commander===human.slot))
})

test('a fire call sends a wood carrier back to spend one log at the hearth',()=>{
 const {g,bots:[empty,carrier],call,step}=setup(2)
 for(const m of g.squad.slice(1))Object.assign(m,{order:'follow',wood:0})
 Object.assign(carrier,{x:8,wood:1})
 g.fire=10
 assert.deepEqual(call('fire'),{slot:carrier.slot,kind:'ok'})
 step(20)
 assert.deepEqual([carrier.wood,g.logs,g.fire],[1,0,10])
 step(320)
 assert.deepEqual([carrier.wood,empty.wood,g.logs,g.fire],[0,0,1,58])
 assert.ok(dist(carrier,g.fireplace)<5)
 assert.equal(carrier.order,'follow')
})

test('rally lets a worker finish a trap without changing their assignment or combat order',()=>{
 const {g,bots:[worker,free],call,step}=setup(2)
 Object.assign(worker,{x:-.9,z:4.1,duty:'trap'})
 Object.assign(free,{x:-13,z:7})
 for(let i=0;i<100&&!worker.holding;i++)step()
 assert.equal(worker.holding?.key,'trap')
 assert.equal(call('rally')?.kind,'ok')
 assert.deepEqual([worker.wood,worker.duty,worker.order],[1,'trap','guard'])
 step(195)
 assert.deepEqual([g.traps[0]?.kind,worker.wood,worker.duty,worker.order],['stake',0,'trap','guard'])
})

test('a worker diverted by an urgent call retains the log and resumes duty on the next break',()=>{
 const {g,bots:[worker],call,step}=setup(1)
 Object.assign(worker,{x:-.9,z:4.1,duty:'trap'})
 for(let i=0;i<100&&!worker.holding;i++)step()
 assert.equal(worker.holding?.key,'trap')
 assert.deepEqual(call('help'),{slot:worker.slot,kind:'ok'})
 step(610)
 assert.deepEqual([worker.wood,worker.duty,worker.order,g.traps.length],[1,'trap','guard',0])
 g.t=rules.WAVE_SECONDS
 g.tick(dt)
 g.items=[]
 step(590)
 assert.deepEqual([worker.wood,worker.duty,worker.order,g.traps[0]?.kind],[0,'trap','guard','stake'])
})
