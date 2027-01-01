// node --test dev/satiety.cjs
'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {start}=require('../simulation.js')
const dt=1/60
function scene(food,stamina=100){
 const g=start([],502)
 Object.assign(g.p,{food,stamina})
 return g
}
function near(actual,expected){
 assert.ok(Math.abs(actual-expected)<1e-7,`Expected ${expected}, got ${actual}`)
}
for(const [action,base] of [['dodge',21],['attack',10],['sprint',14]]){
 test(action+' costs progressively less from empty to full',()=>{
  let previous=Infinity
  for(const food of [0,1,25,49.9,50,50.1,75,99,100]){
   const g=scene(food)
   if(action==='sprint')g.tick(dt,{sprint:true,x:1})
   else g.action(action)
   const spent=(100-g.p.stamina)/(action==='sprint'?dt:1)
   assert.ok(spent<previous)
   near(base/spent,.5+g.p.food/100)
   previous=spent
  }
 })
 if(action!=='sprint')test(action+' checks the adjusted cost before committing',()=>{
  for(const [food,efficiency] of [[0,.5],[50,1],[100,1.5]]){
   const cost=base/efficiency
   const blocked=scene(food,cost-.01),ready=scene(food,cost+.01)
   blocked.action(action)
   ready.action(action)
   near(blocked.p.stamina,cost-.01)
   near(ready.p.stamina,.01)
   const pose=action==='dodge'?'roll':'swing'
   assert.ok(!blocked.p[pose]&&ready.p[pose]>0)
  }
 })
}
test('holding sprint from spawn food exhausts after about 8.8s and resumes after about 1.5s away from fire',()=>{
 const g=start([],502)
 assert.equal(g.p.food,78)
 g.fire=0
 // Leave a full straight lane outside camp and isolate stamina from bites.
 Object.assign(g.p,{x:-28,z:-16,inv:15})
 let sprint=0,recovery=0
 for(let i=0;i<12/dt;i++){
  g.tick(dt,{x:1,sprint:true})
  if(!g.p.sprinting)recovery+=dt
  else if(recovery)break
  else sprint+=dt
 }
 assert.ok(sprint>=8.6&&sprint<=9,'Initial sprint lasted '+sprint+'s')
 assert.ok(recovery>=1.35&&recovery<=1.65,'Recovery lasted '+recovery+'s')
 assert.ok(g.p.sprinting&&g.p.speed>4,'Holding sprint must resume running automatically')
})
test('satiety improves recovery continuously, doubled by a lit fire',()=>{
 let previous=0
 for(const food of [0,25,50,75,100]){
  const away=scene(food,10),warm=scene(food,10)
  away.fire=0
  away.tick(dt)
  warm.tick(dt)
  const rate=(away.p.stamina-10)/dt
  assert.ok(rate>previous)
  near(rate,18*(.5+away.p.food/100))
  near((warm.p.stamina-10)/dt,rate*2)
  previous=rate
 }
})
test('a freshly cooked meal can make a dodge affordable immediately',()=>{
 const g=scene(10)
 g.p.meal=1
 g.p.stamina=24
 g.action('dodge')
 assert.ok(!g.p.roll)
 g.action('cook')
 for(let i=0;i<120;i++)g.tick(dt)
 assert.equal(g.meals,1)
 g.p.stamina=24
 g.action('dodge')
 assert.ok(g.p.roll>0&&g.p.stamina>0)
})
test('a full camper can dodge six times on the stamina budget of four standard dodges',()=>{
 for(const [food,count] of [[0,2],[50,4],[100,6]]){
  const g=scene(food,84)
  for(let i=0;i<count;i++){
   g.action('dodge')
   assert.ok(g.p.roll>0)
   // Hold satiety constant and exclude recovery time from this comparison.
   g.p.roll=g.p.rollCd=0
  }
  near(g.p.stamina,0)
  g.action('dodge')
  assert.equal(g.p.roll,0)
 }
})
