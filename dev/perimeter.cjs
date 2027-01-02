// node --test dev/perimeter.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,dist,DAY,WAVE_SECONDS}=require('../simulation.js')
const terrain=require('../terrain.js')
const T=global.THREE=require('../assets/three.min.js')
global.window={}
global.ForestTrees=require('../trees.js')
const pen=new Proxy({}, {get:()=>()=>{}})
global.document={createElement:()=>({getContext:()=>pen})}
require('../landscape.js')
const {obstacles}=window.ZLandscape.create(new T.Scene(),()=>new T.Texture(),terrain.make().zones)
const dt=1/60

function night(seed,{forest=true,practice=false}={}){
 const warnings=[],land=terrain.make()
 const g=start(forest?obstacles:[],seed,e=>{
  if(e.type==='note'&&e.warn&&e.text.includes('捜索'))warnings.push(g.t)
 },null,forest?land:undefined,null,practice)
 return {g,warnings,stand(x,z){Object.assign(g.p,{x,z,y:forest?land.height(x,z):0})}}
}
function wait(g,seconds,input){
 for(let n=0;n<seconds*60&&!g.result;n++)g.tick(dt,input)
}
function expectSearch(g,warnings,label){
 assert.ok(warnings.length,label+' received no search warning')
 assert.ok(warnings[0]>=9.9,label+' warned before a short rest was over')
 assert.ok(warnings[0]<g.t-1,label+' had no time to respond')
 assert.equal(g.reason,'bite',label+' should be found by an infected')
 assert.equal(g.result,'lose',label)
}

