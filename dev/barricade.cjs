'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,DAY,WAVE_CALM,BARRICADE_HP}=require('../simulation.js')
const dt=1/60
function field(team=false){
 const events=[],g=start([],502,e=>events.push(e))
 if(team){
  g.joinSquad([0,1])
  g.t=WAVE_CALM;g.tick(dt);g.enemies.length=events.length=0
  Object.assign(g.squad[1],{x:5,z:8,a:0})
 }
 Object.assign(g.p,{x:0,z:8,a:0,wood:2})
 function step(frames=1,input={}){
  for(let i=0;i<frames;i++)g.tick(dt,input,{0:input})
 }
 function build(a=0,keepHolding=false){
  g.p.a=a
  g.action('barricade')
  step(69)
  const b=g.traps.at(-1)
  assert.equal(b?.kind,'barricade')
  if(!keepHolding)g.cancelHold()
  return b
 }
 return {g,step,build,events}
}
const across=(o,b)=>(o.x-b.x)*Math.sin(b.a)+(o.z-b.z)*Math.cos(b.a)

test('a barricade costs one wood after 1.15s and never counts as a completed stake trap',()=>{
 for(const team of [false,true]){
  const {g,step,events}=field(team)
  g.action('barricade')
  const job=g.crafting
  assert.equal(job.duration,1.15)
  step(68,{z:1,attack:true})
  assert.ok(job.progress>.97&&job.progress<1)
  assert.deepEqual([g.p.z,g.p.wood,g.traps.length,g.made],[8,2,0,0])
  step()
  assert.equal(g.holding,job)
  assert.equal(g.crafting,null)
  assert.ok(g.holding.reinforcing)
  assert.equal(g.holding.id,g.traps[0].id)
  assert.equal(g.holding.progress,0)
  g.cancelHold()
  assert.deepEqual([g.p.wood,g.traps.length,g.made],[1,1,0])
  assert.equal(g.traps[0].hp,BARRICADE_HP)
  assert.equal(events.filter(e=>e.type==='build').length,1)
  g.p.a=Math.PI
  g.action('trap')
  assert.equal(g.crafting.duration,3.2)
  step(192)
  assert.deepEqual(g.traps.map(t=>t.kind),['barricade','stake'])
  assert.deepEqual([g.p.wood,g.made],[0,1])
  g.action('barricade')
  assert.equal(g.holding,null)
 }
})

test('the same hold adds 60 HP and capacity every two seconds until the builder runs out of wood',()=>{
 for(const team of [false,true]){
  const {g,step,build}=field(team)
  g.p.wood=4
  const b=build(0,true)
  const job=g.holding
  assert.equal(b.hp,100)
  assert.equal(b.max,100)
  for(let cycle=0;cycle<3;cycle++){
   const before=100+60*cycle
   assert.equal(g.holding,job)
   assert.ok(job.reinforcing)
   assert.equal(job.id,b.id)
   assert.equal(job.duration,2)
   assert.equal(job.progress,0)
   step(119)
   assert.ok(job.progress>.99&&job.progress<1)
   assert.deepEqual([b.hp,b.max,g.p.wood],[before,before,3-cycle])
   step()
   assert.deepEqual([b.hp,b.max,b.reinforcements,g.p.wood],[before+60,before+60,cycle+1,2-cycle])
  }
  assert.equal(g.holding,null)
  step(60)
  assert.deepEqual([g.traps.length,b.hp,b.max,g.made],[1,280,280,0])
  if(team)assert.equal(g.squad[1].wood,1)
 }
})

test('releasing partway keeps the paid upgrades and a survivor facing the same barricade can resume',()=>{
 for(const team of [false,true]){
  const {g,step,build}=field(team)
  const owner=g.p
  owner.wood=3
  const b=build(0,true)
  step(120+119)
  g.cancelHold()
  step(2)
  assert.deepEqual([owner.wood,b.hp,b.max,b.reinforcements],[1,160,160,1])
  if(team)g.select(g.squad[1])
  const builder=g.p
  Object.assign(builder,{x:b.x,z:b.z+1.5,a:Math.PI})
  g.action('barricade')
  assert.ok(g.holding.reinforcing)
  assert.equal(g.holding.id,b.id)
  assert.equal(g.holding.progress,0)
  step(119)
  assert.deepEqual([builder.wood,b.hp,b.max],[1,160,160])
  step()
  assert.equal(g.holding,null)
  assert.deepEqual([builder.wood,b.hp,b.max,b.reinforcements,g.traps.length],[0,220,220,2,1])
  if(team)assert.equal(owner.wood,1)
 }
})

