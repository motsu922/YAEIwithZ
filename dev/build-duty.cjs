// node --test dev/build-duty.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const rules=require('../simulation.js')
const teammates=require('../teammates.js')
const dt=1/60

function camp({duty,wood=1,order='auto',at=30,count=1,field=false}={}){
 const terrain=field?require('../terrain.js').make():undefined
 const events=[],g=rules.start([],502,e=>events.push(e),null,terrain)
 g.joinSquad([0,1,2,3].slice(0,count+1))
 const [human,...bots]=g.squad,bot=bots[0]
 for(const m of bots)Object.assign(m,{cpu:true,order,wood,commander:0,a:0})
 if(duty)for(const m of bots)m.duty=duty
 if(at){g.t=at;g.tick(dt)}
 if(at===30)assert.equal(g.waves.breakLeft,10)
 // Isolate personal stock from gathering, ammunition trading and refuelling.
 if(!field){g.items=[];g.fire=70}
 // Keep the fixture's finite wood budget, including the no-stock case.
 const update=teammates.create(502,{...rules,supplyWave:()=>0})
 const step=(frames=1)=>{
  for(let n=0;n<frames;n++){
   const controls={0:{}},selected=g.p
   update(g,dt,controls)
   assert.equal(g.p,selected)
   g.tick(dt,controls[0],controls)
  }
 }
 const until=(ready,limit=600)=>{
  for(let n=0;n<limit&&!ready();n++)step()
  assert.ok(ready(),'condition not reached before '+g.t.toFixed(3)+'s')
 }
 const finish=()=>until(()=>!g.waves.breakLeft)
 const builds=()=>events.filter(e=>e.slot>0&&e.type==='build')
 return {g,human,bot,bots,step,until,finish,builds}
}

test('no duty is the default and assigning work never borrows a human log',()=>{
 for(const [duty,wood] of [[undefined,3],['none',3],['trap',0],['barricade',0]]){
  const {bot,human,g,finish,builds}=camp({duty,wood})
  human.wood=8
  finish()
  assert.deepEqual([human.wood,bot.wood,g.traps.length,builds().length],[8,wood,0,0])
  assert.ok(!bot.holding)
 }
})

test('the initial ten seconds permit real work with a frozen clock and a separate allowance',()=>{
 const {g,human,bot,step,finish,builds}=camp({at:0,duty:'trap',wood:3})
 g.prepare()
 assert.equal(g.prepLeft,10)
 step(191)
 assert.ok(bot.holding?.key==='trap')
 assert.deepEqual([g.t,bot.wood,g.traps.length],[0,3,0])
 step(409)
 assert.deepEqual([g.t,g.prepLeft,g.waves.cleared,g.enemies.length],[0,0,0,0])
 assert.deepEqual([g.traps.length,builds().length,bot.wood,human.wood],[1,1,2,1])
 step(60)
 assert.ok(g.t>.99&&g.waves.calm>0&&!bot.holding)
 g.t=rules.WAVE_SECONDS
 g.tick(dt)
 g.items=[]
 finish()
 assert.deepEqual([builds().length,bot.wood],[2,1])
})

test('during prep a worker without wood walks to a real field log before building',()=>{
 for(const duty of ['trap','barricade']){
  const {g,human,bot,until,builds}=camp({at:0,duty,wood:0,field:true})
  const logs=g.items.filter(i=>i.kind==='log')
  assert.ok(logs.every(log=>rules.dist(log,bot)>1.96))
  g.prepare()
  until(()=>g.looted>0,200)
  const picked=logs.find(log=>!g.items.includes(log))
  assert.ok(picked&&rules.dist(picked,bot)<1.96)
  assert.deepEqual([bot.wood,human.wood,builds().length],[1,1,0])
  const collectedAt=g.prepLeft
  until(()=>builds().length>0)
  assert.ok(g.prepLeft>0&&collectedAt-g.prepLeft>=rules.holdSeconds[duty])
  assert.equal(g.traps[0].kind,duty==='trap'?'stake':'barricade')
  assert.deepEqual([bot.wood,human.wood],[0,1])
 }
})

