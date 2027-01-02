// node --test dev/standby.cjs
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,WAVE_SECONDS,WAVE_BREAK,WAVE_CYCLE,RESTOCK,WAVE_CALM,SURGE_AT,dist,supplyWave}=require('../simulation.js')
const dt=1/60
function field(events=[]){
 const g=start([],502,e=>events.push(e))
 g.joinSquad([0,1,2,3])
 for(const m of g.squad)if(m.slot)m.cpu=true
 return g
}
function step(g,frames){
 for(let i=0;i<frames;i++)g.tick(dt)
}

test('human and CPU teams share the same WAVE rules, separate from solo and the tutorial',()=>{
 const g=start()
 assert.equal(g.waves,undefined)
 g.joinSquad([0,1,2,3])
 const team=field()
 assert.deepEqual({...team.waves},{...g.waves})
 assert.equal(team.practice,false)
 assert.equal(team.squad.filter(p=>p.cpu).length,3)
 assert.equal(team.waves.quiet,true)
 assert.equal(team.waves.calm,3.5)
 assert.equal(team.waves.breakLeft,0)
 assert.equal(team.waves.score,0)
 for(const match of [g,team]){
  match.t=600-dt
  match.tick(dt)
  assert.equal(match.result,'')
  assert.equal(match.waves.number,16)
  assert.equal(match.waves.cleared,15)
 }
 const practice=start([],502,undefined,null,undefined,null,true)
 assert.equal(practice.waves,undefined)
 assert.equal(practice.lesson.topic,'Move')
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
 assert.equal(g.waves.breakLeft,10)
 assert.equal(g.waves.number,1)
 assert.equal(g.waves.score,500)
 assert.ok(g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01))
 step(g,WAVE_BREAK*60)
 assert.equal(g.waves.number,2)
 assert.equal(g.waves.breakLeft,0)
 assert.equal(g.waves.score,500)
})

