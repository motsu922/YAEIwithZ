// node --test dev/standby.cjs
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,WAVE_SECONDS,WAVE_CALM,SURGE_AT,dist}=require('../simulation.js')
const dt=1/60
function field(events=[]){
 const g=start([],502,e=>events.push(e))
 g.joinSquad([0,1,2,3])
 g.startWaves()
 return g
}
function step(g,frames){
 for(let i=0;i<frames;i++)g.tick(dt)
}

test('squads use waves, local training is opt-in and neither changes solo or the tutorial',()=>{
 const g=start()
 assert.throws(()=>g.startWaves())
 g.joinSquad([0,1,2,3])
 assert.equal(g.waves.training,false)
 g.t=600-dt
 assert.throws(()=>g.startWaves())
 g.tick(dt)
 assert.equal(g.result,'')
 assert.equal(g.waves.number,21)
 const practice=start([],502,undefined,null,undefined,null,true)
 assert.throws(()=>practice.startWaves())
 assert.equal(practice.lesson.topic,'Move')
 const training=field()
 assert.throws(()=>training.startWaves())
 assert.equal(training.practice,false)
 assert.deepEqual({...training.waves},{origin:0,baseKills:0,training:true,
  number:1,cleared:0,remaining:30,kills:0,score:0,calm:3.5,rescueLeft:null})
})

test('drop-in begins WAVE 1 in the same world, with a fresh clock and score',()=>{
 const g=start([],502)
 const {p}=g
 g.spawn('walker',p.x+1,p.z)
 g.action('grenade')
 assert.equal(p.kills,1)
 const site=g.items.shift()
 const enemy=g.spawn('walker',p.x,p.z+1)
 g.t=137
 g.joinSquad([0,1],true)
 assert.equal(g.waves.origin,137)
 assert.equal(g.waves.baseKills,1)
 assert.equal(g.waves.kills,0)
 assert.equal(g.waves.score,0)
 assert.equal(g.waves.calm,WAVE_CALM)
 assert.equal(p.kills,0)
 assert.equal(g.squad[0],p)
 assert.ok(g.enemies.includes(enemy))
 assert.equal(g.squad[1].inv,3)
 step(g,WAVE_CALM*60-1)
 assert.equal(p.hp,100)
 assert.equal(g.waves.number,1)
 assert.equal(g.enemies.length,1)
 step(g,1)
 assert.equal(g.enemies.length,3)
 assert.equal(g.waves.calm,0)
 g.enemies.length=0
 g.t=g.waves.origin+WAVE_SECONDS-dt
 assert.ok(!g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01))
 step(g,1)
 assert.equal(g.t,167)
 assert.equal(g.waves.score,500)
 assert.ok(g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01))
})

test('late arrivals can still revive the host past 600s, with no training timeout in co-op',()=>{
 const g=start([],502)
 g.joinSquad([0,1])
 g.t=600
 const [host]=g.squad
 Object.assign(host,{hp:0,down:1})
 for(let i=0;i<13*60;i++){g.enemies.length=0;g.tick(dt)}
 assert.equal(g.result,'')
 assert.equal(g.waves.rescueLeft,null)
 const guest=g.addMember(2)
 assert.equal(guest.inv,3)
 Object.assign(guest,{x:host.x,z:host.z+1,vaccine:1})
 g.select(guest)
 assert.ok(g.revive(0))
 g.enemies.length=0
 step(g,180)
 assert.equal(host.hp,35)
 assert.equal(guest.vaccine,0)
 assert.equal(g.waves.number,21)
 assert.equal(g.result,'')
})

test('even gunfire and a pending perimeter scout cannot skip the first 3.5 seconds of silence',()=>{
 const events=[],g=field(events)
 const p=g.p
 Object.assign(p,{x:20,z:3,hide:{x:20,z:3,age:12,next:12,visits:0}})
 g.action('swap','pistol')
 g.action('attack',Math.PI)
 step(g,209)
 assert.equal(p.ammo,6)
 assert.equal(g.enemies.length,0)
 assert.ok(g.waves.calm>0)
 assert.equal(events.filter(e=>e.type==='roar').length,0)
 // The scout is independent of the scheduled rush.
 p.hide=null
 g.tick(dt)
 assert.equal(g.waves.calm,0)
 assert.equal(g.enemies.length,4)
 assert.equal(events.filter(e=>e.type==='roar').length,1)
})