test('a breach during reinforcement cancels work without payment or resurrecting the panel',()=>{
 for(const team of [false,true]){
  const {g,step,build}=field(team)
  const b=build(0,true)
  b.hp=40
  g.spawn('brute',0,b.z+.85)
  step(60)
  assert.equal(b.hp,0)
  assert.equal(g.holding,null)
  g.enemies.length=0
  step(70)
  assert.deepEqual([g.p.wood,g.traps.length],[1,0])
  assert.equal(g.limit(0,3),3)
 }
})

test('a distant panel or a panel behind the builder does not capture a new placement',()=>{
 for(const behind of [true,false]){
  const {g,step,build}=field()
  const first=build()
  if(behind)g.p.a=Math.PI
  else g.p.z=first.z-3
  g.action('barricade')
  assert.ok(g.holding&&!g.holding.reinforcing)
  assert.notEqual(g.holding.id,first.id)
  step(69)
  assert.equal(g.traps.length,2)
  assert.equal(g.holding,null)
  assert.equal(first.max,100)
 }
})

test('release or an enemy or teammate entering the site before completion leaves the wood unspent',()=>{
 for(const reason of ['release','enemy','teammate']){
  const {g,step,events}=field(reason==='teammate')
  g.action('barricade')
  const {x,z}=g.crafting
  step(68)
  if(reason==='release')g.cancelHold()
  if(reason==='enemy')g.spawn('walker',x,z).stun=1
  if(reason==='teammate')Object.assign(g.squad[1],{x:x+1.3,z})
  step(2)
  assert.equal(g.holding,null)
  assert.equal(g.traps.length,0)
  assert.equal(g.p.wood,2)
  assert.ok(!events.some(e=>e.type==='build'))
  assert.equal(g.limit(0,3),3)
 }
})

test('simultaneous co-op builds on the same site finish only once and charge only the builder',()=>{
 const {g,step}=field(true)
 const [host,guest]=g.squad
 Object.assign(guest,{x:0,z:10.12,a:Math.PI})
 g.action('barricade')
 g.select(guest)
 g.action('barricade')
 assert.ok(guest.holding&&host.holding)
 step(69)
 assert.equal(g.traps.length,1)
 assert.deepEqual([host.wood,guest.wood],[1,1])
 assert.ok(host.holding?.reinforcing&&!guest.holding)
 assert.equal(host.holding.id,g.traps[0].id)
})

test('walking stops at either face of a rotated panel and a dodge vaults across it',()=>{
 for(const a of [0,.39,Math.PI/4,-1.17,2.62,-2.4]){
  const {g,step,build}=field()
  const b=build(a),x=Math.sin(a),z=Math.cos(a)
  assert.equal(b.a,a)
  assert.ok(Math.abs(g.limit(a,3)-.87)<1e-6)
  step(35,{x,z})
  assert.ok(Math.abs(across(g.p,b)+.55)<1e-6)
  g.action('dodge',a)
  assert.ok(g.p.vault)
  step(25)
  assert.ok(!g.p.vault&&across(g.p,b)>.55)
  step(30,{x:-x,z:-z})
  assert.ok(Math.abs(across(g.p,b)-.55)<1e-6)
  // Walking around the end must still work even on a diagonal panel.
  step(38,{x:z,z:-x})
  step(30,{x:-x,z:-z})
  assert.ok(across(g.p,b)<-.55)
 }
})

