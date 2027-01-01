// node --test dev/forest-break.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const T=global.THREE=require('../assets/three.min.js')
global.window={}
global.ForestTrees=require('../trees.js')
const pen=new Proxy({}, {get:()=>()=>{}})
global.document={createElement:()=>({getContext:()=>pen})}
require('../landscape.js')

function forest(){
 const scene=new T.Scene()
 const land=window.ZLandscape.create(scene,()=>new T.Texture(),require('../terrain.js').make().zones)
 const meshes=scene.children[0].children
 const batches=meshes.filter(m=>m.isInstancedMesh)
 const ground=meshes.find(m=>m.geometry.type==='PlaneGeometry').geometry.attributes.color
 const chips=batches.pop()
 const center=(o,low=false)=>land.update(o.x,o.z,o.x+4,low?2:9,o.z+6,1)
 function visible(o){
  const parts=[],matrix=new T.Matrix4(),color=new T.Color()
  for(const m of batches){
   if(!m.visible)continue
   for(let i=0;i<m.count;i++){
    m.getMatrixAt(i,matrix)
    if(Math.abs(matrix.elements[12]-o.x)>.0001||Math.abs(matrix.elements[14]-o.z)>.0001)continue
    m.getColorAt(i,color)
    parts.push({id:m.id,pose:matrix.toArray(),color:color.toArray()})
   }
  }
  return parts
 }
 return {land,batches,ground,chips,visible,center}
}

test('all collisions have reproducible object ids and each log has one centre for its three hits',()=>{
 const {land}=forest()
 const second=forest()
 assert.deepEqual(second.land.obstacles,land.obstacles)
 const groups=new Map()
 for(const o of land.obstacles){
  assert.match(o.objectId,/^forest-\d+$/)
  assert.ok(['tree','log','rock'].includes(o.kind))
  assert.ok(o.height>0&&o.height<3&&Number.isFinite(o.x+o.z+o.r))
  if(!groups.has(o.objectId))groups.set(o.objectId,[])
  groups.get(o.objectId).push(o)
 }
 for(const parts of groups.values()){
  if(parts[0].kind==='log'){
   assert.equal(parts.length,3)
   for(const o of parts){
    assert.equal(o.kind,'log')
    assert.equal(o.objectX,parts[1].x)
    assert.equal(o.objectZ,parts[1].z)
   }
  }else assert.equal(parts.length,1)
 }
})

test('the real simulation shares HP between all three log contacts and restores the mesh on restart',()=>{
 const {start}=require('../simulation.js')
 const {land,center,visible}=forest()
 const g=start(land.obstacles)
 const log=g.breakables.find(o=>o.kind==='log')
 const contacts=g.solids.filter(o=>o.cover===log)
 assert.equal(contacts.length,3)
 center(log)
 const original=visible(log)
 assert.equal(original.length,1)
 // Stand behind the middle of the fallen trunk and draw a brute to the
 // opposite side. This is the normal melee damage and collision path.
 const dx=contacts[2].z-log.z,dz=log.x-contacts[2].x
 Object.assign(g.p,{x:log.x+1.24*dx,z:log.z+1.24*dz})
 const brute=g.spawn('brute',log.x-1.28*dx,log.z-1.28*dz)
 g.action('swap','pistol')
 g.action('attack',Math.atan2(dx,dz))
 for(let i=0;i<420&&log.hp;i++){
  g.enemies=[brute]
  g.tick(1/60)
  land.syncObjects(g.breakables,g.t)
 }
 assert.equal(log.hp,0)
 assert.ok(!g.solids.some(s=>s.objectId===log.objectId))
 g.result='win'
 const next=start(land.obstacles,71,undefined,null,undefined,g)
 land.syncObjects(next.breakables,0)
 assert.equal(visible(log).length,0)
 const fresh=start(land.obstacles)
 land.syncObjects(fresh.breakables,0)
 assert.deepEqual(visible(log),original)
})

