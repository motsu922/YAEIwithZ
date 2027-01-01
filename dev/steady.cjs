'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,guns}=require('../simulation.js')
const dt=1/60
function run(g,n,input){for(let i=0;i<n;i++)g.tick(dt,input)}
function field(weapon='pistol',obstacles=[]){
 const events=[],g=start(obstacles,502,e=>events.push(e))
 Object.assign(g.p,{x:-10,z:-12,a:0,arsenal:['axe',weapon],rounds:4,shells:4})
 g.action('swap',weapon)
 const place=(x,z)=>{
  const e=g.spawn('walker',g.p.x+x,g.p.z+z)
  e.stun=20
  return e
 }
 return {g,p:g.p,place,events}
}
test('axe stays forward with a closer threat behind, with the same arc for the hit and effect',()=>{
 for(const a of [-Math.PI/2,0,Math.PI/2,Math.PI,Math.PI*.75]){
  const {g,p,place,events}=field('axe')
  p.a=a
  const at=(offset,d)=>place(d*Math.sin(a+offset),d*Math.cos(a+offset))
  const behind=at(Math.PI,1),side=at(Math.PI/2,1.2),left=at(-1,2),right=at(1,2)
  g.action('attack')
  assert.equal(p.a,a)
  assert.equal(events.find(e=>e.type==='swing').a,a)
  for(const target of [behind,side])assert.equal(target.hp,target.max)
  for(const target of [left,right])assert.ok(target.hp<target.max)
 }
})
test('first and repeated axe swings use the current stick, explicit aim wins, dead zone preserves facing',()=>{
 const {g,p,events}=field('axe')
 p.a=Math.PI/2
 run(g,1,{x:-1,z:0,attack:true})
 assert.equal(p.a,-Math.PI/2)
 run(g,31,{x:1,z:0,attack:true})
 assert.equal(p.a,Math.PI/2)
 run(g,30,{x:1,z:0,attack:true,aim:0})
 assert.equal(p.a,0)
 run(g,30,{x:-.04,z:0,attack:true})
 assert.equal(p.a,0)
 assert.deepEqual(events.filter(e=>e.type==='swing').map(e=>e.a),[-Math.PI/2,Math.PI/2,0,0])
})
test('a direct axe tap cannot be rotated by a target inside the swing',()=>{
 const {g,p,place,events}=field('axe')
 const e=place(1,1)
 g.action('attack',0)
 assert.equal(p.a,0)
 assert.equal(events.find(e=>e.type==='swing').a,0)
 assert.ok(e.hp<e.max)
})
test('slight frontal axe correction is symmetric, bounded and tapers at the cone edge',()=>{
 const rad=Math.PI/180
 for(const deg of [-23,-22.49,-13,-.3,0,.3,13,22.49,23]){
  const {g,p,place,events}=field('axe')
  const delta=deg*rad,target=place(2*Math.sin(delta),2*Math.cos(delta))
  g.action('attack')
  if(!deg||Math.abs(deg)>22.5)assert.equal(p.a,0)
  else{
   assert.equal(Math.sign(p.a),Math.sign(deg))
   assert.ok(Math.abs(p.a)<Math.min(6*rad,Math.abs(delta)))
   if(Math.abs(deg)>22)assert.ok(Math.abs(p.a)<.02*rad)
  }
  assert.equal(events.find(e=>e.type==='swing').a,p.a)
  assert.ok(target.hp<target.max)
 }
})
test('axe assist follows the latest stick across the angle seam and keeps the full sweep aligned',()=>{
 const {g,p,place,events}=field('axe')
 const rad=Math.PI/180,heading=178*rad
 const at=(deg,d)=>place(d*Math.sin(heading+deg*rad),d*Math.cos(heading+deg*rad))
 const main=at(12,2),nearer=at(-19,1.2),inside=at(78,2),outside=at(-73,2)
 run(g,1,{x:Math.sin(heading),z:Math.cos(heading),attack:true})
 assert.ok(p.a>Math.PI&&p.a-heading<6*rad)
 assert.equal(events.find(e=>e.type==='swing').a,p.a)
 for(const target of [main,nearer,inside])assert.ok(target.hp<target.max)
 assert.equal(outside.hp,outside.max)
})
test('axe assist ignores hidden, obstructed, dead, distant or explicitly aimed targets',()=>{
 for(const reason of ['hidden','cover','dead','far','manual','centered']){
  const {g,p,place}=field('axe',reason==='cover'?[{x:-9.8,z:-11,r:.3}]:[])
  const target=place(.4,reason==='far'?3:2)
  if(reason==='hidden')g.sight=()=>0
  if(reason==='dead')target.dead=.01
  if(reason==='centered')place(0,2.2)
  g.action('attack',reason==='manual'?0:null)
  assert.equal(p.a,0,reason)
  if(reason==='cover'||reason==='far')assert.equal(target.hp,target.max)
 }
})
for(const weapon of Object.keys(guns)){
 test(weapon+' fires along the new stick direction even before the next tick',()=>{
  const {g,p,place,events}=field(weapon)
  const right=place(3,0),left=place(-4,0)
  p.a=Math.PI/2
  g.noise=5
  run(g,15)
  assert.equal(p.focusId,right.id)
  g.action('attack',null,{x:-1,z:0})
  assert.equal(p.focusId,null)
  assert.equal(p.a,-Math.PI/2)
  run(g,12,{x:1,z:0})
  const shots=events.filter(e=>e.type==='shot'&&!e.silent)
  assert.deepEqual(shots.map(e=>e.a),Array(guns[weapon].burst||1).fill(-Math.PI/2))
  assert.ok(left.hp<left.max)
  assert.equal(right.hp,right.max)
 })
 test(weapon+' rechecks the stick for each trigger, preserving exact manual aim and the dead zone',()=>{
  const {g,p,events}=field(weapon)
  g.noise=5
  p.a=Math.PI/2
  for(const input of [{x:-1},{x:1},{x:1,aim:0,look:0},{x:-.04}]){
   run(g,1,{attack:true,...input})
   // Keep holding until the next trigger becomes available, then reverse.
   for(let i=0;i<60&&p.cool>dt;i++)run(g,1,{attack:true,...input})
  }
  const shots=events.filter(e=>e.type==='shot'&&!e.silent)
  assert.deepEqual(shots.map(e=>e.a),[-Math.PI/2,Math.PI/2,0,0]
   .flatMap(a=>Array(guns[weapon].burst||1).fill(a)))
 })
 test(weapon+' aligns the gun and the central shot after a small correction',()=>{
  const {g,p,events,place}=field(weapon)
  place(.41,7)
  g.action('attack')
  const center=events.find(e=>e.type==='shot'&&!e.silent)
  assert.ok(center.a>0&&center.a<guns[weapon].assist)
  assert.equal(p.a,center.a)
 })
 test(weapon+' tracks the closest visible enemy even behind, then fires only at the new lock',()=>{
  const {g,p,place,events}=field(weapon)
  const far=place(0,4)
  run(g,14)
  assert.ok(p.onTarget&&p.focusId===far.id)
  const close=place(0,-3.95)
  run(g,1)
  assert.equal(p.focusId,close.id)
  assert.ok(!p.onTarget&&Math.abs(p.a)<=1.25*dt+1e-7)
  run(g,180)
  assert.ok(p.onTarget&&p.focusId===close.id)
  assert.ok(!events.some(e=>e.type==='shot'))
  g.noise=1
  g.action('attack')
  assert.ok(close.dead)
  assert.equal(far.hp,far.max)
 })
 test(weapon+' eases onto a visible target, waits for fire input and stops after a kill',()=>{
  const {g,p,place,events}=field(weapon)
  const e=place(4,0),ammo=guns[weapon].ammo,before=p[ammo]
  run(g,11)
  assert.equal(p.focusId,null)
  assert.equal(p.a,0)
  for(let i=0;i<110;i++){
   const a=p.a
   run(g,1)
   assert.equal(p.focusId,e.id)
   assert.ok(p.a>=a&&p.a-a<=1.25*dt+1e-7)
   if(i<45)assert.equal(p.onTarget,false)
  }
  assert.ok(p.onTarget&&Math.abs(p.a-Math.PI/2)<.008)
  assert.equal(p[ammo],before)
  assert.ok(!events.some(o=>o.type==='shot'))
  g.noise=1 // Don't introduce another target via the gunshot reinforcement wave.
  g.action('attack')
  assert.ok(e.dead)
  assert.equal(p[ammo],before-1)
  run(g,1)
  assert.equal(p.focusId,null)
  assert.equal(p.onTarget,false)
 })
}
test('slight manual input, movement, first aid, dodging and weapon changes release the target',()=>{
 const {g,p,place}=field()
 const target=place(0,6)
 run(g,20)
 assert.ok(p.onTarget)
 run(g,1,{look:-1.3})
 assert.equal(p.a,-1.3)
 assert.equal(p.focusId,null)
 run(g,20,{aim:0})
 assert.equal(p.focusId,null)
 run(g,20)
 assert.equal(p.focusId,target.id)
 run(g,1,{x:-.1})
 assert.equal(p.focusId,null)
 run(g,20)
 assert.equal(p.focusId,target.id)
 p.hp=40
 g.action('heal')
 run(g,25)
 assert.equal(p.focusId,null)
 g.cancelHold()
 run(g,20)
 assert.equal(p.focusId,target.id)
 g.action('dodge',0)
 run(g,1)
 assert.equal(p.focusId,null)
 run(g,50)
 assert.equal(p.focusId,target.id)
 g.action('swap','axe')
 run(g,25)
 assert.equal(p.focusId,null)
})
test('no lock through cover, outside the frame, beyond weapon range or in darkness',()=>{
 const {g,p,place}=field('pistol',[{x:-10,z:-8,r:.6}])
 place(0,6);place(-15,0)
 const visible=place(7,0)
 run(g,24,{onScreen:e=>e!==visible})
 assert.equal(p.focusId,null)
 run(g,1)
 assert.equal(p.focusId,visible.id)
 g.t=85;g.rush=true
 run(g,4)
 assert.equal(p.focusId,null)
 g.action('lantern')
 run(g,4)
 assert.equal(p.focusId,visible.id)
 p.oil=dt/2
 run(g,1)
 assert.equal(p.focusId,null)
})
test('shortest turn across the angle seam, with immediate handoff as distances cross',()=>{
 const {g,p,place}=field()
 p.a=Math.PI-.18
 const a=place(-.3,-6),b=place(1.5,-7)
 run(g,15)
 assert.equal(p.focusId,a.id)
 assert.ok(p.a>Math.PI-.18)
 b.z=p.z-5.8
 run(g,1)
 assert.equal(p.focusId,b.id)
 assert.equal(p.onTarget,false)
 b.z=p.z-6.1
 run(g,1)
 assert.equal(p.focusId,a.id)
 run(g,24)
 assert.ok(p.onTarget)
 a.dead=.001
 run(g,1)
 assert.equal(p.focusId,b.id)
 assert.equal(p.onTarget,false)
})

