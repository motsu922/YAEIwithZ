'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,DAY,WAVE_SECONDS,WAVE_CYCLE,WAVE_CALM,SURGE_AT,dist}=require('../simulation.js')
const dt=1/60

function field(size,seed=502){
 const g=start([],seed)
 if(size>1)g.joinSquad([0,1,2,3].slice(0,size))
 return g
}

function night(size,seconds=DAY){
 const g=field(size),waves=[]
 for(let frame=1;frame<=seconds*60;frame++){
  g.fire=50
  g.tick(dt)
  if(!g.enemies.length)continue
  waves.push({frame,kinds:g.enemies.map(e=>e.kind),pack:g.enemies.some(e=>e.elite==='hound')})
  g.enemies.length=0 // Measure scheduled arrivals independently of the crowd cap.
 }
 return waves
}

test('solo adds 19 walkers to the first night without moving the scripted rushes',()=>{
 const solo=night(1)
 assert.equal(solo.reduce((sum,w)=>sum+w.kinds.length,0),61)
 assert.equal(solo.filter(w=>w.kinds.length===2&&w.kinds[1]==='walker'&&Math.abs(w.frame-151*60)>1).length,19)
 for(const [second,kinds] of [[9,['walker']],[62,['runner']],[116,['brute']],[151,['runner','walker']]]){
  const wave=solo.find(w=>Math.abs(w.frame-second*60)<=1)
  assert.deepEqual(wave?.kinds.slice().sort(),kinds.sort(),`at ${second}s`)
 }
})

test('two sparse attacks lead up to a triple assault and late reinforcements',()=>{
 for(const size of [2,3,4]){
  const waves=night(size,3*WAVE_CYCLE)
  for(let i=0;i<2;i++){
   const start=i*WAVE_CYCLE*60
   const groups=waves.filter(w=>w.frame>start&&w.frame<start+WAVE_SECONDS*60)
   assert.equal(waves.filter(w=>w.frame>=start+WAVE_SECONDS*60&&w.frame<=start+WAVE_CYCLE*60).length,0)
   const early=groups.filter(w=>w.frame<start+SURGE_AT*60)
   const late=groups.slice(early.length)
   assert.deepEqual(early.map(w=>w.frame-start),[WAVE_CALM*60,13*60])
   assert.equal(late[0].frame,start+20*60)
   assert.equal(late[0].kinds.length,3*size)
   assert.equal(late.length,3+i)
   if(!i)assert.deepEqual(late.map(w=>w.frame),[1200,1290,1440])
   const expected=i?[1,2,3,1,2,1]:[1,2,3,1,2]
   assert.deepEqual(groups.map(group=>group.kinds.length),expected.map(count=>count*size))
   for(const group of [groups[1],groups[2],groups[4]])
    assert.ok(group.kinds.slice(-size).every(kind=>kind==='walker'))
   assert.equal(groups.reduce((sum,w)=>sum+w.kinds.length,0),(9+i)*size)
  }
 }
})

test('wave three surges before a team can clear each previous attack',()=>{
 for(const size of [2,3,4]){
  const arrival=night(size,3*WAVE_CYCLE).filter(w=>w.frame>2*WAVE_CYCLE*60)
  const late=arrival.filter(w=>w.frame>=(2*WAVE_CYCLE+SURGE_AT)*60)
  assert.equal(arrival[0].frame,(2*WAVE_CYCLE+WAVE_CALM)*60)
  assert.equal(late[0].kinds.length,4*size)
  assert.ok(late.reduce((n,w)=>n+w.kinds.length,0)>=15*size)
  assert.ok(arrival.reduce((n,w)=>n+w.kinds.length,0)>=22*size)
  assert.equal(arrival.filter(w=>w.frame>=(2*WAVE_CYCLE+WAVE_SECONDS)*60).length,0)
 }
})

test('the first boss waves soften the crowd around the fire and give longer bite warnings',()=>{
 function rates(n,fire,kind){
  const g=field(2)
  g.t=(n-1)*WAVE_CYCLE+4
  g.tick(dt)
  g.enemies=[]
  g.fire=fire
  Object.assign(g.squad[0],{x:-1.8,z:8})
  Object.assign(g.squad[1],{x:8,z:8})
  const e=g.spawn(kind,-1.8,5.3)
  g.tick(dt)
  assert.ok(e.speed>0)
  return e
 }
 let previous=0
 for(let n=3;n<=8;n++){
  const walker=rates(n,40,'walker'),fieldSpeed=rates(n,0,'walker').speed
  const factor=walker.speed/fieldSpeed
  const grace=Math.max(0,(7-n)/4)
  assert.ok(Math.abs(factor-(.82-.14*grace))<1e-6)
  assert.ok(n>7?factor>=previous-1e-6:factor>previous)
  assert.ok(Math.abs(walker.wind-.76*(.70+.10*grace))<1e-6)
  previous=factor
  assert.ok(Math.abs(rates(n,40,'hound').speed/rates(n,0,'hound').speed-.82)<1e-6)
 }
})

