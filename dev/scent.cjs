// node dev/scent.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,DAY,dist,WAVE_CALM}=require('../simulation.js')
const dt=1/60
function fixture({hp=32,rootAt=()=>false}={}) {
  const events=[]
  const g=start([],502,e=>events.push(e),null,{height:()=>0,rootAt})
  Object.assign(g.p,{x:-18,z:-16,hp})
  return {g,p:g.p,events}
}
function frames(g,n,input) {
  for(let i=0;i<n;i++) g.tick(dt,input)
}
function leaveDrop(g) {
  g.tick(dt,{x:1})
  frames(g,22)
  assert.equal(g.trail.length,1)
  return g.trail[0]
}

test('Standing still leaves no scent. A falling drop only attracts the infected after landing',()=>{
  const {g,p,events}=fixture()
  frames(g,45)
  assert.equal(p.bleeding,true)
  assert.equal(g.trail.length,0)
  g.tick(dt,{x:1})
  assert.equal(events.filter(e=>e.type==='drip').length,1)
  const origin={x:p.x,z:p.z}
  p.x+=14
  const enemy=g.spawn('walker',origin.x,origin.z-3)
  frames(g,12)
  assert.ok(!enemy.tracking,'Airborne blood should not attract the infected')
  frames(g,10)
  assert.equal(g.trail.length,1)
  const mark=g.trail[0]
  assert.ok(dist(mark,origin)<.6)
  assert.ok(Number.isFinite(mark.seq+mark.x+mark.y+mark.z+mark.born+mark.expires))
  assert.ok(mark.born<=g.t && mark.expires>g.t)
  assert.ok(Math.abs(mark.expires-mark.born-8)<1e-6)
  assert.equal(enemy.tracking,true)
  assert.equal(enemy.mark,mark)
  frames(g,430)
  assert.equal(g.trail.length,1,'The mark should still be present before 8 seconds')
  frames(g,60)
  assert.equal(g.trail.length,0,'The scent must dissipate after 8 seconds')
  assert.ok(!enemy.tracking)
})

test('An infected follows successive marks around an L-shaped turn even after bandaging',()=>{
  const {g,p}=fixture()
  const origin={x:p.x,z:p.z}
  frames(g,95,{x:1})
  const bend={x:p.x,z:p.z}
  frames(g,140,{z:1})
  g.action('heal')
  frames(g,72)
  assert.ok(!p.bleeding && g.trail.length>=6)
  for(let i=1;i<g.trail.length;i++) {
    assert.ok(g.trail[i].seq>g.trail[i-1].seq)
    assert.ok(g.trail[i].born>g.trail[i-1].born)
  }
  const e=g.spawn('runner',origin.x-1.4,origin.z)
  const path=[]
  let rounded=false
  for(let n=0;n<220;n++) {
    g.tick(dt)
    // Ignore unrelated enemies from the regular five-second spawn wave.
    g.enemies=g.enemies.filter(enemy=>enemy===e)
    if(dist(e,bend)<1.4) rounded=true
    if(e.tracking) {
      assert.ok(e.mark && g.trail.includes(e.mark))
      if(path.at(-1)!==e.mark) path.push(e.mark)
    }
    if(dist(e,p)<4.2) break
  }
  assert.ok(rounded,'The pursuer must turn at the corner instead of taking a diagonal shortcut')
  assert.ok(path.length>=3 && path.some(m=>m.x<bend.x-1) && path.some(m=>m.z>bend.z+1))
  for(let i=1;i<path.length;i++) assert.ok(path[i].seq>path[i-1].seq,'Scent tracking must not backtrack')
  assert.ok(dist(e,p)<4.5 && !e.tracking,'Close-range sight takes priority')
})

test('Scent has limited range. Lighting the lantern extends visual detection',()=>{
  for(const [distance,playerDistance,lantern,expected] of [
    [5.3,11,false,true], [7.5,11,false,true], [15.5,11,false,true], [16,11,false,false],
    [3,4,false,false], [3,6,false,true], [3,6,true,false], [3,8,true,true]
  ]) {
    const {g,p}=fixture()
    p.z=0
    const mark=leaveDrop(g)
    const e=g.spawn('walker',mark.x,mark.z-distance)
    Object.assign(p,{x:e.x+playerDistance,z:e.z})
    if(lantern) g.action('lantern')
    g.tick(dt)
    assert.equal(!!e.tracking,expected,JSON.stringify({distance,playerDistance,lantern}))
    if(expected) assert.equal(e.mark,mark)
  }
})

test('Fresh blood beyond footstep range draws a group in solo and co-op, including a guest wound',()=>{
  for(const team of [false,true]){
    const g=start()
    if(team){
      g.joinSquad([0,1])
      g.t=WAVE_CALM
      g.tick(dt)
      g.enemies=[]
      Object.assign(g.p,{x:19,z:19})
    }
    const p=team?g.squad[1]:g.p
    Object.assign(p,{x:0,z:-9,hp:20})
    g.tick(dt,{x:1},{1:{x:1}})
    frames(g,22)
    const mark=g.trail[0]
    assert.ok(mark)
    const group=[[9,0],[-11,0],[13,5],[-15,6]].map(([x,z])=>g.spawn('walker',mark.x+x,mark.z+z))
    const outside=g.spawn('walker',mark.x+17,mark.z)
    g.tick(dt)
    for(const e of group){
      assert.equal(e.mark,mark)
      assert.ok(e.tracking&&e.speed>e.pace*1.59)
    }
    assert.ok(!outside.tracking)
    const before=group.map(e=>dist(e,mark))
    frames(g,60)
    assert.ok(group.every((e,i)=>dist(e,mark)<before[i]-1))
  }
})

