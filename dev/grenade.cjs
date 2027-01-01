// node --test dev/grenade.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,DAY,score,GRENADE_RADIUS}=require('../simulation.js')
function scene(plan=null,prior=null){
 const events=[],g=start([],502,e=>events.push(e),plan,undefined,prior)
 Object.assign(g.p,{x:10,z:10})
 return {g,p:g.p,events}
}

test('A fresh run and each dawn supply exactly one emergency grenade',()=>{
 let g=start()
 for(const use of [false,true,false]){
  assert.equal(g.p.grenade,1)
  assert.ok(!g.items.some(i=>i.grenade))
  if(use)g.action('grenade')
  g.t=DAY
  g.tick(1/60)
  assert.equal(g.result,'win')
  const next=start([],502,undefined,null,undefined,g)
  assert.equal(g.p.grenade,use?0:1)
  assert.equal(next.day,g.day+1)
  g=next
 }
 assert.equal(g.p.grenade,1)
})

test('The blast hits living enemies through 7 m, scores kills once and alerts nearby survivors',()=>{
 const {g,p,events}=scene()
 assert.equal(GRENADE_RADIUS,7)
 const targets=[g.spawn('walker',9,10),g.spawn('runner',10,17),g.spawn('brute',14,7)]
 const far=g.spawn('walker',17.01,10),silent=g.spawn('walker',-19,10)
 const dead=g.spawn('runner',10,12)
 dead.dead=.3
 p.cool=.4
 g.action('grenade')
 assert.deepEqual(events.at(-1),{type:'grenade',x:10,z:10,count:3,kills:3})
 assert.equal(p.grenade,0)
 assert.equal(p.hp,100)
 assert.equal(p.stamina,100)
 assert.ok(targets.every(e=>e.dead))
 assert.equal(score(g).score,300)
 assert.equal(dead.hp,dead.max)
 assert.equal(far.hp,far.max)
 assert.equal(far.heard.kind,'grenade')
 assert.equal(silent.heard,null)
 g.action('grenade')
 assert.equal(events.at(-1).type,'noGrenade')
 assert.equal(g.kills,3)
})

test('Walls, tents and trees shelter enemies without taking damage',()=>{
 const {g,events}=scene({
  spawn:{x:10,z:10},tent:{x:10,z:13,r:1.5},fire:{x:8,z:10,r:.56},
  obstacles:[{x:10,z:7,r:.5,kind:'tree'}],
  barriers:[{barrierId:1,x:12,z:10,w:.25,d:4,height:1.2,a:0,kind:'wall'}]
 })
 const blocked=[[14,10],[10,15],[10,5]].map(([x,z])=>g.spawn('runner',x,z))
 const open=g.spawn('walker',6,10)
 g.action('grenade')
 assert.ok(blocked.every(e=>e.hp===e.max&&!e.stun))
 assert.ok(open.dead)
 assert.equal(events.at(-1).count,1)
 assert.ok([...g.barriers,...g.breakables].every(b=>b.hp===b.max))
 assert.equal(g.fire,54)
})

test('A surviving brute loses its pending bite and must wind up again after knockback',()=>{
 const prior=start()
 prior.day=49;prior.result='win'
 const {g,p,events}=scene(null,prior)
 const e=g.spawn('brute',11,10)
 e.windup=.01
 g.action('grenade')
 assert.equal(events.at(-1).count,1)
 assert.equal(events.at(-1).kills,0)
 assert.equal(e.hp,e.max-180)
 assert.ok(e.x>11&&!e.windup&&e.stun>=1)
 for(let i=0;i<60;i++)g.tick(1/60)
 assert.ok(e.stun&&!e.windup&&p.hp===100)
})

test('Flash and grenade have a shared cooldown and cannot interrupt a hold',()=>{
 for(const [first,second] of [['grenade','flashbang'],['flashbang','grenade']]){
  const {g,p}=scene()
  p.flashbang=1
  g.action('trap')
  assert.ok(g.holding)
  g.action(first)
  assert.equal(p[first],1)
  g.cancelHold()
  g.action(first)
  g.action(second)
  assert.equal(p[first],0)
  assert.equal(p[second],1)
  for(let i=0;i<31;i++)g.tick(1/60)
  g.action(second)
  assert.equal(p[second],0)
 }
})