for(const [x,z] of [[-1,-1],[1,-1],[-1,1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]){
 test('the forest boundary at '+[x,z]+' cannot shelter a stationary survivor',()=>{
  for(const seed of [502,503,504]){
   const {g,stand,warnings}=night(seed)
   stand(x*31.5,z*31.5)
   // A stick held against the boundary is not distance travelled.
   const input=seed===503?{x,z,sprint:true}:undefined
   wait(g,8,input)
   assert.equal(g.result,'')
   assert.equal(warnings.length,0)
   wait(g,67,input)
   expectSearch(g,warnings,'seed '+seed)
  }
 })
}

test('walking out of one hideout gives a new short respite, pacing on the spot does not',()=>{
 const {g,warnings,stand}=night(502,{forest:false})
 stand(31.5,0)
 wait(g,5)
 wait(g,4,{z:1})
 assert.ok(g.p.z>14)
 wait(g,5)
 assert.equal(g.result,'')
 assert.equal(warnings.length,0)
 for(let i=0;i<120&&!g.result;i++)wait(g,.5,{z:i%2?1:-1})
 expectSearch(g,warnings,'short steps within one patch')
})

test('training and the camp itself are exempt from the remote search',()=>{
 const training=night(502,{forest:false,practice:true})
 training.stand(31.5,31.5)
 wait(training.g,45)
 assert.equal(training.g.t,0)
 assert.equal(training.g.enemies.length,0)
 assert.deepEqual(training.warnings,[])
 const camp=night(502)
 wait(camp.g,45)
 assert.ok(camp.g.t>10)
 assert.deepEqual(camp.warnings,[])
})

test('an existing infected can investigate at the population cap without tracking a silent escape',()=>{
 const {g,stand}=night(502,{forest:false})
 stand(31,0)
 for(let i=0;i<15;i++)g.spawn('walker',17+i%5*1.3,Math.floor(i/5)*1.5)
 const original=g.enemies.slice()
 wait(g,12.15)
 const scout=g.enemies.find(e=>e.sweep)
 assert.ok(scout)
 assert.ok(original.includes(scout))
 const site={...scout.sweep}
 const distance=dist(site,scout)
 wait(g,2.45,{z:-1})
 assert.ok(dist(site,g.p)>7)
 assert.deepEqual(scout.sweep,site)
 assert.ok(dist(site,scout)<distance)
 assert.equal(g.enemies.length,15)
})

test('the search cannot spawn endless extra targets after dawn',()=>{
 const {g,stand}=night(502,{forest:false})
 g.t=DAY;g.rush=g.big=g.last=true
 stand(31,31)
 wait(g,45)
 assert.equal(g.enemies.length,0)
})

// This exact route cleared all five seeds before searches were introduced.
// Only the normal walking controls are used, starting at the standard camp.
test('the walk to the northeast corner and wait-until-dawn route is intercepted',()=>{
 for(let seed=502;seed<=506;seed++){
  const {g,warnings}=night(seed)
  for(const point of [{x:13,z:-12.5},{x:31,z:-31}]){
   while(!g.result&&g.t<17&&dist(g.p,point)>.15){
    const d=dist(g.p,point)
    g.tick(dt,{x:(point.x-g.p.x)/d,z:(point.z-g.p.z)/d})
   }
   assert.ok(dist(g.p,point)<=.15,'route blocked before reaching the corner')
  }
  assert.equal(g.p.grenade,1)
  wait(g,6)
  assert.equal(g.result,'')
  assert.equal(warnings.length,0,'a brief stop after walking should be safe')
  wait(g,69)
  expectSearch(g,warnings,'walk-in seed '+seed)
  assert.ok(g.t<DAY)
  assert.equal(g.p.grenade,1)
 }
})

test('each seeded forest offers two or three repeatable buildable entrances, carried through dawn',()=>{
 const counts=new Set(),arrangements=new Set()
 assert.deepEqual(night(502,{practice:true}).g.gates,[])
 for(let seed=0;seed<100;seed++){
  const land=terrain.make(),g=start(obstacles,seed,undefined,null,land)
  counts.add(g.gates.length)
  arrangements.add(JSON.stringify(g.gates))
  assert.deepEqual(night(seed).g.gates,g.gates)
  for(const gate of g.gates){
   const {x,z,y,a}=gate
   assert.ok(!land.nearCliff(x,z,.4))
   assert.ok(!land.nearRoot(x,z,.4))
   assert.ok(dist(gate,g.fireplace)>7)
   assert.ok(g.gates.every(other=>other===gate||dist(other,gate)>=6))
   for(const side of [1,-1]){
    Object.assign(g.p,{x:x+side*Math.sin(a)*1.15,z:z+side*Math.cos(a)*1.15,y,a:a+(side===1?Math.PI:0)+.24})
    const preview=g.buildSite('barricade')
    assert.ok(preview&&dist(preview,gate)<.001,'usable build line in seed '+seed)
   }
  }
  g.result='win'
  const next=start(obstacles,seed+1,undefined,null,land,g)
  assert.deepEqual(next.gates,g.gates)
  for(const o of next.gates)assert.ok(!land.nearRoot(o.x,o.z,1.4))
 }
 assert.deepEqual([...counts].sort(),[2,3])
 assert.equal(arrangements.size,100)
})

test('the fixed mouths contain every ordinary, boss and surge arrival across waves',()=>{
 for(let seed=502;seed<509;seed++){
  const {g}=night(seed)
  g.joinSquad([0,1,2,3])
  const map=structuredClone(g.gates),seen=new Set()
  let arrivals=0,bosses=0
  for(let frame=0;frame<60*195;frame++){
   g.fire=55
   g.tick(dt)
   assert.deepEqual(g.gates.length,map.length)
   for(const e of g.enemies){
    const gate=e.entry
    assert.ok(g.gates.includes(gate))
    const dx=e.x-gate.x,dz=e.z-gate.z
    assert.ok(dx*Math.sin(gate.a)+dz*Math.cos(gate.a)<-1.6)
    assert.ok(Math.abs(dx*Math.cos(gate.a)-dz*Math.sin(gate.a))<1.25)
    assert.ok(g.squad.every(m=>dist(m,e)>7.8))
    arrivals++
    if(e.elite)bosses++
    seen.add(gate)
   }
   g.enemies.length=0
  }
  assert.deepEqual(g.gates,map)
  assert.equal(seen.size,map.length)
  assert.ok(arrivals>=4*(6+7+15+16+17)&&bosses>=4)
 }
})

test('sentries navigate past both the campfire and tent to build on every assigned forest entrance',()=>{
 const mate=require('../teammates.js')
 for(const seed of [10,42,86,138,203,209,235,285,308,315,343,444,477]){
  const {g}=night(seed)
  g.joinSquad([0,1,2,3].slice(0,1+g.gates.length))
  g.prepare()
  const update=mate.create(seed)
  for(const [gate,m] of g.squad.slice(1).entries())
   Object.assign(m,{gate,cpu:true,order:'guard',duty:'barricade',commander:0})
  for(const target of [2,4]){
   if(target===4){
    g.t=WAVE_SECONDS
    g.tick(1/30);g.enemies=[]
   }
   for(let i=0;i<300;i++){
    const controls={0:{}}
    update(g,1/30,controls)
    g.tick(1/30,{},controls)
   }
   for(const m of g.squad.slice(1)){
    const gate=g.gates[m.gate]
    assert.ok(g.gateBlocked(gate)&&dist(m,gate)<3.3,'seed '+seed+', gate '+m.gate)
    assert.equal(g.gateFence(gate).reinforcements,target,'seed '+seed+', gate '+m.gate)
   }
  }
 }
})