test('team waves continue past three and six minutes with increasing frequency',()=>{
 const waves=night(2,12*WAVE_CYCLE)
 // Compare complete cycles to avoid counting an extra burst in one interval.
 const pair=start=>waves.filter(w=>w.frame>start*WAVE_CYCLE*60&&w.frame<=(start+2)*WAVE_CYCLE*60)
 const opening=pair(0),middle=pair(5),late=pair(10)
 assert.ok(middle.length>opening.length,`wave counts: ${opening.length} then ${middle.length}`)
 assert.ok(late.length>middle.length,`wave counts: ${middle.length} then ${late.length}`)
 for(const wave of [...middle,...late]){
  if(wave.frame%(WAVE_CYCLE*60)===SURGE_AT*60)assert.ok(wave.kinds.length>=4)
  else if(wave.pack)assert.equal(wave.kinds.length,5)
  else if(wave.kinds.length===4)assert.deepEqual(wave.kinds.slice(2),['walker','walker'])
  else assert.equal(wave.kinds.length,2)
 }
})

test('late joins and disconnects resize the next wave, while a downed teammate still counts',()=>{
 const g=field(1)
 function wave(second,count){
  const previous=g.enemies.slice()
  g.t=second
  g.tick(dt)
  assert.equal(g.enemies.length,previous.length+count,`at ${second}s`)
  for(const e of previous)assert.ok(g.enemies.includes(e))
 }
 wave(9,1)
 g.joinSquad([0,1],true)
 wave(19,2)
 g.addMember(3)
 Object.assign(g.squad[1],{hp:0,down:1,turn:5})
 wave(29,9) // A double assault plus an extra rank, including the downed seat.
 g.squad=g.squad.filter(m=>m.slot!==1)
 wave(38,4) // Two active seats, one ordinary group plus its extra walkers.
 g.squad=g.squad.filter(m=>m.slot===0)
 wave(44,0) // Losing a seat cannot remove the remaining attackers.
 assert.equal(g.enemies.length,16)
 assert.ok(g.waves.overtime)
 g.enemies.length=0
 g.tick(dt)
 assert.equal(g.waves.breakLeft,10)
 const start=g.waves.origin+WAVE_CYCLE
 wave(start,0)
 wave(start+WAVE_CALM,1)
})

test('normal waves fill only the remaining slots up to 15 per member and never cull on disconnect',()=>{
 for(const size of [1,2,3,4]){
  const g=field(size),cap=15*size
  for(let i=0;i<cap-1;i++)g.spawn('walker',i%10-5,-6-Math.floor(i/10)).stun=2
  g.t=9;g.tick(dt)
  assert.equal(g.enemies.length,cap)
  const ids=g.enemies.map(e=>e.id)
  g.t=19;g.tick(dt)
  assert.deepEqual(g.enemies.map(e=>e.id),ids)
  if(size>1){
   g.squad=g.squad.slice(0,1)
   g.t=29;g.tick(dt)
   assert.deepEqual(g.enemies.map(e=>e.id),ids)
  }
 }
})

test('new arrivals keep eight metres clear of every live teammate, including those away from the host',()=>{
 for(let seed=1;seed<=12;seed++){
  const g=field(4,seed)
  const positions=[[-5,-5],[5,-5],[5,5],[-5,5]]
  g.squad.forEach((m,i)=>{[m.x,m.z]=positions[i]})
  // Check the actual spawn before pursuit and collision separation move the crowd.
  let checked=0
  g.enemies.push=function(e){
   for(const m of g.squad)assert.ok(dist(e,m)>=8,`seed ${seed}, slot ${m.slot}`)
   checked++
   return Array.prototype.push.call(this,e)
  }
  g.t=9;g.tick(dt)
  assert.equal(checked,4)
 }
})

test('walkers and runners take two normal axe hits or one firearm hit on every day and wave',()=>{
 for(const mode of ['first','day50','wave3','wave80']){
  for(const weapon of ['axe','pistol','rifle','shotgun'])for(const kind of ['walker','runner']){
   const prior=mode==='day50'?Object.assign(start(),{day:49,result:'win'}):null
   const g=start([],502,()=>{},null,undefined,prior)
   if(mode.startsWith('wave')){
    g.joinSquad([0,1])
    g.t=(Number(mode.slice(4))-1)*WAVE_CYCLE+4
    g.tick(dt)
    g.enemies=[]
    Object.assign(g.squad[1],{x:-5,z:-4})
   }
   const p=g.p
   Object.assign(p,{x:0,z:5,a:0,rounds:1,shells:1,ammo:1})
   if(!p.arsenal.includes(weapon))p.arsenal.push(weapon)
   g.action('swap',weapon)
   assert.equal(p.weapon,weapon)
   const e=g.spawn(kind,0,weapon==='axe'?6.5:12)
   g.noise=10
   g.action('attack',0)
   if(weapon==='axe'){
    assert.ok(!e.dead&&e.hp>0&&e.hp<e.max,mode+' first swing on '+kind)
    assert.deepEqual([g.kills,p.kills],[0,0])
    for(let frame=0;frame<30;frame++)g.tick(dt)
    g.action('attack',0)
   }
   assert.ok(e.dead,mode+' '+weapon+' '+kind)
   assert.equal(g.kills,1)
   assert.equal(p.kills,1)
  }
 }
})

test('larger infected and hounds still take several regular hits',()=>{
 const g=field(2)
 for(const kind of ['brute','hound','howler','spitter','guard','charger']){
  const e=g.spawn(kind,0,6)
  assert.ok(e.hp>87,kind)
 }
})
