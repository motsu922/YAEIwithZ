// node --test dev/cover.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start}=require('../simulation.js')
const dt=1/60

function camp({obstacles=[],wallZ,spawnZ=-.68,fireZ=-7}={}){
 const plan={
  tent:{x:10,z:8,r:1.57},fire:{x:0,z:fireZ,r:.56},spawn:{x:0,z:spawnZ},
  barriers:wallZ==null?[]:[{barrierId:1,x:0,z:wallZ,a:0,w:4,d:.12,height:1.7,kind:'wall'}],
  obstacles
 }
 const events=[]
 const g=start([],502,e=>events.push(e),plan)
 const prop=id=>g.breakables.find(b=>b.objectId===id)
 return {g,events,prop}
}
function until(g,condition,n=300){
 for(let i=0;i<n&&!condition()&&!g.result;i++)g.tick(dt)
 assert.ok(condition(),'Expected transition at '+g.t+' seconds ('+g.result+')')
}
const chair=(z=0,r=.24,durability=40)=>({objectId:'chair',kind:'furniture',x:0,z,r,durability})

test('overlapping attack range selects the nearest face, regardless of wall or furniture order',()=>{
 // Both faces are within the windup range. The first one must take the hit.
 for(const wallFirst of [true,false]){
  const wallZ=wallFirst?.2:-.2
  const {g,prop}=camp({obstacles:[chair(-wallZ,.16)],wallZ,spawnZ:-.8})
  const wall=g.barriers[0],item=prop('chair')
  const [front,back]=wallFirst?[wall,item]:[item,wall]
  const enemy=g.spawn('walker',0,.75)
  g.tick(dt)
  assert.equal(enemy.wallTarget,front)
  until(g,()=>front.hp<front.max)
  assert.equal(front.max-front.hp,20)
  assert.equal(back.hp,back.max)
  assert.equal(g.p.hp,100)
 }
})

test('close furniture blocks shots, bites and movement until a breach opens the same passage',()=>{
 for(const defend of [true,false]){
  const {g,events,prop}=camp({obstacles:[chair()]})
  const enemy=g.spawn('walker',0,.69)
  const piece=prop('chair')
  g.action('swap','pistol')
  g.action('attack',0)
  assert.equal(enemy.hp,enemy.max)
  assert.ok(events.find(e=>e.type==='shot').len<.5)
  for(let i=0;i<16;i++)g.tick(dt,{z:1})
  assert.ok(g.p.z<=-.6+1e-6)
  until(g,()=>!piece.hp)
  assert.equal(g.p.hp,100)
  assert.equal(enemy.hp,enemy.max)
  assert.ok(!g.solids.some(o=>o.cover===piece))
  if(defend){
   g.action('attack',0)
   assert.ok(enemy.dead)
   for(let i=0;i<40;i++)g.tick(dt,{z:1})
   assert.ok(g.p.z>.6)
  }else{
   until(g,()=>!!g.result)
   assert.equal(g.reason,'bite')
  }
 }
})

test('two synchronized attacks breach a shared target only once without transferring the second hit',()=>{
 const {g,prop,events}=camp({obstacles:[chair(0,.4,20)],spawnZ:-.85})
 const piece=prop('chair')
 const pair=[-.48,.48].map(x=>g.spawn('walker',x,.9))
 g.tick(dt)
 assert.ok(pair.every(e=>e.wallTarget===piece&&e.windup>0))
 until(g,()=>!piece.hp)
 assert.ok(pair.every(e=>e.swing>0&&!e.wallTarget))
 assert.equal(piece.hp,0)
 assert.equal(events.filter(e=>e.type==='breach'&&e.objectId==='chair').length,1)
 assert.equal(g.p.hp,100)
})

test('a flash cancels a cover strike and requires a full new windup after recovery',()=>{
 const {g,prop}=camp({obstacles:[chair()]})
 const piece=prop('chair'),e=g.spawn('runner',0,.68)
 until(g,()=>e.windup>0&&e.windup<.08)
 assert.equal(e.wallTarget,piece)
 g.p.flashbang=1
 g.action('flashbang')
 assert.ok(!e.wallTarget&&!e.wallAim&&!e.windup&&e.blind>0)
 until(g,()=>!e.blind)
 assert.equal(piece.hp,piece.max)
 assert.ok(e.windup>.4&&e.wallTarget===piece)
 until(g,()=>piece.hp<piece.max)
 assert.equal(piece.hp,piece.max-12)
})

test('an infected attacks a burning ring, then crosses the extinguished hearth without a breach',()=>{
 const {g,events}=camp({fireZ:0,spawnZ:-2.7})
 const e=g.spawn('walker',0,2)
 until(g,()=>!g.fire,600)
 assert.equal(events.filter(o=>o.type==='fireHit').length,3)
 assert.ok(e.z>0)
 until(g,()=>e.z<-.6)
 assert.ok(Math.abs(e.x)<.01)
 assert.ok(!g.breakables.some(b=>b.kind==='fire'))
 assert.ok(!events.some(o=>o.type==='wallHit'||o.type==='breach'))
})
