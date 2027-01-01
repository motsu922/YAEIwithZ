// node --test dev/flash.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,DAY,dist}=require('../simulation.js')
const dt=1/60
function frames(g,n,input){
 for(let i=0;i<n;i++)g.tick(dt,input)
}
function encounter(plan){
 const events=[],g=start([],502,e=>events.push(e),plan)
 if(!plan)Object.assign(g.p,{x:10,z:10})
 g.p.flashbang=1
 return {g,p:g.p,events}
}

test('The nearest supply crate always holds one flashbang, with another in a varying cache',()=>{
 const other=new Set()
 for(let seed=1;seed<=90;seed++){
  const events=[],g=start([],seed,e=>events.push(e)),p=g.p
  assert.equal(p.flashbang,0)
  const crates=g.items.filter(i=>i.kind==='cache').sort((a,b)=>dist(p,a)-dist(p,b))
  assert.equal(crates.filter(i=>i.weapon).length,4)
  assert.ok(crates[0].flashbang)
  const bonus=crates.slice(1).find(i=>i.flashbang)
  assert.ok(bonus&&!bonus.weapon&&!bonus.vaccine)
  other.add(bonus.id)
  Object.assign(p,{x:crates[0].x,z:crates[0].z})
  g.action('use')
  assert.equal(p.flashbang,1)
  assert.ok(!g.items.includes(crates[0]))
  assert.equal(events.filter(e=>e.type==='flashLoot'&&e.added===1).length,1)
  assert.equal(p.vaccine,Number(crates[0].vaccine))
  assert.equal(p.kit,2)
 }
 assert.ok(other.size>1)
})

test('Unused flashbangs carry through dawn, not into a fresh run',()=>{
 const {g,p}=encounter()
 g.t=DAY
 Object.assign(p,{x:g.fireplace.x,z:g.fireplace.z+1.5})
 frames(g,1)
 assert.equal(g.result,'win')
 const next=start([],502,undefined,null,undefined,g)
 assert.equal(next.day,2)
 assert.equal(next.p.flashbang,1)
 next.action('flashbang')
 assert.equal(next.p.flashbang,0)
 assert.equal(p.flashbang,1)
 assert.equal(start().p.flashbang,0)
})

test('Flash freezes only live targets within 9 m for four seconds with no damage',()=>{
 const {g,p,events}=encounter()
 const targets=[g.spawn('brute',11,10),g.spawn('walker',10,14),g.spawn('runner',19,10)]
 const far=g.spawn('walker',10,19.01),dead=g.spawn('runner',12,11)
 dead.dead=.1
 const initial=targets.map(e=>[e.x,e.z,e.hp])
 p.cool=.45
 g.action('flashbang')
 assert.equal(p.flashbang,0)
 assert.deepEqual(events.at(-1),{type:'flashbang',x:10,z:10,count:3})
 assert.equal(far.blind,0)
 assert.equal(dead.blind,0)
 for(let i=0;i<239;i++){
  frames(g,1)
  assert.deepEqual(targets.map(e=>[e.x,e.z,e.hp]),initial)
  assert.ok(targets.every(e=>e.blind>0&&e.stun>0&&!e.speed&&!e.windup))
 }
 assert.ok(far.z<19&&p.hp===100)
 frames(g,3)
 assert.ok(targets.every(e=>!e.stun&&!e.blind))
 assert.ok(targets[0].windup&&targets[1].speed&&targets[2].speed)
 g.action('flashbang')
 assert.equal(events.at(-1).type,'noFlashbang')
 assert.equal(p.flashbang,0)
 assert.equal(targets[0].stun,0)
})

test('A flash cancels a pending bite and survives shorter axe and stake stuns',()=>{
 const {g,p}=encounter()
 const e=g.spawn('brute',11.3,10)
 frames(g,1+Math.ceil((e.wind-.15)*60))
 assert.ok(e.windup>0&&e.windup<.2)
 g.action('flashbang')
 assert.equal(e.windup,0)
 g.action('attack',Math.PI/2)
 assert.ok(e.hp<e.max&&e.stun===4)
 const hp=e.hp
 g.traps.push({kind:'stake',x:e.x+.65,z:e.z,hp:1,cd:0})
 frames(g,1)
 assert.equal(e.hp,hp-70)
 assert.equal(g.traps.length,0)
 frames(g,234)
 assert.ok(e.blind>0&&e.stun>0&&!e.windup&&p.hp===100)
 frames(g,8)
 assert.ok(!e.stun&&e.windup>.7&&p.hp===100)
 frames(g,60)
 assert.equal(g.reason,'bite')
})

test('A queued wall strike must wind up again before it can cause damage',()=>{
 const plan={spawn:{x:0,z:1},tent:{x:14,z:8,r:1.57},fire:{x:10,z:8,r:.56},
  barriers:[{barrierId:1,x:0,z:0,w:4,d:.25,height:1.2,a:0,kind:'wall'}]}
 const {g}=encounter(plan),wall=g.barriers[0]
 const e=g.spawn('runner',0,-.65)
 frames(g,22)
 assert.equal(e.wallTarget,wall)
 assert.ok(e.windup<.12)
 g.action('flashbang')
 assert.ok(!e.windup&&!e.wallTarget&&!e.wallAim)
 frames(g,242)
 assert.equal(wall.hp,wall.max)
 assert.ok(e.windup>.3&&e.wallTarget===wall)
 frames(g,28)
 assert.ok(wall.hp<wall.max)
})

test('Scent tracking resumes on a fresh trail after a flash, and repeat taps cannot drain the stack',()=>{
 const {g,p,events}=encounter()
 p.flashbang=2;p.hp=35
 frames(g,1,{x:1})
 frames(g,22)
 const mark=g.trail[0]
 const e=g.spawn('walker',mark.x,mark.z+2)
 p.x+=6
 frames(g,1)
 assert.ok(e.tracking&&e.mark===mark)
 g.action('flashbang')
 g.action('flashbang')
 assert.equal(p.flashbang,1)
 assert.equal(events.filter(e=>e.type==='flashbang').length,1)
 frames(g,245)
 assert.ok(!e.stun&&e.tracking&&e.mark===mark&&e.speed)
 g.action('flashbang')
 assert.ok(e.stun===4&&p.flashbang===0)
})