test('equal distances keep the current lock regardless of spawn order, even with a blocked closer target',()=>{
 const {g,p,place}=field('pistol',[{x:-10,z:-10,r:.5}])
 place(0,3)
 const a=place(5,0),b=place(-4,0)
 run(g,14)
 assert.equal(p.focusId,b.id)
 b.x=p.x-5
 run(g,2)
 assert.equal(p.focusId,b.id)
 run(g,1,{onScreen:e=>e!==b})
 assert.equal(p.focusId,a.id)
 run(g,2)
 assert.equal(p.focusId,a.id)
})

test('trigger assist respects the lock even when a more distant walker is exactly under the muzzle',()=>{
 const {g,p,place,events}=field()
 const far=place(0,10),near=place(.7,8)
 run(g,12)
 assert.equal(p.focusId,near.id)
 g.action('attack')
 assert.ok(near.dead)
 assert.equal(far.hp,far.max)
 assert.ok(events.find(e=>e.type==='shot').a>0)
})

test('one shotgun shell covers 30 degrees, retains the central cluster and respects cover',()=>{
 const {g,p,events,place}=field('shotgun')
 const sides=[-1,1].map(s=>place(s*1.96,7))
 const center=place(0,4)
 const outside=place(2.5,7)
 g.action('attack',0)
 const shots=events.filter(o=>o.type==='shot')
 assert.equal(p.shells,3)
 assert.equal(shots.length,7)
 assert.equal(shots.filter(o=>!o.silent).length,1)
 assert.ok(Math.abs((shots[6].a-shots[0].a)*180/Math.PI-30)<1e-7)
 assert.deepEqual(shots.slice(2,5).map(o=>o.a),[-.07,0,.07])
 assert.equal(center.max-center.hp,3*guns.shotgun.damage)
 assert.ok(sides.every(e=>e.hp===e.max-guns.shotgun.damage))
 assert.equal(outside.hp,outside.max)
 const blocked=field('shotgun',[{x:-9.12,z:-8.7,r:.3}])
 const hidden=blocked.place(1.96,7)
 blocked.g.action('attack',0)
 assert.equal(hidden.hp,hidden.max)
})