test('mixed preparation orders on the standard map leave room around the panel and the fire',()=>{
 const {g,human,bots,builds,step}=camp({at:0,field:true,count:3})
 const duties=['trap','barricade','trap']
 bots.forEach((bot,i)=>{bot.duty=duties[i]})
 g.prepare()
 step(600)
 assert.deepEqual(builds().map(e=>e.slot).sort(),[1,2,3])
 assert.equal(human.wood,1)
 const panel=g.traps.find(t=>t.kind==='barricade')
 assert.ok(panel)
 const stakes=g.traps.filter(t=>t.kind==='stake')
 assert.equal(stakes.length,2)
 for(const t of g.traps)assert.ok(rules.dist(t,g.fireplace)>=2.75)
 for(const t of stakes){
  const dx=t.x-panel.x,dz=t.z-panel.z
  const across=Math.abs(dx*panel.c-dz*panel.s)
  const depth=Math.abs(dx*panel.s+dz*panel.c)
  assert.ok(across>=1.4+.59||depth>=.19+.59)
 }
})

test('stake duty uses a full 3.2-second hold and one log per break without replacing the combat order',()=>{
 const {bot,human,g,until,step,finish,builds}=camp({duty:'trap',wood:4,order:'guard'})
 until(()=>bot.holding?.key==='trap',300)
 assert.equal(bot.holding.duration,3.2)
 step(190)
 assert.ok(bot.holding.progress>.99)
 assert.deepEqual([bot.wood,g.traps.length],[4,0])
 step()
 assert.deepEqual([bot.wood,g.traps[0]?.kind,g.made],[3,'stake',1])
 finish()
 assert.deepEqual([builds().length,bot.wood,human.wood,bot.order],[1,3,1,'guard'])
 g.t=rules.WAVE_CYCLE+rules.WAVE_SECONDS
 g.tick(dt)
 g.items=[]
 finish()
 assert.deepEqual([builds().length,bot.wood,g.made],[2,2,2])
})

test('panel duty spends one log after 1.15 s, then one per two seconds for at most two upgrades',()=>{
 const {bot,human,g,until,step,finish,builds}=camp({duty:'barricade',wood:6})
 until(()=>bot.holding?.key==='barricade',240)
 const job=bot.holding
 step(67)
 assert.deepEqual([bot.wood,g.traps.length],[6,0])
 step()
 const panel=g.traps[0]
 assert.equal(panel?.kind,'barricade')
 assert.equal(panel.hp,rules.BARRICADE_HP)
 for(let n=1;n<=2;n++){
  assert.equal(bot.holding,job)
  assert.ok(job.reinforcing)
  assert.equal(job.id,panel.id)
  step(119)
  assert.deepEqual([panel.reinforcements,bot.wood],[n-1,6-n])
  step()
  assert.deepEqual([panel.reinforcements,bot.wood,panel.hp],[n,5-n,rules.BARRICADE_HP+rules.REINFORCE_HP*n])
 }
 finish()
 assert.ok(!bot.holding)
 assert.deepEqual([builds().length,g.traps.length,panel.reinforcements,bot.wood,human.wood],[3,1,2,3,1])
})

test('a battered camp panel takes priority over placing another one',()=>{
 const {bot,human,g,until,step,finish}=camp({duty:'barricade'})
 // Let the human actually build it. The bot starts close by, facing away.
 Object.assign(human,{x:-1.8,z:4.1,a:0})
 Object.assign(bot,{x:1,z:4.1})
 g.action('barricade')
 for(let n=0;n<69;n++)g.tick(dt)
 const panel=g.traps[0]
 assert.equal(panel?.kind,'barricade')
 panel.hp=25
 Object.assign(human,{x:.3,z:3.1})
 Object.assign(bot,{x:-1.8,z:4.1,a:Math.PI})
 until(()=>!!bot.holding,300)
 assert.ok(bot.holding.reinforcing)
 assert.equal(bot.holding.id,panel.id)
 step(118)
 assert.deepEqual([bot.wood,panel.hp],[1,25])
 finish()
 assert.deepEqual([g.traps.length,bot.wood,panel.hp],[1,0,25+rules.REINFORCE_HP])
})

