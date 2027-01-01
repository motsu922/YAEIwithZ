// node dev/stride.cjs
'use strict'
const assert=require('node:assert/strict'),{test}=require('node:test')
const {start}=require('../simulation.js'),sample=require('../view.js')
const dt=1/60
test('a reversing stick and a late frame cannot rotate the body by half a turn',()=>{
 const p={x:0,y:0,z:0,a:Math.PI,hp:100},pose={a:0}
 sample(pose,p,1,5*dt,false)
 assert.ok(pose.a>0&&pose.a<.65)
 for(let i=0;i<25;i++)sample(pose,p,1,dt,false)
 assert.ok(Math.abs(pose.a-p.a)<.01)
})
test('a slow frame does not skip mid-stride and the rig catches up gradually',()=>{
 const T=require('../assets/three.min.js')
 global.window={THREE:T}
 require('../actors.js')
 for(const speed of [3.85,6.35]){
  const actors=[0,1].map(()=>window.ZActors.create('player',19))
  const foot=actors.map(a=>a.getObjectByName('foot1'))
  const pos=i=>foot[i].getWorldPosition(new T.Vector3())
  let time=0
  for(let n=0;n<36;n++){
   for(let frame=0;frame<62;frame++){
    time+=dt
    for(const a of actors)a.userData.animate({time,speed})
   }
   assert.ok(pos(0).distanceTo(pos(1))<.0001,'lost time must not accumulate')
   const from=pos(0)
   for(let i=0;i<5;i++)actors[1].userData.animate({time:time+=dt,speed})
   actors[0].userData.animate({time,speed})
   assert.ok(pos(0).distanceTo(from)<(speed<4?.11:.18),'boot jumped over a pose')
  }
  for(const a of actors)a.userData.dispose()
 }
})
test('camera travel depends on the path, not the display interval',()=>{
 for(const rate of [6,10]){
  let t=0,value=0
  const speed=3.85
  for(const ms of [13,20,17,16,12,22,33,0,8,17,92,12,14]){
   const next=t+ms/1000
   value=sample.followCamera(value,speed*t,speed*next,rate,ms/1000)
   assert(Math.abs(value-sample.followCamera(0,0,speed*next,rate,next))<1e-12)
   t=next
  }
 }
})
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
 for(let i=0;i<72;i++)g.tick(dt)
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
test('near misses receive limited assistance with each weapon, with tighter manual aim',()=>{
 function shot(gun,x,z,aim){
  const {g,p,events}=field()
  Object.assign(p,{arsenal:['axe',gun],shells:5,rounds:5})
  g.action('swap',gun)
  const e=g.spawn('walker',x,p.z+z)
  g.action('attack',aim)
  const center=events.find(e=>e.type==='shot'&&!e.silent)
  // Outer pellets can connect even without assistance. Inspect the central shot.
  if(center.a!==0)assert.ok(e.hp<e.max)
  return center.a!==0
 }
 for(const [gun,z,near,wide,manual,miss] of [
  ['pistol',10,1.09,1.18,.58,.65],
  ['shotgun',7,.52,.58,.51,.55],
  ['rifle',18,1.01,1.12,.76,.81]
 ]){
  assert(shot(gun,near,z,null),gun)
  assert(!shot(gun,wide,z,null),gun)
  assert(shot(gun,manual,z,0),gun)
  assert(!shot(gun,miss,z,0),gun)
  assert(!shot(gun,near,-z,0),gun)
 }
 assert(!shot('pistol',1.49,13.8,null),'Long-range assistance has a lateral limit')
 assert(!shot('rifle',.82,20,0),'Manual assistance never extends past 42 cm from the silhouette')
})
test('a deliberate direct shot takes precedence over a closer assisted target',()=>{
 for(const aim of [null,0]){
  const {g,p,events}=field()
  g.action('swap')
  const side=g.spawn('runner',.43,p.z+5.5),target=g.spawn('walker',0,p.z+8)
  g.action('attack',aim)
  assert.equal(side.hp,side.max);assert(target.dead)
  assert.equal(events.filter(e=>e.type==='hit').length,1)
 }
})
test('a near miss cannot bend toward a target obscured by solid cover',()=>{
 for(const aim of [null,0]){
  const {g,p,events}=field([{x:.29,z:13,r:.21}])
  g.action('swap')
  const target=g.spawn('walker',.58,p.z+10)
  g.action('attack',aim)
  assert.equal(target.hp,target.max)
  assert.equal(events.find(e=>e.type==='shot').a,0)
 }
})
