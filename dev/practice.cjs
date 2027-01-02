// node --test dev/practice.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,DAY,score,holdSeconds}=require('../simulation.js')
const terrain=require('../terrain.js')
const topics=['Move','Loot','Fire','Energy','Trap','Dark','Attack','Fight','Bomb','Done']
const commands=[null,'use','use','cook','trap','lantern','attack','dodge','grenade']
const dt=1/60
const training=event=>start([],502,event,null,undefined,null,true)
function frames(g,n,input){for(let i=0;i<n;i++)g.tick(dt,input)}
function check(g,topic){
 assert.equal(g.lesson.topic,topic)
 assert.equal(g.lesson.index,topics.indexOf(topic))
 assert.equal(g.lesson.total,9)
 assert.equal(g.lesson.passed,0)
}
// Use the public controls for every step, including setup for later tests.
function complete(g,topic){
 check(g,topic)
 const i=topics.indexOf(topic),key=commands[i]
 assert.equal(g.lesson.key,key)
 if(key)g.action(key)
 for(let n=0;n<300&&!g.lesson.passed;n++)g.tick(dt,{z:-1})
 assert.ok(g.lesson.passed>0,topic+' never registered')
 // The feedback interval must not allow a repeated press to skip a step.
 if(key)g.action(key)
 for(let n=0;n<90&&g.lesson.passed;n++)g.tick(dt)
 check(g,topics[i+1])
}
function reach(g,topic){
 for(const name of topics.slice(0,topics.indexOf(topic)))complete(g,name)
}

test('nine real actions teach movement, supplies, camping and combat in order',()=>{
 const events=[],g=training(e=>events.push(e)),p=g.p
 const z=p.z,wood=p.wood,fire=g.fire,food=p.food
 assert.equal(g.practice,true)
 assert.equal(g.near,null)
 complete(g,'Move')
 assert.ok(p.z<z)
 assert.equal(g.near.kind,'log')
 complete(g,'Loot')
 assert.deepEqual([g.looted,p.wood,g.items.length],[1,wood+1,0])
 assert.equal(g.near,g.fireplace)
 complete(g,'Fire')
 assert.ok(g.fire>fire)
 assert.deepEqual([g.logs,p.wood],[1,wood])
 complete(g,'Energy')
 assert.deepEqual([g.meals,p.meal,p.food],[1,0,food+65])
 complete(g,'Trap')
 assert.deepEqual([g.made,p.wood,g.traps.length,g.traps[0].kind],[1,wood-1,1,'stake'])
 complete(g,'Dark')
 assert.ok(p.lantern&&g.night>0)
 const enemy=g.enemies[0]
 complete(g,'Attack')
 assert.ok(!enemy.dead&&enemy.hp>0&&enemy.hp<enemy.max&&g.kills===0)
 assert.equal(g.enemies.find(e=>!e.dead),enemy)
 assert.equal(enemy.wind,1.7)
 const x=p.x
 complete(g,'Fight')
 assert.ok(events.some(e=>e.type==='roll'))
 assert.notEqual(p.x,x)
 assert.equal(g.enemies.filter(e=>!e.dead).length,3)
 complete(g,'Bomb')
 assert.deepEqual([p.grenade,g.kills],[0,3])
 assert.equal(events.find(e=>e.type==='grenade').kills,3)
 frames(g,180,{attack:true,z:-1})
 check(g,'Done')
 assert.deepEqual([g.t,g.result],[0,''])
})

test('unrequested actions and a held attack cannot bypass the current task',()=>{
 const g=training(),p=g.p
 for(const topic of topics){
  check(g,topic)
  const snapshot=()=>[p.x,p.z,p.wood,p.meal,p.grenade,p.lantern,p.weapon,p.ammo,p.swing,p.roll,
   g.holding,g.looted,g.logs,g.meals,g.made,g.kills]
  const before=snapshot()
  for(const key of ['use','heal','cook','trap','swap','lantern','attack','dodge','grenade','flashbang']){
   if(key!==g.lesson.key)g.action(key)
  }
  frames(g,20,{x:1,z:1,sprint:true,attack:true,look:0})
  check(g,topic)
  assert.deepEqual(snapshot(),before,topic)
  if(topic!=='Done')complete(g,topic)
 }
})

for(const [topic,key] of [['Energy','cook'],['Trap','trap']]){
 test(topic+' only accepts an uninterrupted full hold, including a retry',()=>{
  const g=training(),n=holdSeconds[key]*60
  reach(g,topic)
  const stock=()=>[g.p.meal,g.p.wood,g.meals,g.made,g.traps.length]
  const initial=stock()
  g.action(key)
  frames(g,n-1)
  check(g,topic)
  assert.ok(g.holding.progress>.98&&g.holding.progress<1)
  g.cancelHold()
  frames(g,60)
  check(g,topic)
  assert.deepEqual(stock(),initial)
  g.action(key)
  assert.equal(g.holding.progress,0)
  frames(g,n-1)
  assert.deepEqual(stock(),initial)
  g.tick(dt)
  assert.ok(g.lesson.passed)
  assert.equal(g.holding,null)
  assert.deepEqual(stock(),key==='cook'?[0,1,1,0,0]:[0,0,1,1,1])
 })
}

test('waiting through a whole night and repeated bites is safe and still allows a dodge',()=>{
 const events=[],g=training(e=>events.push(e))
 reach(g,'Fight')
 // Let the stamina from the axe swing recover before checking idle values.
 frames(g,120)
 const state=()=>[g.t,g.day,g.result,score(g),g.fire,g.p.food,g.p.hp,g.p.oil,g.p.stamina,g.p.grenade,g.enemies.length]
 const before=state()
 let bites=0
 for(let n=0;n<(DAY+5)*60;n++){
  const e=g.enemies[0],windingUp=e.windup>0
  g.tick(dt)
  if(windingUp&&e.swing>0)bites++
 }
 assert.ok(bites>=2,'The enemy must actually try to bite')
 assert.ok(!events.some(e=>['hurt','lose','win'].includes(e.type)))
 assert.deepEqual(state(),before)
 assert.equal(g.t,0)
 complete(g,'Fight')
 complete(g,'Bomb')
})

test('practice never regenerates terrain or mutates a suspended imported camp',()=>{
 global.window={}
 require('../ported-camp.js')
 const plan=window.ZCampImport.plan({layout:[
  {type:'table',x:0,z:4},{type:'wall',x:1,z:6},{type:'fence',x:3,z:6}
 ]})
 delete global.window
 const land=terrain.make(plan.occupied,987),populate=land.populate
 let generations=0
 land.populate=(...args)=>{generations++;populate(...args)}
 const live=start([],172,undefined,plan,land)
 frames(live,60)
 live.barriers[0].hp-=10
 live.spawn('runner',live.p.x+1,live.p.z).windup=.1
 const snapshot=()=>JSON.stringify([plan,land.roots,live,score(live)])
 const before=snapshot()
 const g=start([],502,undefined,plan,land,live,true)
 assert.equal(g.barriers.length,0)
 assert.equal(generations,1)
 reach(g,'Done')
 assert.equal(generations,1)
 assert.equal(snapshot(),before)
 // A real bite still matters after leaving the protected practice run.
 frames(live,12)
 assert.equal(live.reason,'bite')
 assert.equal(live.result,'lose')
})