test('neither WAVE opening calm nor insufficient break time grants a free build',()=>{
 // The HUD rounds remaining seconds up. Both of these late starts look
 // long enough on the HUD but fall just short on the simulation clock.
 for(const duty of ['trap','barricade'])for(const at of [0,40-rules.holdSeconds[duty]+.06]){
  const {g,bot,step}=camp({duty,at})
  const end=at?43.3:3.3
  while(g.t<end){
   step()
   assert.ok(!bot.holding)
  }
  assert.deepEqual([bot.wood,g.traps.length],[1,0])
 }
})

test('one log creates the panel but never pays for extra strength',()=>{
 const {human,bot,g,finish}=camp({duty:'barricade'})
 finish()
 assert.deepEqual([human.wood,bot.wood,g.traps.length],[1,0,1])
 assert.deepEqual([g.traps[0].reinforcements,g.traps[0].hp],[0,rules.BARRICADE_HP])
 assert.ok(!bot.holding)
})

test('changing or removing duty aborts work without transferring elapsed time or charging a log',()=>{
 for(const next of ['none','barricade']){
  const {bot,g,until,step,finish}=camp({duty:'trap'})
  until(()=>bot.holding?.key==='trap',240)
  step(74)
  bot.duty=next
  step(20)
  assert.notEqual(bot.holding?.key,'trap')
  assert.deepEqual([bot.wood,g.traps.length],[1,0])
  finish()
  assert.deepEqual(g.traps.map(b=>b.kind),next==='none'?[]:['barricade'])
  assert.equal(bot.wood,Number(next==='none'))
 }
})

test('turning duty off and back on does not replenish the same break budget',()=>{
 for(const duty of ['trap','barricade']){
  const {bot,g,step,until,finish,builds}=camp({duty,wood:8})
  const total=duty==='trap'?1:3
  until(()=>builds().length===total)
  bot.duty='none'
  step(15)
  assert.ok(!bot.holding)
  assert.ok(g.waves.breakLeft>=4)
  bot.duty=duty
  finish()
  assert.deepEqual([g.traps.length,builds().length,bot.wood],[1,total,8-total])
  if(duty==='barricade')assert.equal(g.traps[0].reinforcements,2)
 }
})

test('a completed barricade counts even if duty changes midway through an upgrade',()=>{
 const {bot,g,step,until,finish,builds}=camp({duty:'barricade',wood:6})
 until(()=>builds().length===2)
 step(60)
 assert.ok(bot.holding?.reinforcing)
 bot.duty='trap'
 finish()
 assert.deepEqual(g.traps.map(t=>t.kind),['barricade'])
 assert.deepEqual([builds().length,bot.wood,g.traps[0].reinforcements],[2,4,1])
})

test('simultaneous workers leave separate stake sites and each spends only their own wood',()=>{
 const {g,bots,human,finish}=camp({duty:'trap',wood:2,count:3})
 finish()
 assert.deepEqual(bots.map(m=>m.wood),[1,1,1])
 assert.equal(human.wood,1)
 assert.equal(g.traps.length,3)
 for(let i=0;i<g.traps.length;i++)for(const other of g.traps.slice(i+1)){
  assert.ok(rules.dist(g.traps[i],other)>=1.79)
 }
})

test('rescuing a nearby ally comes before a construction assignment',()=>{
 const {human,bot,g,step}=camp({duty:'trap'})
 Object.assign(human,{x:.1,z:4.1,down:1,hp:0,turn:6})
 bot.vaccine=1
 step(179)
 assert.ok(human.rescue>.99)
 assert.deepEqual([bot.wood,g.traps.length,bot.vaccine,human.hp],[1,0,1,0])
 step()
 assert.deepEqual([human.hp,bot.vaccine,bot.wood],[35,0,1])
})