test('new waves interrupt old bites and elite attacks and replenish depleted sites quietly',()=>{
 const events=[],g=field(events)
 const p=g.p
 g.t=30-dt
 const site=g.items.shift(),kept=g.items.slice()
 const walker=g.spawn('walker',p.x,p.z+1)
 Object.assign(walker,{victim:0,windup:.001})
 const acid=g.spawn('spitter',p.x+1,p.z+1)
 Object.assign(acid,{cast:.001,aimX:p.x,aimZ:p.z})
 events.length=0
 step(g,210)
 assert.ok(g.waves.calm>0)
 assert.equal(g.waves.cleared,1)
 assert.equal(g.waves.score,500)
 assert.equal(p.hp,100)
 assert.equal(walker.windup,0)
 assert.equal(acid.cast,0)
 assert.ok(dist(p,walker)>1)
 assert.ok(g.enemies.includes(acid))
 assert.ok(kept.every(i=>g.items.includes(i)))
 assert.ok(g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01&&i.id!==site.id))
 assert.deepEqual(events.filter(e=>['roar','restock','spitterBurst','snarl'].includes(e.type)),[])
 g.tick(dt)
 assert.equal(g.waves.calm,0)
 assert.equal(events.filter(e=>e.type==='roar').length,1)
})

test('the surge cue starts on the exact 20s tick, even when the crowded field cannot spawn more',()=>{
 const events=[],g=field(events)
 g.t=SURGE_AT-2*dt
 const e=g.spawn('walker',0,15)
 for(let i=1;i<60;i++)g.spawn('walker',i%10-5,-12-Math.floor(i/10)).stun=30
 g.tick(dt)
 const speed=e.speed
 assert.equal(events.filter(e=>e.type==='surge').length,0)
 assert.ok(!e.sweep)
 g.tick(dt)
 assert.equal(events.filter(e=>e.type==='surge').length,1)
 assert.ok(e.speed>speed*1.2)
 assert.deepEqual([e.sweep.x,e.sweep.z],[g.p.x,g.p.z])
 assert.equal(g.enemies.length,60)
 const point=e.sweep.x
 g.p.x+=3
 step(g,12)
 assert.equal(e.sweep.x,point,'the surge targets a fixed location, not a live tracker')
 assert.equal(events.filter(e=>e.type==='surge').length,1)
})

test('the first surge sends separate approaches while keeping eight metres from every human and CPU',()=>{
 for(let seed=1;seed<=12;seed++){
  const g=start([],seed)
  g.joinSquad([0,1,2,3])
  g.startWaves()
  for(const [i,m] of g.squad.entries())Object.assign(m,{x:i*.1,z:4,cpu:i!==0})
  const directions=new Set()
  g.enemies.push=function(e){
   for(const m of g.squad)assert.ok(dist(e,m)>=8)
   directions.add(Math.floor(Math.atan2(e.x,e.z-4)*2/Math.PI))
   return Array.prototype.push.call(this,e)
  }
  g.t=SURGE_AT-dt
  g.tick(dt)
  assert.equal(g.enemies.length,8)
  assert.ok(directions.size>=3,'multiple attack sectors even at a crowded camp')
 }
})

test('training continues beyond 600s, accelerating each wave and recycling the boss pool',()=>{
 const events=[],g=field(events)
 let lastPressure=-1
 const bosses=[],bursts=[]
 for(let wave=1;wave<=31;wave++){
  events.length=0
  const special=new Set()
  let groups=0,total=0,late=0
  for(let frame=1;frame<=1800;frame++){
   g.fire=40
   g.tick(dt)
   if(frame<1800)assert.equal(g.waves.number,wave)
   if(!g.enemies.length)continue
   if(!groups)assert.equal(frame,210)
   groups++
   total+=g.enemies.length
   if(frame>=SURGE_AT*60)late+=g.enemies.length
   for(const e of g.enemies){
    if(e.elite)special.add(e.elite)
    if(wave===1)assert.equal(e.kind,'walker')
    if(wave<4)assert.notEqual(e.kind,'brute')
   }
   // Isolate the spawn schedule from AI combat and the crowd cap.
   g.enemies.length=0
  }
  assert.equal(events.filter(e=>e.type==='surge').length,1)
  assert.ok(late>=total*.6,'most of every wave arrives during the last ten seconds')
  assert.equal(special.size,wave%5===0?1:0)
  bosses.push(...special)
  bursts.push(groups)
  assert.equal(events.filter(e=>e.type==='roar').length,1)
  assert.equal(g.result,'')
  assert.equal(g.waves.cleared,wave)
  assert.equal(g.waves.remaining,30)
  assert.equal(g.waves.score,500*wave)
  assert.ok(g.pressure>lastPressure&&g.pressure<1.65)
  lastPressure=g.pressure
 }
 assert.equal(new Set(bosses.slice(0,5)).size,5)
 assert.equal(bosses.length,6)
 assert.ok(bursts[0]<bursts[9]&&bursts[9]<bursts[29])
 assert.ok(g.t>600)
})