test('barricades block bites and shots, take damage without hurting attackers and release collision on breach',()=>{
 for(const team of [false,true]){
  const {g,step,build,events}=field(team)
  const target=g.p,b=build(),e=g.spawn('brute',0,b.z+.85)
  g.action('swap','pistol')
  g.action('attack',0)
  assert.equal(e.hp,e.max)
  for(let i=0;i<420&&b.hp;i++){
   step()
   assert.ok(across(e,b)>0)
   assert.equal(target.hp,100)
   assert.equal(e.hp,e.max)
  }
  assert.equal(b.hp,0)
  assert.ok(!g.traps.includes(b))
  assert.equal(g.limit(0,3),3)
  assert.deepEqual(events.filter(v=>v.kind==='barricade').map(v=>v.type),['wallHit','wallHit','breach'])
  assert.equal(g.kills,0)
  // The first bite consumes a co-op vaccine. A second one must get
  // through too, without relying on another spawn behind the defender.
  for(let i=0;i<320&&target.hp;i++)step()
  assert.equal(target.vaccine,0)
  assert.equal(target.hp,0)
 }
})

test('reinforcement preserves damage and the next solo night keeps HP, capacity, orientation and collision',()=>{
 const {g,step,build}=field()
 const b=build(.63,true)
 g.spawn('brute',b.x+.85*Math.sin(b.a),b.z+.85*Math.cos(b.a))
 step(60)
 assert.ok(b.hp>0&&b.hp<b.max)
 g.enemies.length=0
 const damaged=b.hp
 step(60)
 assert.deepEqual([b.hp,b.max,b.reinforcements],[damaged+60,160,1])
 Object.assign(g.p,{x:.3,z:3.1})
 g.t=DAY-.01
 step()
 assert.equal(g.result,'win')
 const next=start([],502,undefined,null,undefined,g)
 const [saved]=next.traps
 assert.notEqual(saved,b)
 assert.deepEqual([saved.kind,saved.a,saved.hp],[b.kind,b.a,b.hp])
 assert.deepEqual([saved.max,saved.reinforcements],[160,1])
 Object.assign(next.p,{x:0,z:8})
 assert.ok(Math.abs(next.limit(b.a,3)-.87)<1e-6)
})

test('a teammate can build in time to stop an already telegraphed Charger rush',()=>{
 const {g,step}=field(true)
 const [host,guest]=g.squad
 const e=g.spawn('charger',0,13)
 step()
 assert.ok(e.cast>1.15)
 Object.assign(guest,{x:1,z:8,a:0})
 g.select(guest)
 g.action('barricade')
 step(69)
 const [b]=g.traps
 assert.equal(b.hp,BARRICADE_HP)
 assert.deepEqual([host.wood,guest.wood],[2,0])
 step(75)
 assert.ok(e.stun>0&&e.z>b.z&&e.dash===0)
 assert.equal(e.hp,e.max)
 assert.ok(b.hp>0&&b.hp<BARRICADE_HP)
 assert.deepEqual([host.hp,guest.hp],[100,100])
})

test('blocking all marked entrances keeps arrivals outside until a real breach, then the same lane reopens',()=>{
 for(const seed of [1,2]){
  const g=start([],seed),p=g.p
  const gates=structuredClone(g.gates)
  g.prepare()
  p.wood=g.gates.length
  for(const gate of g.gates){
   Object.assign(p,{x:gate.x+1.3*Math.sin(gate.a),z:gate.z+1.3*Math.cos(gate.a),a:gate.a+Math.PI-.22})
   g.action('barricade')
   assert.equal(g.holding.x,gate.x)
   for(let i=0;i<69;i++)g.tick(dt)
   g.cancelHold()
   const b=g.traps.at(-1)
   assert.deepEqual([b.x,b.z,b.hp],[gate.x,gate.z,BARRICADE_HP])
   assert.ok(g.gateBlocked(gate))
  }
  assert.equal(p.wood,0)
  Object.assign(p,{x:.3,z:3.1,a:Math.PI})
  while(g.prepLeft)g.tick(dt)
  g.t=9;g.tick(dt)
  const [first]=g.enemies,[b]=g.traps
  assert.equal(first.entry,g.gates[0])
  for(let i=0;i<900&&b.hp;i++){
   g.tick(dt)
   if(b.hp)assert.ok(across(first,b)>0)
  }
  assert.equal(b.hp,0)
  assert.equal(g.gateBlocked(g.gates[0]),false)
  for(let i=0;i<180&&across(first,b)>0;i++)g.tick(dt)
  assert.ok(across(first,b)<0)
  assert.deepEqual(g.gates,gates)
 }
})
