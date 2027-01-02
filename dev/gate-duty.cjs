// node --test dev/gate-duty.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const rules=require('../simulation.js')
const teammates=require('../teammates.js')
const {dist,BARRICADE_HP,REINFORCE_HP}=rules
const dt=1/60

function camp(posts=[0],wood=6,seed=502){
 const builds=[]
 const g=rules.start([],seed,e=>{if(e.type==='build'&&e.slot)builds.push(e.slot)})
 g.joinSquad([0,1,2,3].slice(0,posts.length+1))
 const [human,...bots]=g.squad
 bots.forEach((m,i)=>Object.assign(m,{cpu:true,order:'guard',gate:posts[i],commander:0,duty:'barricade',wood}))
 // Isolate each builder's own budget. Keep the real movement, hold,
 // collision, combat and break clocks.
 const update=teammates.create(seed,{...rules,supplyWave:()=>0})
 g.items=[];g.fire=70;g.prepare()
 function step(n=1){
  for(let i=0;i<n;i++){
   const controls={0:{}}
   update(g,dt,controls)
   assert.equal(g.p,human)
   g.tick(dt,controls[0],controls)
  }
 }
 function until(ready){
  for(let i=0;i<600&&!ready();i++)step()
  assert.ok(ready(),'condition not reached at '+g.t.toFixed(3)+' s')
 }
 function rest(){
  g.t=rules.WAVE_SECONDS
  g.tick(dt)
  g.items=[]
  assert.equal(g.waves.breakLeft,10)
 }
 // Place a real panel before starting the workers.
 function place(x,z,a){
  Object.assign(human,{x,z,a})
  g.action('barricade')
  for(let i=0;i<Math.ceil(rules.holdSeconds.barricade/dt);i++)g.tick(dt)
  assert.equal(g.traps[0]?.kind,'barricade')
  return g.traps[0]
 }
 return {g,human,bots,bot:bots[0],step,until,rest,builds,place}
}

test('each sentry walks to the assigned entrance and pays for one panel and two upgrades in prep',()=>{
 for(const [seed,posts] of [[1,[1,0]],[502,[2,0,1]]]){
  const {g,human,bots,step,builds}=camp(posts,4,seed)
  assert.equal(g.gates.length,posts.length)
  step(600)
  assert.deepEqual([g.t,g.prepLeft,g.traps.length,builds.length,human.wood],[0,0,posts.length,posts.length*3,1])
  for(const [i,bot] of bots.entries()){
   const gate=g.gates[posts[i]],panel=g.gateFence(gate)
   assert.ok(panel&&dist(panel,gate)<.001)
   assert.deepEqual([panel.hp,panel.reinforcements,bot.wood],[BARRICADE_HP+2*REINFORCE_HP,2,1])
   assert.ok(dist(bot,gate)<2.7&&!bot.holding)
  }
 }
})

test('a damaged panel by the fire cannot divert a sentry, even when the assigned site is blocked',()=>{
 for(const blocked of [false,true]){
  const {g,human,bot,until,builds,place}=camp([2],1)
  const decoy=place(-1.8,4.1,0),gate=g.gates[2]
  decoy.hp=15
  if(blocked)Object.assign(human,{x:gate.x,z:gate.z})
  until(()=>!g.prepLeft)
  assert.equal(decoy.hp,15)
  assert.deepEqual([g.traps.length,builds.length,bot.wood],blocked?[1,0,1]:[2,1,0])
  assert.equal(g.gateBlocked(gate),!blocked)
 }
})

test('a player-built panel at the post is reinforced in place, then repaired again during the next break',()=>{
 const {g,human,bot,step,until,rest,builds,place}=camp([1],4)
 const gate=g.gates[1]
 const panel=place(gate.x+Math.sin(gate.a)*1.15,gate.z+Math.cos(gate.a)*1.15,gate.a+Math.PI)
 panel.hp=17
 Object.assign(human,{x:.3,z:3.1})
 until(()=>!g.prepLeft)
 assert.deepEqual([g.traps.length,panel.hp,bot.wood],[1,17+2*REINFORCE_HP,2])
 panel.hp=39
 step(120)
 assert.ok(!bot.holding&&g.waves.calm>0)
 rest()
 until(()=>!!bot.holding)
 assert.equal(bot.holding.id,panel.id)
 step(110)
 assert.deepEqual([panel.hp,bot.wood],[39,2])
 until(()=>!g.waves.breakLeft)
 assert.equal(g.gateFence(gate),panel)
 assert.deepEqual([g.traps.length,panel.hp,panel.reinforcements,bot.wood,builds.length],[1,39+2*REINFORCE_HP,4,0,4])
})

