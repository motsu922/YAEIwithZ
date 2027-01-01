// node --test dev/perimeter.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,dist,DAY}=require('../simulation.js')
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
