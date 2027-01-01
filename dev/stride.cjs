// node dev/stride.cjs
'use strict'
const assert=require('node:assert/strict'),{test}=require('node:test')
const {start}=require('../simulation.js'),sample=require('../view.js')
const dt=1/60
const walk=(g,seconds)=>{for(let i=0;i<Math.round(seconds*60);i++)g.tick(dt,{x:1})}
function field(trees=[]){
 const events=[],g=start(trees,502,e=>events.push(e))
 Object.assign(g.p,{x:0,z:8,a:0})
 return {g,p:g.p,events}
}
test('camper follows fractional steps smoothly at irregular render intervals',()=>{
 const {g,p}=field(),pose={}
 let carry=0,elapsed=0
 sample(pose,p,1,0,true)
 for(const ms of [19,15,32,22,14,36,16,18,16,33,16,36,18,17,18,35]){
  carry+=ms/1000;elapsed+=ms/1000
  while(carry>=dt){g.tick(dt,{x:1});carry-=dt}
  sample(pose,p,carry/dt,ms/1000,false)
  assert(Math.abs(pose.x-3.85*(elapsed-dt))<1e-8)
  assert(pose.z===8&&pose.y===0)
  assert(pose.a>0&&pose.a<Math.PI/2)
  assert.equal(p.a,Math.PI/2)
 }
 pose.a=Math.PI-.03;p.a=-Math.PI+.03
 sample(pose,p,.5,dt,false)
 assert(pose.a>Math.PI-.03&&pose.a<Math.PI+.03,'Take shortest turn across ±pi')
 p.swing=.2;p.a=-1
 sample(pose,p,.5,dt,false)
 assert.equal(pose.a,p.a,'Attack direction stays responsive')
})
test('injury trails scale by distance and injury, stop after healing, never drain HP',()=>{
 function trail(hp){
  const {g,p,events}=field()
  p.hp=hp
  walk(g,2.5)
  assert.equal(p.hp,hp)
  return events.filter(e=>e.type==='drip').length
 }
 assert.equal(trail(100),0)
 assert(trail(95)>0&&trail(95)<trail(20))
 const {g,p,events}=field()
 p.hp=60
 walk(g,1)
 const before=events.filter(e=>e.type==='drip').length
 for(let i=0;i<80;i++)g.tick(dt)
 g.action('heal')
 assert.equal(p.hp,100)
 walk(g,1)
 assert.equal(events.filter(e=>e.type==='drip').length,before)
})
test('holding movement against an obstacle makes no footsteps or drops',()=>{
 const {g,p,events}=field([{x:1,z:8,r:.64}])
 p.hp=55;walk(g,2)
 assert.equal(p.speed,0);assert.equal(p.x,0)
 assert.equal(events.filter(e=>['drip','step'].includes(e.type)).length,0)
})
test('narrow assist helps near misses but keeps deliberate shots on target',()=>{
 function shot(gun,x,z,aim=null){
  const {g,p}=field()
  Object.assign(p,{arsenal:['axe',gun],shells:5,rounds:5})
  g.action('swap',gun)
  const e=g.spawn('walker',x,p.z+z)
  g.action('attack',aim)
  return e.hp<e.max
 }
 assert(shot('pistol',.88,10))
 assert(!shot('pistol',1.09,10))
 assert(shot('rifle',.83,18))
 assert(!shot('rifle',1.01,18))
 assert(shot('pistol',.44,10,0))
 assert(!shot('pistol',.55,10,0))
 const {g,p,events}=field()
 g.action('swap')
 const side=g.spawn('runner',.5,p.z+5.5),target=g.spawn('walker',0,p.z+8)
 g.action('attack')
 assert.equal(side.hp,side.max);assert(target.dead)
 assert.equal(events.filter(e=>e.type==='hit').length,1)
})