test('a shared gate has just one funded worker, even when the first guard has no wood',()=>{
 const {g,bots,step,builds}=camp([2,2,2],3)
 bots[0].wood=0
 for(let i=0;i<600;i++){
  step()
  assert.ok(bots.filter(m=>m.holding).length<=1)
 }
 assert.equal(g.traps.length,1)
 assert.equal(g.gateFence(g.gates[2]).reinforcements,2)
 assert.equal(builds.length,3)
 assert.equal(new Set(builds).size,1)
 assert.deepEqual(bots.map(m=>m.wood).sort(),[0,0,3])
 assert.ok(bots.every(m=>dist(m,g.gates[2])<2.8))
})

test('moving a shared crew to a second gate lets the unused worker build there',()=>{
 const {g,bots,until,builds}=camp([2,2],4)
 until(()=>builds.length===1)
 const first=builds[0]
 for(const bot of bots)bot.gate=0
 until(()=>!g.prepLeft)
 assert.equal(g.gateFence(g.gates[2]).hp,BARRICADE_HP)
 assert.ok(g.gateBlocked(g.gates[0]))
 assert.equal(builds.filter(slot=>slot===first).length,1)
 assert.equal(new Set(builds).size,2)
})

test('an empty pack or too little time leaves the guard on post without a free panel',()=>{
 for(const wood of [0,2]){
  const {g,human,bot,until,builds}=camp([0],wood)
  const gate=g.gates[0]
  human.wood=8
  if(wood){
   Object.assign(bot,{x:gate.x+Math.sin(gate.a),z:gate.z+Math.cos(gate.a)})
   g.prepLeft=rules.holdSeconds.barricade-.05
  }
  until(()=>!g.prepLeft)
  assert.deepEqual([bot.wood,human.wood,g.traps.length,builds.length],[wood,8,0,0])
  assert.ok(!bot.holding&&dist(bot,gate)<2)
 }
})

test('changing entrances partway through a hold cancels the old site without carrying time or charging wood',()=>{
 const {g,bot,until,step,builds}=camp([0],1)
 until(()=>!!bot.holding)
 step(30)
 assert.ok(bot.holding.progress>.4&&dist(bot.holding,g.gates[0])<.001)
 bot.gate=1
 step()
 assert.ok(!bot.holding)
 until(()=>!!bot.holding)
 assert.ok(bot.holding.progress<.05&&dist(bot.holding,g.gates[1])<.001)
 until(()=>!g.prepLeft)
 assert.deepEqual([g.traps.length,builds.length,bot.wood],[1,1,0])
 assert.ok(!g.gateBlocked(g.gates[0])&&g.gateBlocked(g.gates[1]))
})

test('reassigning during reinforcement stops the upgrade without granting another build in this window',()=>{
 const {g,bot,until,step,rest,builds}=camp([0],4)
 until(()=>builds.length===1)
 step(45)
 assert.ok(bot.holding.reinforcing)
 bot.gate=2
 until(()=>!g.prepLeft)
 assert.deepEqual([g.traps.length,bot.wood,builds.length],[1,3,1])
 assert.ok(dist(bot,g.gates[2])<2)
 rest()
 until(()=>!g.waves.breakLeft)
 assert.equal(g.gateFence(g.gates[0]).hp,BARRICADE_HP)
 assert.equal(g.gateFence(g.gates[2]).reinforcements,2)
})

test('the guard covers a barricade flank during combat and attacks an approaching walker',()=>{
 const {g,bot,step,builds}=camp([0],5)
 const gate=g.gates[0]
 step(820)
 assert.ok(!g.waves.quiet&&dist(bot,gate)<2.7)
 // Replace the first distant scout with one in the open lane beside the panel.
 g.enemies=[]
 const walker=g.spawn('walker',bot.x-Math.sin(gate.a)*3.4,bot.z-Math.cos(gate.a)*3.4)
 const ammo=bot.ammo
 step(80)
 assert.ok(walker.hp<walker.max&&bot.ammo<ammo)
 assert.ok(dist(bot,gate)<3&&!bot.holding)
 assert.deepEqual([bot.wood,builds.length],[2,3])
})

test('a sentry has a clear shot down the centre of the lane before the walker reaches the wood',()=>{
 for(const i of [0,1,2]){
  const {g,bot,step}=camp([i])
  step(820)
  const gate=g.gates[i],wall=g.gateFence(gate)
  g.enemies=[]
  const walker=g.spawn('walker',gate.x-Math.sin(gate.a)*4,gate.z-Math.cos(gate.a)*4)
  step(180)
  assert.ok(walker.hp<=0&&wall.hp===wall.max)
 }
})
