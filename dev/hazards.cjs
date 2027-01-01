// node --test dev/hazards.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const terrain=require('../terrain.js')
const {start,dist}=require('../simulation.js')
const THREE=global.THREE=require('../assets/three.min.js')

test('page seeds randomize four distinct cliff zones while run seeds move the ground hazards',()=>{
 const a=terrain.make([],502),b=terrain.make([],502),c=terrain.make([],503)
 assert.deepEqual(a.cliffs,b.cliffs)
 assert.deepEqual(a.roots,b.roots)
 assert.notDeepEqual(a.cliffs,c.cliffs)
 const original=structuredClone(a.cliffs)
 start([],2027,undefined,null,a)
 assert.deepEqual(a.cliffs,original)
 assert.notDeepEqual(a.roots,b.roots)
 for(let seed=0;seed<100;seed++){
  const t=terrain.make([],seed)
  const game=start([],seed,undefined,null,t)
  assert.equal(t.cliffs.length,4)
  assert.ok(!t.nearCliff(game.fireplace.x,game.fireplace.z,6))
  assert.ok(!t.nearCliff(game.p.x,game.p.z,5))
  assert.ok(game.items.every(i=>!t.nearCliff(i.x,i.z,.4)))
  assert.equal(game.items.filter(i=>i.kind==='oil').length,7)
  assert.equal(game.items.filter(i=>i.kind==='cache').length,8)
  for(const cliff of t.cliffs){
   assert.equal(t.height(cliff.x,cliff.z+1),cliff.h)
   assert.equal(t.height(cliff.x,cliff.z+2.1),0)
   assert.equal(t.height(cliff.x,cliff.z-5),0)
  }
  for(const [i,o] of t.zones.entries()){
   assert.ok(Math.hypot(o.x,o.z)>o.r+6)
   assert.ok(t.zones.slice(i+1).every(other=>dist(o,other)>o.r+other.r))
  }
 }
})

test('the forest stays populated and each day adds one obstacle without moving learned hazards',()=>{
 global.window={}
 global.ForestTrees=require('../trees.js')
 const pen=new Proxy({}, {get:()=>()=>{}})
 global.document={createElement:()=>({getContext:()=>pen})}
 require('../landscape.js')
 const t=terrain.make([],931)
 const {obstacles}=window.ZLandscape.create(new THREE.Scene(),()=>new THREE.Texture(),t.zones)
 assert.ok(obstacles.length>80)
 const original=structuredClone(t.cliffs)
 let g,known=[]
 for(let day=1;day<=50;day++){
  g=start(obstacles,2027+day,undefined,null,t,g)
  assert.equal(g.day,day)
  assert.equal(t.roots.length,day+7)
  assert.deepEqual(t.cliffs,original)
  assert.deepEqual(t.roots.slice(0,known.length),known)
  assert.ok(!t.nearRoot(g.p.x,g.p.z,5))
  assert.ok(!t.nearRoot(g.fireplace.x,g.fireplace.z,6))
  for(const o of g.items)assert.ok(!t.nearRoot(o.x,o.z,.4),'Loot overlaps a hazard on day '+day)
  for(const [i,o] of t.roots.entries()){
   assert.ok(t.rootAt(o.x,o.z))
   assert.ok(!t.rootAt(o.x-.52*o.dz,o.z+.52*o.dx))
   assert.equal(t.height(o.x,o.z),0)
   assert.ok([...t.roots.slice(i+1),...obstacles,...t.zones].every(v=>dist(o,v)>=o.r+v.r))
  }
  known=structuredClone(t.roots)
  g.result='win'
 }
 const next=start(obstacles,2121,undefined,null,t,g)
 assert.equal(next.day,1)
 assert.equal(t.roots.length,8)
 assert.notDeepEqual(t.roots,known.slice(0,8))
})

test('imported furniture, barriers and placed traps stay clear of new hazards',()=>{
 const furniture=[{x:13,z:15,r:6},{x:-10,z:2,r:3}]
 const barrier={x:16,z:0,hx:4,hz:.13}
 const trap={x:0,z:-12,r:1.4}
 const t=terrain.make(furniture,985)
 for(const o of furniture)assert.ok(t.zones.every(z=>dist(z,o)>=z.r+o.r))
 t.populate(50,768,[],[barrier,trap])
 assert.equal(t.roots.length,57)
 for(const o of [...furniture,trap])assert.ok(!t.nearRoot(o.x,o.z,o.r))
 assert.ok(!t.nearRoot(barrier.x,barrier.z,Math.hypot(barrier.hx,barrier.hz)))
})

test('walking over either variant is safe, sprinting across it causes one injury',()=>{
 for(const kind of ['root','branch'])for(const sprint of [false,true]){
  const t=terrain.make(),g=start([],37,undefined,null,t)
  const o=t.roots.find(r=>r.kind===kind)
  Object.assign(g.p,{x:o.x-o.dz,z:o.z+o.dx})
  for(let i=0;i<30;i++)g.tick(1/60,{x:o.dz,z:-o.dx,sprint})
  assert.equal(g.p.hp,sprint?86:100)
  assert.equal(g.p.bleeding,sprint)
 }
})

test('wood and red outlines stay paired and reuse instance buffers for every run',()=>{
 const t=terrain.make(),scene=new THREE.Scene()
 const view=terrain.draw(scene,t,()=>new THREE.Texture())
 const meshes=scene.children.filter(o=>o.isInstancedMesh)
 assert.equal(meshes.length,3)
 assert.equal(view.rim.material.depthTest,true)
 assert.equal(view.rim.material.depthWrite,false)
 assert.equal(view.rim.material.uniforms,view.lights)
 const initial=meshes.map(m=>m.count),buffers=meshes.map(m=>m.instanceMatrix)
 const ids=scene.children.map(o=>o.id)
 for(const day of [50,1,20,50,1]){
  t.populate(day,1300+day)
  view.sync()
  assert.equal(view.rim.count,meshes[0].count+meshes[1].count)
  assert.deepEqual(scene.children.map(o=>o.id),ids)
  meshes.forEach((m,i)=>{
   assert.equal(m.instanceMatrix,buffers[i])
   assert.ok(m.count<=m.instanceMatrix.count)
   assert.ok(m.instanceMatrix.array.every(Number.isFinite))
   assert.ok(day===1?m.count===initial[i]:m.count>initial[i])
  })
 }
})
