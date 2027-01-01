// node --test dev/hearing.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,dist}=require('../simulation.js')
const dt=1/60
function field(trees=[]){
 const g=start(trees)
 Object.assign(g.p,{x:-12,z:-10})
 return g
}
function tick(g,n,input){
 for(let i=0;i<n;i++)g.tick(dt,input)
}
function listen(g,d){
 const e=g.spawn('walker',g.p.x+d,g.p.z)
 e.cool=.5 // Hold the test positions through the first footfall.
 return e
}

test('footfall reach is 6 m while walking and 14 m when sprinting, with no audio or renderer',()=>{
 for(const sprint of [false,true]){
  const g=field()
  const listeners=[5.8,6.2,13.8,14.2].map(d=>listen(g,d))
  tick(g,13,{z:-1,sprint})
  assert.deepEqual(listeners.map(e=>e.heard?.kind??null),sprint?
   ['sprint','sprint','sprint',null]:['walk',null,null,null])
  assert.ok(listeners[0].heard.z<-10)
  assert.notEqual(listeners[0].heard.z,g.p.z,'Hearing must sample contacts, not every frame')
 }
})

test('blocked movement, standing still and crafting produce no false footfalls',()=>{
 const g=field([{x:-11,z:-10,r:.64}])
 const e=listen(g,7)
 tick(g,60,{x:1,sprint:true})
 assert.equal(g.p.x,-12)
 assert.equal(e.heard,null)
 tick(g,30)
 g.action('trap')
 assert.equal(g.holding?.key,'trap')
 tick(g,60,{z:-1,sprint:true})
 assert.equal(g.p.z,-10)
 assert.equal(e.heard,null)
})

test('gunshots update living listeners within 28 m, including shots during the reinforcement cooldown',()=>{
 for(const weapon of ['pistol','shotgun','rifle']){
  const g=field(),p=g.p
  Object.assign(p,{arsenal:['axe',weapon],shells:4,rounds:4})
  const near=listen(g,27.9),outside=listen(g,28.1),dead=listen(g,22)
  dead.dead=.01
  g.action('swap',weapon)
  g.action('attack',Math.PI)
  assert.equal(near.heard.kind,'gun')
  assert.equal(near.heard.z,-10)
  assert.equal(dead.heard,null)
  assert.equal(outside.heard,null)
  assert.ok(g.noise>0)
  const remembered=near.heard
  tick(g,58)
  p.z=-10.5
  const count=g.enemies.length
  g.action('attack',Math.PI)
  assert.equal(g.enemies.length,count)
  assert.equal(near.heard.z,-10.5)
  assert.equal(remembered.z,-10)
  assert.ok(near.heard.at>remembered.at)
 }
 const g=field(),listener=listen(g,10)
 g.action('swap');g.p.ammo=0
 g.action('attack',0)
 assert.equal(listener.heard,null,'An empty chamber makes no gunshot')
})

test('walking away quietly leaves the listener searching at the muzzle report, then returning to camp',()=>{
 const g=field()
 const e=g.spawn('walker',-4,-10)
 g.action('swap')
 g.action('attack',Math.PI)
 const origin=e.heard
 for(let i=0;i<330;i++){
  // Isolate the existing listener from the gunshot reinforcement and first wave.
  g.enemies=[e]
  g.tick(dt,i<190?{z:-1}:{})
 }
 assert.equal(e.heard,null)
 assert.ok(e.search&&dist(e,origin)<.5&&dist(g.p,e)>10)
 const before=dist(e,g.fireplace)
 tick(g,130)
 assert.ok(!e.search&&dist(e,g.fireplace)<before)
 assert.ok(Math.cos(e.a)>0,'The fire is at positive z, the concealed survivor at negative z')
})

test('a sprint redirects an existing walker while normal footsteps from the same range go unheard',()=>{
 for(const sprint of [false,true]){
  const g=field(),e=g.spawn('walker',-3,-10)
  tick(g,20,{z:-1,sprint})
  if(sprint)assert.ok(e.heard&&Math.sin(e.a)<-.9&&e.x<-3)
  else assert.ok(!e.heard&&Math.cos(e.a)>.9&&e.z>-10)
 }
})

test('a listener attacks an intervening wall and cannot bite through it',()=>{
 const plan={spawn:{x:-7,z:-10},tent:{x:14,z:8,r:1.57},fire:{x:10,z:8,r:.56},
  barriers:[{barrierId:1,x:0,z:-10,w:.2,d:6,height:1.2,a:0,kind:'wall'}]}
 const g=start([],502,undefined,plan)
 const e=g.spawn('walker',2,-10)
 g.action('swap')
 g.action('attack',Math.PI)
 assert.equal(e.heard.kind,'gun')
 tick(g,120)
 assert.ok(e.x>0&&g.barriers[0].hp<g.barriers[0].max)
 assert.equal(g.p.hp,100)
})

test('an established blood trail keeps priority over distant noise. Sight still wins up close',()=>{
 const g=field(),p=g.p
 p.hp=50
 tick(g,1,{x:1})
 tick(g,22)
 const mark=g.trail[0]
 const e=g.spawn('walker',mark.x+2,mark.z)
 p.x-=6
 tick(g,1)
 assert.equal(e.mark,mark)
 g.action('swap')
 g.action('attack',Math.PI)
 tick(g,4)
 assert.ok(e.tracking&&e.mark===mark&&e.heard.kind==='gun')
 Object.assign(p,{x:e.x,z:e.z+3})
 tick(g,1)
 assert.ok(!e.tracking&&Math.cos(e.a)>.99)
})