test('The strongest pull is for fresh heavy wounds, and stopping the bleed ends the close-range rush',()=>{
  for(const [hp,age,expected] of [[90,0,false],[25,0,true],[25,300,false]]){
    const {g,p}=fixture({hp})
    const mark=leaveDrop(g)
    frames(g,age)
    const e=g.spawn('walker',mark.x+14,mark.z)
    g.tick(dt)
    assert.equal(e.tracking,expected)
    Object.assign(p,{x:e.x,z:e.z+3})
    g.tick(dt)
    assert.ok(!e.tracking&&e.speed>=e.pace*1.19)
    p.bandaged=true
    g.tick(dt)
    assert.ok(e.speed<e.pace*1.05)
  }
})

test('One bandage seals a partial heal, then a new injury starts a fresh trail',()=>{
  const {g,p,events}=fixture({rootAt:x=>x>-12})
  const old=leaveDrop(g)
  g.action('heal')
  frames(g,72)
  assert.equal(p.hp,78)
  assert.equal(p.kit,0)
  assert.ok(!p.bleeding)
  frames(g,60,{x:1})
  assert.deepEqual(g.trail,[old])
  assert.equal(events.filter(e=>e.type==='drip').length,1)
  frames(g,40,{x:1,sprint:true})
  assert.equal(p.hp,64,'Sprinting over a root causes a fresh injury')
  assert.equal(p.bleeding,true)
  frames(g,45)
  frames(g,40,{x:1})
  assert.ok(g.trail.length>1 && g.trail.at(-1).seq>old.seq)
  assert.ok(events.filter(e=>e.type==='drip').length>1)
})

test('An empty kit cannot stop bleeding. Full health does not consume a bandage',()=>{
  const {g,p}=fixture()
  p.kit=0
  g.action('heal')
  assert.equal(g.holding,null)
  frames(g,60,{x:1})
  assert.equal(p.hp,32)
  assert.ok(p.bleeding && g.trail.length>1)
  const healthy=fixture({hp:100}).g
  healthy.action('heal')
  assert.equal(healthy.holding,null)
  frames(healthy,60,{z:1})
  assert.equal(healthy.p.kit,1)
  assert.ok(!healthy.p.bleeding && healthy.trail.length===0)
})

test('Green blood from a hit does not generate scent or attract another infected',()=>{
  const {g,p,events}=fixture({hp:100})
  const hit=g.spawn('walker',p.x+1.65,p.z)
  g.action('attack',Math.PI/2)
  assert.ok(hit.hp<hit.max && events.some(e=>e.type==='hit'))
  const e=g.spawn('walker',hit.x,hit.z-2)
  p.x+=15
  frames(g,60)
  assert.equal(g.trail.length,0)
  assert.ok(!e.tracking && !hit.tracking)
})

test('Bandaging and breaking contact leaves the hunter at the end of the trail',()=>{
  const {g,p}=fixture()
  const last=leaveDrop(g)
  g.action('heal')
  frames(g,72)
  frames(g,115,{x:1,sprint:true})
  const e=g.spawn('runner',last.x,last.z-2)
  frames(g,12)
  assert.equal(e.mark,last)
  frames(g,46)
  assert(!e.tracking&&e.search)
  assert.ok(dist(e,p)>8)
  assert.ok(Math.abs(e.x-last.x)<.3,'A lost hunter should not turn toward the distant player')
  Object.assign(p,{x:e.x+3,z:e.z})
  g.tick(dt)
  assert(!e.search&&Math.sin(e.a)>.98,'Seeing the player restores direct pursuit')
})

test('An intact barrier stops a scent follower, who must breach it to reach the stain',()=>{
  const plan={spawn:{x:0,z:1.1},fire:{x:10,z:8,r:.56},tent:{x:15,z:8,r:1.57},
    barriers:[{barrierId:1,x:0,z:0,w:4,d:.25,height:1.2,a:0,kind:'fence'}]}
  const g=start([],502,()=>{},plan)
  g.p.hp=30
  const mark=leaveDrop(g)
  g.action('heal')
  frames(g,72)
  assert.ok(!g.p.bleeding)
  Object.assign(g.p,{x:12,z:-4})
  const e=g.spawn('brute',0,-1.3)
  frames(g,16)
  assert.equal(e.mark,mark)
  let hit=false
  for(let i=0;i<280;i++){
    g.tick(dt)
    if(g.barriers[0].hp){
      if(g.barriers[0].hp<60)hit=true
      assert(e.z<0)
    }
  }
  assert(hit&&g.barriers[0].hp===0&&e.z>0)
})

test('Dawn resets scent, including pending drops, without mutating the prior day',()=>{
  const {g,p}=fixture()
  g.t=DAY-1
  const mark=leaveDrop(g)
  frames(g,35,{x:1})
  assert.ok(g.trail.length>1)
  const last=g.trail.at(-1)
  assert.ok(g.t-last.born<.25)
  Object.assign(p,{x:g.fireplace.x,z:g.fireplace.z+1.5})
  frames(g,3)
  assert.equal(g.result,'win')
  const next=start([],502,undefined,null,undefined,g)
  assert.equal(next.day,2)
  frames(next,30)
  assert.equal(next.trail.length,0)
  assert.notEqual(next.trail,g.trail)
  assert.equal(g.trail[0],mark)
  assert.equal(g.trail.at(-1),last)
})