test('late waves respect the crowd cap and do not replace a living boss',()=>{
 const g=field()
 g.t=30*99
 const boss=g.spawn('guard',12,2)
 for(let i=0;i<59;i++)g.spawn('walker',i%10-5,-12-Math.floor(i/10))
 step(g,211)
 assert.equal(g.enemies.length,60)
 assert.deepEqual(g.enemies.filter(e=>e.elite),[boss])
})

test('both weapons drop more often on higher waves, and a real pickup equips each',()=>{
 function trial(n){
  const g=field(),found={}
  g.t=(n-1)*30;g.tick(dt)
  for(let i=0;i<160;i++){
   g.enemies.length=g.items.length=0
   const p=g.p
   p.grenade=1;p.flashCd=0
   for(let j=0;j<20;j++)g.spawn('walker',p.x+1,p.z+.3)
   g.action('grenade')
   for(const box of g.items.slice())if(box.weapon){
    assert.equal(box.kind,'cache')
    found[box.weapon]=(found[box.weapon]||0)+1
    if(!p.arsenal.includes(box.weapon)){
     const index=g.items.indexOf(box)
     g.items.splice(index,1);g.items.unshift(box)
     const {x,z}=p
     Object.assign(p,{x:box.x,z:box.z,work:0})
     g.action('use')
     Object.assign(p,{x,z,work:0})
     assert.ok(p.arsenal.includes(box.weapon))
     assert.ok(p[box.weapon==='rifle'?'rounds':'shells']>0)
    }
   }
  }
  assert.equal(g.kills,3200)
  assert.equal(g.waves.score,320000+(n-1)*500)
  return found
 }
 const low=trial(1),mid=trial(5),high=trial(21)
 for(const gun of ['shotgun','rifle']){
  assert.ok(low[gun]>0&&low[gun]<mid[gun]&&mid[gun]<high[gun],gun)
 }
})

test('restocking a full map evicts only stale combat drops',()=>{
 const g=field()
 const fieldItems=g.items.slice()
 const site=g.items.shift()
 const p=g.p
 for(let i=0;i<100;i++){
  g.enemies.length=0
  p.grenade=1;p.flashCd=0
  for(let j=0;j<20;j++)g.spawn('walker',p.x+1,p.z+.3)
  g.action('grenade')
 }
 assert.equal(g.items.length,160)
 const oldest=g.items.find(i=>i.dropped)
 g.t=WAVE_SECONDS-dt;g.tick(dt)
 assert.equal(g.items.length,160)
 assert.ok(!g.items.includes(oldest))
 assert.ok(g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01))
 assert.ok(fieldItems.slice(1).every(i=>g.items.includes(i)))
})

test('the player can be rescued but an unrescued team cannot farm waves unattended',()=>{
 const g=field(),[me,bot]=g.squad
 Object.assign(me,{hp:0,down:1,turn:6})
 bot.vaccine=1
 g.select(bot)
 assert.ok(g.revive(0))
 step(g,179)
 assert.ok(g.waves.rescueLeft>9)
 g.tick(dt)
 assert.equal(me.hp,35)
 assert.equal(g.waves.rescueLeft,null)
 Object.assign(me,{hp:0,down:1,turn:0})
 for(let i=0;i<719;i++){g.enemies.length=0;g.tick(dt)}
 assert.equal(g.result,'')
 g.tick(dt)
 assert.equal(g.result,'lose')
 assert.equal(g.waves.cleared,0)
 const wipe=field()
 for(const p of wipe.squad)p.hp=0
 wipe.tick(dt)
 assert.equal(wipe.result,'lose')
})