test('walking updates compact ranges and preserves an exact GPU copy as slots turn over',()=>{
 const {land,batches,center}=forest()
 center({x:0,z:0})
 const mirrors=[]
 for(const mesh of batches)for(const a of [mesh.instanceMatrix,mesh.instanceColor]){
  mirrors.push({mesh,a,version:a.version,copy:a.array.slice()})
  a.clearUpdateRanges()
 }
 const full=mirrors.reduce((sum,m)=>sum+m.a.array.byteLength,0)
 let peak=0,total=0
 for(let i=1;i<=240;i++){
  const x=i*3.85/60,z=Math.sin(x*.4)*2
  land.update(x,z,x,11,z+10,i/60)
  let bytes=0
  for(const m of mirrors){
   const {mesh,a,copy}=m
   if(!mesh.visible)continue
   if(a.version!==m.version){
    const ranges=a.updateRanges.length?a.updateRanges:[{start:0,count:a.array.length}]
    for(const {start,count} of ranges){
     assert.ok(count>0&&start>=0&&start+count<=a.array.length)
     copy.set(a.array.subarray(start,start+count),start)
     bytes+=count*a.array.BYTES_PER_ELEMENT
    }
    a.clearUpdateRanges()
    m.version=a.version
   }
   const end=mesh.count*a.itemSize
   assert.deepEqual(copy.subarray(0,end),a.array.subarray(0,end))
  }
  peak=Math.max(peak,bytes)
  total+=bytes
 }
 assert.ok(total>0&&total<full*17,'Walking must not repeatedly rewrite the whole forest')
 assert.ok(peak<full*.25,'Avoid spikes on a single crossing')
})

for(const kind of ['tree','rock','log'])test(kind+' reacts, falls apart, stays absent across camera changes and resets exactly',()=>{
 const {land,center,batches,visible,chips,ground}=forest()
 const shape=land.obstacles.find(v=>v.kind===kind)
 const state={objectId:shape.objectId,x:shape.objectX??shape.x,z:shape.objectZ??shape.z,
   kind,max:100,hp:100,flash:0,broken:0}
 center(state)
 const initial=visible(state),base=ground.array.slice()
 assert.equal(initial.length,kind==='tree'?3:1)
 const versions=()=>batches.map(b=>b.instanceMatrix.version)
 const idle=versions()
 for(const m of batches){
  m.instanceMatrix.clearUpdateRanges()
  m.instanceColor.clearUpdateRanges()
 }
 for(let i=0;i<100;i++)land.syncObjects([state,{objectId:'other',hp:0,max:1,broken:1}],i/60)
 assert.deepEqual(versions(),idle,'No stationary or unrelated updates')
 state.hp=48;state.flash=.21
 land.syncObjects([state],2)
 const struck=visible(state)
 assert.notDeepEqual(struck[0].pose,initial[0].pose)
 assert.ok(struck[0].color[0]>initial[0].color[0])
 assert.equal(versions().filter((v,i)=>v!==idle[i]).length,initial.length)
 for(const m of batches.filter(b=>struck.some(p=>p.id===b.id))){
  assert.deepEqual(m.instanceMatrix.updateRanges.map(r=>r.count),[16])
  assert.deepEqual(m.instanceColor.updateRanges.map(r=>r.count),[3])
 }
 state.flash=0
 land.syncObjects([state],2.3)
 assert.ok(visible(state)[0].color[0]<initial[0].color[0])
 const damaged=versions()
 land.syncObjects([state],2.4)
 assert.deepEqual(versions(),damaged)
 state.hp=0;state.broken=.38
 land.syncObjects([state],3)
 assert.ok(chips.visible&&chips.count>0)
 assert.equal(visible(state).length,initial.length)
 assert.ok(visible(state).every(part=>part.pose.every(Number.isFinite)))
 state.broken=1.3
 land.syncObjects([state],4)
 assert.equal(visible(state).length,0)
 assert.ok(!chips.visible)
 assert.ok(ground.array.some((v,i)=>v>base[i]),'Baked ground shadow is removed')
 center({x:-state.x,z:-state.z})
 center(state,true)
 assert.equal(visible(state).length,0)
 land.syncObjects([],5)
 assert.deepEqual(visible(state),initial)
 assert.deepEqual(ground.array,base)
})
