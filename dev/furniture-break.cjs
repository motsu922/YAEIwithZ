// node --test dev/furniture-break.cjs
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
global.THREE=require('../assets/three.min.js')
global.window={}
require('../ported-camp.js')
const {plan,create}=window.ZCampImport

const save={layout:[
 {type:'table',x:-4,z:5,paint:'white'},
 {type:'cottage',x:5,z:-4,cw:6,cd:4,r:1},
 {type:'tarp',x:-6,z:-5},
 {type:'custom',x:-3,z:2,role:'chair',blocks:[[0,0,0],[0,1,0],[0,2,0]]},
 {type:'table',x:7,z:5,paint:'black'},
 {type:'deck',x:-4,z:5},
 {type:'fence',x:3,z:6},
 {type:'wall',x:1,z:6},
 {type:'custom',x:-1,z:6,title:'石の壁',blocks:[[0,0,0],[1,0,0],[2,0,0]]}
]}
function frozen(x){
 if(x&&typeof x==='object'){
  Object.freeze(x)
  Object.values(x).forEach(frozen)
 }
 return x
}
frozen(save)
function state(p,item,hp,broken=0,flash=0){
 const circle=p.obstacles.find(o=>o.objectId===item.objectId)
 return frozen({objectId:item.objectId,kind:circle.kind,x:item.x,z:item.z,height:circle.height,
  hp,max:circle.durability,broken,flash})
}
test('One ID per solid item, even for rotated rooms, independent of defense IDs',()=>{
 const p=plan(save)
 assert.deepEqual(p,plan(save))
 const items=p.items.filter(o=>o.objectId)
 assert.equal(items.length,5)
 assert.equal(new Set(items.map(o=>o.objectId)).size,5)
 assert.equal(p.items.find(i=>i.type==='deck').objectId,undefined)
 assert.equal(p.barriers.length,3)
 assert.deepEqual(p.barriers.map(b=>b.kind),['fence','wall','fence'])
 for(const o of p.obstacles){
  if(o.barrierId){assert.equal(o.objectId,undefined);continue}
  const item=items.find(i=>i.objectId===o.objectId)
  assert.ok(item&&item.height===undefined&&!item.barrierId)
  assert.equal(o.kind,'furniture')
  assert.deepEqual([o.objectX,o.objectZ],[item.x,item.z])
  assert.equal(o.durability,({table:40,tarp:60,cottage:100,custom:40})[item.type])
  assert.ok(o.height>0&&Number.isFinite(o.height))
 }
 for(const i of items)assert.ok(p.obstacles.some(o=>o.objectId===i.objectId))
 const circles=p.obstacles.filter(o=>o.objectId===items[1].objectId)
 assert.ok(circles.length>15&&circles.every(o=>o.height===circles[0].height))
 assert.equal(p.obstacles.filter(o=>o.objectId===items[2].objectId).length,4)
})

test('Flash, damage, collapse and exact restoration share opaque and roof batches',t=>{
 const p=frozen(plan(save)),root=create(p),sync=root.userData.syncObjects
 t.after(()=>root.userData.dispose())
 assert.equal(root.children.length,3,'Furniture and roofs stay batched alongside a separate wall group')
 const attrs=root.children.map(mesh=>mesh.geometry.attributes)
 const [solid,roof,wall]=attrs
 assert.equal(root.children[1].material.transparent,true)
 const baseline=attrs.map(a=>({xyz:a.position.array.slice(),rgb:a.color.array.slice()}))
 const initial=attrs.map(a=>a.position.version)
 const house=p.items.find(o=>o.type==='cottage')
 const intact=state(p,house,100)
 const unrelated={...intact,kind:'tree',hp:0,broken:1}
 sync([unrelated,intact])
 assert.deepEqual(attrs.map(a=>a.position.version),initial,'No per-frame upload of undamaged geometry')
 sync([state(p,house,80,0,.24)],.1)
 const spans=[]
 for(const [j,a] of [solid,roof].entries()){
  const {xyz,rgb}=baseline[j]
  assert.equal(a.position.updateRanges.length,1)
  const {start,count}=a.position.updateRanges[0]
  assert.ok((j?start===0:start>0)&&count>0&&start+count<xyz.length)
  const end=start+count
  spans.push([start,end])
  assert.notDeepEqual(a.position.array.subarray(start,end),xyz.subarray(start,end))
  assert.ok(a.color.array[start]>rgb[start])
 }
 assert.equal(wall.position.version,initial[2])
 sync([state(p,house,80)],1)
 const versions=attrs.map(a=>a.position.version)
 const damage=solid.position.array.slice()
 assert.ok(solid.color.array[spans[0][0]]<baseline[0].rgb[spans[0][0]])
 sync([state(p,house,80)],2)
 assert.deepEqual(attrs.map(a=>a.position.version),versions,'Settled damage needs no further upload')
 sync([state(p,house,0,.35)],3)
 assert.notDeepEqual(solid.position.array,damage)
 sync([state(p,house,0,1)],4)
 for(const [j,a] of [solid,roof].entries()){
  const [start,end]=spans[j],pos=a.position.array,orig=baseline[j].xyz
  assert.ok(pos.subarray(start,end).every(v=>v===0))
  assert.deepEqual(pos.subarray(0,start),orig.subarray(0,start))
  assert.deepEqual(pos.subarray(end),orig.subarray(end))
 }
 sync([intact],5)
 attrs.forEach((a,i)=>{
  assert.deepEqual(a.position.array,baseline[i].xyz)
  assert.deepEqual(a.color.array,baseline[i].rgb)
 })
})

