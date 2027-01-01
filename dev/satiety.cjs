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
for(const [action,base] of [['dodge',24],['attack',11],['sprint',16]]){
 test(action+' costs progressively less from empty to full',()=>{
  let previous=Infinity
  for(const food of [0,25,50,75,100]){
   const g=scene(food)
   if(action==='sprint')g.tick(dt,{sprint:true,x:1})
   else g.action(action)
   const spent=(100-g.p.stamina)/(action==='sprint'?dt:1)
   assert.ok(spent<previous)
   near(spent,base*(1.2-.004*g.p.food))
   previous=spent
  }
 })
 if(action!=='sprint')test(action+' checks the adjusted cost before committing',()=>{
  for(const [food,factor] of [[0,1.2],[100,.8]]){
   const cost=base*factor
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
test('satiety improves recovery continuously, doubled by a lit fire',()=>{
 let previous=0
 for(const food of [0,25,50,75,100]){
  const away=scene(food,10),warm=scene(food,10)
  away.fire=0
  away.tick(dt)
  warm.tick(dt)
  const rate=(away.p.stamina-10)/dt
  assert.ok(rate>previous)
  near(rate,11+.12*away.p.food)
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
