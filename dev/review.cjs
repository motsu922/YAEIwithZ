// node --test dev/review.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,DAY}=require('../simulation.js')
const dt=1/60
function frames(g,n){for(let i=0;i<n;i++)g.tick(dt)}
function bite(g){
 g.spawn('walker',g.p.x+1,g.p.z).windup=.001
 g.tick(dt)
 assert.equal(g.result,'lose')
 return g.tip
}
function swarm(){
 const g=start()
 g.spawn('walker',g.p.x-1,g.p.z+2)
 g.spawn('walker',g.p.x+1,g.p.z+2)
 return g
}
test('a hungry night reports the HUD value and a completed meal changes the advice',()=>{
 const hungry=start()
 hungry.p.food=27.2
 assert.deepEqual(bite(hungry),{key:'tipMeal',value:28})
 const fed=start()
 Object.assign(fed.p,{food:12,meal:1})
 fed.action('cook');frames(fed,120)
 assert.equal(fed.meals,1)
 assert.equal(bite(fed).key,'tipBite')
})
test('a close group takes priority over hunger, but not dead or distant enemies',()=>{
 const g=swarm()
 g.p.food=10
 g.spawn('walker',2,6).dead=.5
 g.spawn('walker',7,6)
 assert.deepEqual(bite(g),{key:'tipGrenade',value:3})
})
test('a spent grenade is not suggested and a remaining flashbang is',()=>{
 const g=swarm()
 g.p.grenade=0;g.p.flashbang=1
 assert.deepEqual(bite(g),{key:'tipFlash',value:3})
 const empty=swarm()
 empty.p.grenade=0
 assert.equal(bite(empty).key,'tipBite')
})
test('a grenade cannot reach a group behind the tent',()=>{
 for(const flash of [0,1]){
  const g=start()
  g.p.flashbang=flash
  g.p.z=2
  g.spawn('walker',-.6,-2)
  g.spawn('walker',.6,-2)
  assert.equal(bite(g).key,flash?'tipFlash':'tipBite')
 }
})
test('trap advice requires a chance to prepare, unused wood and no traps',()=>{
 const g=start()
 g.t=16
 assert.equal(bite(g).key,'tipTrap')
 const empty=start()
 empty.t=16;empty.p.wood=0
 assert.equal(bite(empty).key,'tipBite')
 const built=start()
 built.p.wood=2;built.action('trap');frames(built,192)
 assert.equal(built.made,1)
 built.traps=[];built.t=16
 assert.equal(bite(built).key,'tipBite')
})
test('even a destroyed inherited trap counts, while the previous loss never carries over',()=>{
 const night=start()
 night.p.wood=2;night.action('trap');frames(night,192)
 night.t=DAY;night.tick(dt)
 assert.equal(night.result,'win')
 assert.equal(night.tip,undefined)
 const next=start([],502,undefined,null,undefined,night)
 assert.equal(next.traps.length,1)
 next.traps=[];next.t=16
 assert.equal(bite(next).key,'tipBite')
 const fresh=start([],502,undefined,null,undefined,next)
 assert.equal(fresh.tip,undefined)
 fresh.t=16
 assert.equal(bite(fresh).key,'tipTrap')
})
test('the lethal hit remembers interrupted work even after it is cancelled',()=>{
 const g=swarm()
 g.p.meal=1;g.action('cook')
 assert.equal(bite(g).key,'tipWork')
 assert.equal(g.holding,null)
 assert.equal(g.meals,0)
})
test('failed dodge, depleted stamina and dodge cooldown are different observations',()=>{
 const g=start()
 g.p.stamina=0;g.action('dodge')
 assert.equal(bite(g).key,'tipDodge')
 const tired=start()
 tired.p.stamina=0
 assert.equal(bite(tired).key,'tipRest')
 const cooldown=start()
 cooldown.p.stamina=0;cooldown.p.rollCd=.1;cooldown.action('dodge')
 assert.equal(bite(cooldown).key,'tipRest')
})
test('a recovered or stale missed dodge cannot explain a later bite',()=>{
 for(const succeeded of [true,false]){
  const g=start()
  g.p.stamina=0;g.action('dodge')
  if(succeeded){frames(g,50);g.action('dodge',0);assert.ok(g.p.roll);frames(g,45)}
  else frames(g,125)
  assert.equal(bite(g).key,'tipBite')
 }
})
test('falls and trips override generic food and combat tips',()=>{
 const g=swarm()
 Object.assign(g.p,{hp:1,dropFrom:4,y:.01,vy:-2,food:3})
 g.tick(dt)
 assert.equal(g.tip.key,'tipFall')
 const trip=start([],502,undefined,null,{height:()=>0,rootAt:()=>true})
 Object.assign(trip.p,{hp:1,food:2})
 trip.tick(dt,{sprint:true,x:1})
 assert.equal(trip.tip.key,'tipTrip')
})
test('vaccine protection never creates an early tip',()=>{
 const g=start()
 g.p.vaccine=1
 g.spawn('runner',g.p.x+1,g.p.z).windup=.001
 g.tick(dt)
 assert.equal(g.p.vaccine,0)
 assert.equal(g.tip,undefined)
})