test('Repeated furniture can break independently while the YAEI layout and a second run stay pristine',t=>{
 const p=frozen(plan(save)),a=create(p),b=create(p)
 t.after(()=>{a.userData.dispose();b.userData.dispose()})
 const tables=p.items.filter(i=>i.type==='table')
 const attr=a.children[0].geometry.attributes.position
 const original=b.children[0].geometry.attributes.position.array
 const xyz=original.slice()
 a.userData.syncObjects([state(p,tables[0],0,2),state(p,tables[1],40)])
 const first=attr.updateRanges[0]
 assert.equal(first.start,0)
 assert.deepEqual(attr.array.subarray(first.count),xyz.subarray(first.count))
 assert.ok(attr.array.subarray(0,first.count).every(v=>!v))
 assert.deepEqual(original,xyz)
 a.userData.syncObjects([state(p,tables[0],40),state(p,tables[1],0,2)])
 assert.deepEqual(attr.array.subarray(0,first.count),xyz.subarray(0,first.count))
 assert.notDeepEqual(attr.array,xyz)
 a.userData.syncObjects([])
 assert.deepEqual(attr.array,xyz)
 assert.deepEqual(p,plan(save))
 assert.ok(save.layout.every(i=>!('objectId' in i)))
})

test('A walker breaks a whole imported table in two hits. Only a fresh run restores it',t=>{
 const {start,DAY}=require('../simulation.js')
 const p=frozen(plan({layout:[{type:'table',x:0,z:0},{type:'fire',x:0,z:4},{type:'shelter',x:8,z:2}]}))
 const root=create(p),attr=root.children[0].geometry.attributes.position
 t.after(()=>root.userData.dispose())
 const initial=attr.array.slice(),events=[]
 const game=prior=>start([],502,e=>events.push(e),p,undefined,prior)
 const g=game(),table=g.breakables.find(b=>b.kind==='furniture')
 const discs=s=>s.solids.filter(o=>o.objectId===table.objectId)
 const step=()=>{
  g.tick(1/60)
  root.userData.syncObjects(g.breakables,g.t)
 }
 assert.equal(table.max,40)
 assert.equal(discs(g).length,2)
 assert.ok(discs(g).every(o=>o.cover===table))
 Object.assign(g.p,{x:0,z:2.5})
 g.spawn('walker',0,-.95)
 for(let n=0;n<80&&table.hp===40;n++)step()
 assert.equal(table.hp,20)
 assert.ok(table.flash>0)
 assert.notDeepEqual(attr.array,initial)
 assert.equal(discs(g).length,2)
 for(let n=0;n<150&&table.hp>0;n++)step()
 assert.equal(table.hp,0)
 assert.equal(discs(g).length,0)
 assert.equal(events.filter(e=>e.type==='breach'&&e.objectId===table.objectId).length,1)
 for(let n=0;n<45;n++)step()
 assert.ok(attr.array.every(v=>v===0))
 assert.equal(attr.updateRanges.length,1,'A culled object queues at most one upload per range')
 g.t=DAY
 step()
 assert.equal(g.result,'win')
 const next=game(g)
 assert.equal(discs(next).length,0)
 root.userData.syncObjects(next.breakables,0)
 assert.ok(attr.array.every(v=>v===0))
 const fresh=game()
 assert.equal(discs(fresh).length,2)
 root.userData.syncObjects(fresh.breakables,0)
 assert.deepEqual(attr.array,initial)
})