test('late arrivals can still revive the host past 600s',()=>{
 const g=start([],502)
 g.joinSquad([0,1])
 g.t=600
 const [host]=g.squad
 Object.assign(host,{hp:0,down:1})
 for(let i=0;i<13*60;i++){g.enemies.length=0;g.tick(dt)}
 assert.equal(g.result,'')
 const guest=g.addMember(2)
 assert.equal(guest.inv,3)
 Object.assign(guest,{x:host.x,z:host.z+1,vaccine:1})
 g.select(guest)
 assert.ok(g.revive(0))
 g.enemies.length=0
 step(g,180)
 assert.equal(host.hp,35)
 assert.equal(guest.vaccine,0)
 assert.equal(g.waves.number,16)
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

test('completion credits and restocks once before a ten-second break, followed by the next calm',()=>{
 assert.deepEqual([WAVE_SECONDS,WAVE_BREAK,WAVE_CYCLE,RESTOCK],[30,10,40,40])
 const g=field(),w=g.waves
 const initial=g.items.length
 for(let round=1;round<=3;round++){
  const begin=(round-1)*WAVE_CYCLE
  g.t=begin+WAVE_SECONDS-2*dt
  g.items.pop()
  g.tick(dt)
  g.enemies=[]
  assert.equal(w.remaining,1)
  assert.equal(w.breakLeft,0)
  assert.equal(w.quiet,false)
  assert.equal(w.cleared,round-1)
  assert.equal(g.items.length,initial-1)
  for(let i=0;i<WAVE_BREAK*60;i++){
   g.tick(dt)
   assert.equal(w.number,round)
   assert.equal(w.cleared,round)
   assert.equal(w.score,round*500)
   assert.equal(w.remaining,0)
   assert.equal(w.calm,0)
   assert.equal(w.quiet,true)
   assert.equal(w.breakLeft,WAVE_BREAK-Math.floor(i/60))
   assert.equal(g.items.length,initial)
   assert.equal(g.enemies.length,0)
  }
  const collected=g.items.pop()
  g.tick(dt)
  assert.equal(w.number,round+1)
  assert.equal(w.cleared,round)
  assert.equal(w.score,round*500)
  assert.equal(w.breakLeft,0)
  assert.equal(w.remaining,WAVE_SECONDS)
  assert.equal(w.calm,WAVE_CALM)
  assert.equal(w.quiet,true)
  assert.equal(g.items.length,initial-1)
  g.items.push(collected)
 }
})

test('the break and supplies wait for a rescue while movement and barricade work continue',()=>{
 const g=field(),[medic,patient,worker,scout]=g.squad
 Object.assign(medic,{x:0,z:6,vaccine:1})
 Object.assign(patient,{x:0,z:7.5,hp:0,down:1,turn:1})
 Object.assign(worker,{x:5,z:8,a:0,wood:2})
 Object.assign(scout,{x:-5,z:6})
 g.t=WAVE_SECONDS-dt
 g.tick(dt)
 assert.equal(g.waves.breakLeft,0)
 assert.equal(supplyWave(g),0)
 const remaining=patient.turn
 assert.ok(remaining>0&&remaining<1)
 assert.equal(g.revive(patient.slot),true)
 g.select(worker)
 g.action('barricade')
 g.select(medic)
 for(let frame=0;frame<200;frame++){
  g.tick(dt,{},{3:{x:-1}})
  if(patient.down){
   assert.equal(patient.turn,remaining)
   assert.equal(supplyWave(g),0)
   assert.equal(g.waves.breakLeft,0)
  }
 }
 assert.equal(g.waves.breakLeft,WAVE_BREAK)
 assert.equal(supplyWave(g),2)
 assert.equal(patient.hp,35)
 assert.equal(patient.eliminated,0)
 assert.equal(medic.vaccine,0)
 assert.equal(g.traps[0].reinforcements,1)
 assert.equal(worker.wood,0)
 assert.ok(scout.x<-7)
})

test('gunfire and the perimeter patrol cannot summon enemies during the break',()=>{
 const events=[],g=field(events)
 g.t=WAVE_SECONDS-dt;g.tick(dt)
 const p=g.p
 Object.assign(p,{x:20,z:3,hide:{x:20,z:3,age:12,next:12,visits:0}})
 g.action('swap','pistol')
 g.action('attack',Math.PI)
 step(g,WAVE_BREAK*60-1)
 assert.equal(p.ammo,6)
 assert.equal(g.waves.breakLeft,1)
 assert.equal(g.enemies.length,0)
 assert.deepEqual(events.filter(e=>['roar','surge'].includes(e.type)),[])
})

test('the last bite and elite cast resolve at 30s and supplies wait for the final kill',()=>{
 const events=[],g=field(events)
 const p=g.p
 Object.assign(p,{x:0,z:7})
 g.t=WAVE_SECONDS-dt
 const site=g.items.shift(),kept=g.items.slice()
 const walker=g.spawn('walker',p.x,p.z+1)
 Object.assign(walker,{victim:0,windup:.001})
 const acid=g.spawn('spitter',p.x+3,p.z)
 Object.assign(acid,{hp:80,cast:.001,aimX:p.x,aimZ:p.z})
 events.length=0
 g.tick(dt)
 assert.equal(g.waves.remaining,0)
 assert.equal(g.waves.quiet,false)
 assert.equal(g.waves.cleared,0)
 assert.equal(p.vaccine,0)
 assert.ok(p.hp<65)
 assert.equal(events.filter(e=>e.type==='spitterBurst').length,1)
 g.action('swap','pistol')
 g.action('attack',0)
 assert.ok(walker.dead)
 step(g,24)
 assert.equal(g.waves.breakLeft,0)
 assert.equal(supplyWave(g),0)
 assert.equal(g.action('supply',{wave:2,kind:'wood'}),false)
 assert.deepEqual(g.enemies.filter(e=>!e.dead),[acid],'gunfire cannot summon more enemies')
 assert.deepEqual(g.items.filter(i=>!i.dropped),kept)
 g.action('attack',Math.PI/2)
 assert.ok(acid.dead)
 g.tick(dt)
 assert.equal(g.waves.cleared,1)
 assert.equal(g.waves.score,700)
 assert.equal(g.waves.breakLeft,WAVE_BREAK)
 assert.equal(supplyWave(g),2)
 assert.ok(kept.every(i=>g.items.includes(i)))
 assert.ok(g.items.some(i=>i.kind===site.kind&&dist(i,site)<.01&&i.id!==site.id))
 step(g,WAVE_BREAK*60-1)
 assert.equal(g.waves.breakLeft,1)
 assert.equal(g.waves.number,1)
 g.tick(dt)
 assert.equal(g.waves.number,2)
 assert.equal(g.waves.calm,WAVE_CALM)
 step(g,WAVE_CALM*60-1)
 assert.equal(g.waves.score,700)
 assert.deepEqual(events.filter(e=>['roar','snarl'].includes(e.type)),[])
 g.tick(dt)
 assert.equal(g.waves.calm,0)
 assert.equal(events.filter(e=>e.type==='roar').length,1)
})

test('surviving enemies close in past the old next-wave boundary without new reinforcements',()=>{
 const g=field(),p=g.p
 Object.assign(p,{x:0,z:6,inv:50})
 const enemy=g.spawn('walker',0,10)
 g.t=WAVE_SECONDS-dt
 g.tick(dt)
 assert.ok(dist(enemy,p)<4,'no retreat when the spawn clock expires')
 step(g,(WAVE_BREAK+WAVE_CALM+1)*60)
 assert.equal(g.waves.number,1)
 assert.equal(g.waves.cleared,0)
 assert.equal(g.waves.quiet,false)
 assert.equal(g.waves.remaining,0)
 assert.equal(supplyWave(g),0)
 assert.deepEqual(g.enemies,[enemy])
 g.action('grenade')
 assert.ok(enemy.dead)
 g.tick(dt)
 assert.equal(g.waves.breakLeft,WAVE_BREAK)
 assert.equal(g.waves.score,600)
 step(g,WAVE_BREAK*60)
 assert.equal(g.waves.number,2)
 assert.equal(g.waves.calm,WAVE_CALM)
})

test('a straggler outside draw distance still counts and pursues the team',()=>{
 const g=field()
 for(const m of g.squad)Object.assign(m,{x:18,z:7+m.slot})
 const enemy=g.spawn('walker',-18,7)
 const distance=dist(g.p,enemy)
 g.t=WAVE_SECONDS-dt
 step(g,12)
 assert.ok(g.enemies.includes(enemy))
 assert.ok(dist(g.p,enemy)<distance)
 assert.equal(g.waves.cleared,0)
 assert.equal(supplyWave(g),0)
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
  for(const m of g.squad)if(m.slot)m.cpu=true
  for(const [i,m] of g.squad.entries())Object.assign(m,{x:i*.1,z:4,cpu:i!==0})
  g.enemies.push=function(e){
   for(const m of g.squad)assert.ok(dist(e,m)>=8)
   return Array.prototype.push.call(this,e)
  }
  g.t=SURGE_AT-dt
  g.tick(dt)
  assert.equal(g.enemies.length,12)
  assert.ok(g.enemies.slice(8).every(e=>e.kind==='walker'&&!e.elite))
  assert.ok([2,3].includes(g.gates.length))
  assert.deepEqual(new Set(g.enemies.map(e=>e.entry)),new Set(g.gates),'the surge uses every fixed entrance')
 }
})

test('CPU teams continue beyond 600s, accelerating each wave and recycling the boss pool',()=>{
 const events=[],g=field(events)
 let lastPressure=-1
 const bosses=[],bursts=[]
 for(let wave=1;wave<=31;wave++){
  events.length=0
  const special=new Set()
  let groups=0,total=0,late=0
  for(let frame=1;frame<=WAVE_CYCLE*60;frame++){
   g.fire=40
   g.tick(dt)
   if(frame<WAVE_CYCLE*60)assert.equal(g.waves.number,wave)
   if(frame>=WAVE_SECONDS*60&&frame<WAVE_CYCLE*60)assert.ok(g.waves.breakLeft>0)
   if(!g.enemies.length)continue
   if(!groups)assert.equal(frame,210)
   groups++
   total+=g.enemies.length
   if(frame>=SURGE_AT*60)late+=g.enemies.length
   for(const e of g.enemies){
    if(e.elite)special.add(e.elite)
    if(wave===1)assert.equal(e.kind,'walker')
    if(wave<3)assert.notEqual(e.kind,'brute')
   }
   // Isolate the spawn schedule from AI combat and the crowd cap.
   g.enemies.length=0
  }
  assert.equal(events.filter(e=>e.type==='surge').length,1)
  assert.ok(late>=total*.6,'most of every wave arrives during the last ten seconds')
  assert.equal(special.size,wave>=5?2:wave>=3?1:0)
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
 assert.equal(bosses.length,56)
 assert.ok(bursts[0]<bursts[9]&&bursts[9]<bursts[29])
 assert.ok(g.t>600)
})

test('late waves respect the crowd cap and do not replace a living boss',()=>{
 const g=field()
 g.t=WAVE_CYCLE*99
 const boss=g.spawn('guard',12,2)
 for(let i=0;i<59;i++)g.spawn('walker',i%10-5,-12-Math.floor(i/10))
 step(g,211)
 assert.equal(g.enemies.length,60)
 assert.ok(g.enemies.includes(boss))
 assert.equal(new Set(g.enemies.filter(e=>e.elite).map(e=>e.elite)).size,3)
})

test('both weapons drop more often on higher waves, and a real pickup equips each',()=>{
 function trial(n){
  const g=field(),found={}
  g.t=(n-1)*WAVE_CYCLE;g.tick(dt)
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
     const {x,z}=p,stock=()=>[p.ammo,p.wood,p.meal,p.oil,p.kit,p.vaccine],before=stock()
     Object.assign(p,{x:box.x,z:box.z,work:0})
     g.action('use')
     assert.deepEqual(stock(),before,'weapon drops must not refill camp supplies')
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
 for(let i=0;i<300;i++){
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

test('a CPU can revive a survivor and keep playing after the last human turns, until full wipe',()=>{
 const g=field(),[me,bot]=g.squad
 Object.assign(me,{hp:0,down:1,turn:6})
 bot.vaccine=1
 g.select(bot)
 assert.ok(g.revive(0))
 step(g,179)
 assert.ok(me.rescue>.98)
 assert.equal(me.hp,0)
 g.tick(dt)
 assert.equal(me.hp,35)
 assert.equal(bot.vaccine,0)
 Object.assign(me,{hp:0,down:1,turn:6})
 for(let i=0;i<WAVE_CYCLE*60;i++){g.enemies.length=0;g.tick(dt)}
 assert.equal(me.eliminated,1)
 assert.equal(g.result,'')
 assert.equal(g.waves.cleared,1)
 assert.equal(g.waves.number,2)
 for(const m of g.squad)if(m!==bot)m.hp=0
 g.tick(dt)
 assert.equal(g.result,'')
 bot.hp=0
 g.tick(dt)
 assert.equal(g.result,'lose')
})

test('starting at the second break, spent camp supplies return out in the woods',()=>{
 const g=field(),camp=g.items.splice(0,4),untouched=g.items.slice()
 const repeated=()=>g.items.filter(i=>!untouched.includes(i))
 g.t=WAVE_SECONDS-dt;g.tick(dt)
 assert.equal(repeated().length,4)
 for(const [i,site] of repeated().entries())assert.ok(dist(site,camp[i])<.01)
 g.items=untouched.slice()
 g.t=WAVE_CYCLE+WAVE_SECONDS-dt;g.tick(dt)
 assert.equal(repeated().length,4)
 assert.deepEqual(repeated().map(i=>i.kind),camp.map(i=>i.kind))
 for(const i of repeated())assert.ok(dist(i,g.fireplace)>8)
 assert.ok(untouched.every(i=>g.items.includes(i)))
})

test('fighting within the fire ring pays much less than leaving it, in solo and co-op',()=>{
 for(const create of [()=>start(),field]){
  function rate(x,z){
   const g=create(),p=g.p
   Object.assign(p,{x,z})
   let supplies=0
   for(let i=0;i<300;i++){
    g.enemies.length=g.items.length=0
    p.grenade=1;p.flashCd=0
    for(let j=0;j<20;j++)g.spawn('walker',x+1,z+.3)
    g.action('grenade')
    supplies+=g.items.filter(i=>i.kind==='ammo'||i.kind==='kit').length
   }
   assert.equal(g.kills,6000)
   return supplies/g.kills
  }
  const camp=rate(0,4),remote=rate(18,16)
  assert.ok(camp>.018&&camp<.043)
  assert.ok(remote>.06&&remote<.10&&remote>camp*1.7)
 }
})

test('a WAVE 3 stake catches up to four clustered attackers and draws their followers',()=>{
 const g=field(),p=g.p
 Object.assign(p,{x:0,z:8,a:0})
 g.t=2*WAVE_CYCLE
 g.action('trap')
 step(g,192)
 const stake=g.traps[0]
 assert.equal(stake.hp,5)
 step(g,19)
 g.enemies.length=0
 const group=[]
 for(let i=0;i<5;i++)group.push(g.spawn('walker',stake.x+.2*i,stake.z+.5))
 const far=g.spawn('walker',stake.x+8,stake.z)
 step(g,1)
 assert.equal(stake.hp,4)
 assert.equal(stake.cd,.45)
 assert.equal(g.kills,4)
 assert.equal(p.kills,4)
 assert.ok(group[4].distraction)
 assert.ok(!far.distraction)
})
