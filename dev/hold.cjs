// node --test dev/hold.cjs
'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {start}=require('../simulation.js')
const actions={heal:72,cook:120,trap:192}
function scene(){
 const g=start()
 Object.assign(g.p,{hp:40,food:10,meal:2,kit:2,wood:2,vaccine:1})
 return g
}
function frames(g,n,input){for(let i=0;i<n;i++)g.tick(1/60,input)}
const stock=g=>[g.p.kit,g.p.meal,g.p.wood,g.meals,g.traps.length]
const initial=[2,2,2,0,0]
for(const [key,framesNeeded] of Object.entries(actions)){
 test(key+' spends nothing until full and applies its effect just once',()=>{
  const g=scene(),p=g.p,{x,z}=p
  g.action(key)
  const job=g.holding
  assert.equal(job.duration,framesNeeded/60)
  frames(g,framesNeeded-1,{x:1,sprint:true,attack:true})
  assert.ok(job.progress>.97&&job.progress<1)
  assert.deepEqual([p.x,p.z,p.hp,p.bleeding,p.swing],[x,z,40,true,0])
  assert.deepEqual(stock(g),initial)
  assert.equal(!!g.crafting,key==='trap')
  g.tick(1/60)
  assert.equal(g.holding,null)
  assert.equal(job.progress,1)
  assert.equal(p.hp,{heal:86,cook:62,trap:40}[key])
  assert.equal(p.bleeding,key!=='heal')
  if(key==='cook')assert.ok(p.food>72)
  frames(g,25,{x:1})
  assert.ok(p.x>x,'No second work delay after the meter fills')
  assert.deepEqual(stock(g),{heal:[1,2,2,0,0],cook:[2,1,2,1,0],trap:[2,2,1,0,1]}[key])
 })
 test(key+' cancels on release or injury and restarts from zero',()=>{
  const g=scene()
  g.action(key)
  frames(g,framesNeeded-1)
  g.cancelHold()
  frames(g,2)
  assert.deepEqual(stock(g),initial)
  assert.equal(g.p.hp,40)
  g.action(key)
  assert.equal(g.holding.progress,0)
  g.spawn('walker',g.p.x,g.p.z+1).windup=.05
  frames(g,6)
  assert.equal(g.holding,null)
  assert.equal(g.p.vaccine,0)
  // Isolate this interruption from a second, fatal bite.
  g.enemies.length=0
  frames(g,framesNeeded)
  assert.equal(g.p.hp,5)
  assert.deepEqual(stock(g),initial)
 })
}
test('dying fire cancels cooking before it can spend food',()=>{
 const g=scene()
 g.fire=1.9
 g.action('cook')
 frames(g,115)
 assert.ok(!g.holding&&!g.fire)
 frames(g,30)
 assert.deepEqual(stock(g),initial)
 assert.equal(g.p.hp,40)
})
test('a new day cannot inherit a half-charged tool or refund unspent materials',()=>{
 for(const key of Object.keys(actions)){
  const g=scene()
  g.t=179.75
  g.action(key)
  frames(g,18)
  assert.equal(g.result,'win')
  assert.equal(g.holding,null)
  const next=start([],502,undefined,null,undefined,g)
  assert.deepEqual(stock(next),initial)
  assert.equal(next.holding,null)
 }
})
