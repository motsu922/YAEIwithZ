// node --test dev/supply.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,dist}=require('../simulation.js')

const runs=384
function survey(plan){
 const near={gun:0,vaccine:0},far={gun:0,vaccine:0}
 for(let i=0;i<runs;i++){
  // Spread fixed seeds across the full generator range, including its first roll.
  const seed=Math.imul(i+1,0x9e3779b1)>>>0
  const g=start([],seed,undefined,plan)
  const crates=g.items.filter(o=>o.kind==='cache')
  assert.equal(crates.length,8)
  assert.equal(crates.filter(o=>o.weapon==='shotgun').length,2)
  assert.equal(crates.filter(o=>o.weapon==='rifle').length,2)
  const closest=crates.reduce((a,b)=>dist(g.p,a)<=dist(g.p,b)?a:b)
  assert.ok(closest.flashbang,'The guaranteed escape tool must stay close to spawn')
  if(plan)assert.ok(!crates.some(c=>c.x===26&&c.z===26),'The obstructed crate must move')
  // Use the final drop coordinates, after terrain and camp clearances.
  crates.sort((a,b)=>dist(g.fireplace,a)-dist(g.fireplace,b))
  for(const [j,crate] of crates.entries()){
   const group=j<4?near:far
   if(crate.weapon)group.gun++
   if(crate.vaccine)group.vaccine++
  }
 }
 const rate=(near.vaccine+far.vaccine)/(8*runs)
 assert.ok(rate>.02&&rate<.11,'Vaccines must stay rare across all boxes: '+rate)
 for(const reward of ['gun','vaccine']){
  // An unbiased roll on these seeds differs by a few drops even without
  // weighting. Require a margin rather than accepting a near tie.
  assert.ok(far[reward]>near[reward]*1.08&&near[reward]>0,
   reward+' should be more frequent at distance but still possible nearby: '+JSON.stringify({near,far}))
 }
}

test('better odds farther from the standard camp preserve the weapon budget and emergency items',()=>{
 survey(null)
})

test('the same spawn with opposite imported hearths shifts the odds with the base',()=>{
 // Keeping spawn and drop geometry fixed catches weighting from map centre,
 // spawn point or crate index instead of the actual imported fireplace.
 for(const side of [-1,1])survey({
  spawn:{x:.3,z:3.1},tent:{x:0,z:0,r:1.57},
  fire:{x:14*side,z:11*side,r:.56},
  obstacles:[{x:26,z:26,r:2.1}]
 })
})
