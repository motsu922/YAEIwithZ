'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,dist,DAY,WAVE_CYCLE,WAVE_CALM,OMEN_SECONDS}=require('../simulation.js')
const dt=1/60
const hp={howler:320,charger:340,spitter:280,guard:290,hound:148}
const types=Object.keys(hp)
function checkWave(enemies,size,due,wave=1){
 const elites=enemies.filter(e=>e.elite)
 if(!due){assert.equal(elites.length,0);return}
 const groups=new Set(elites.map(e=>e.elite))
 assert.equal(groups.size,wave>=5?2:1)
 assert.equal(enemies.length,groups.has('hound')?size+1+groups.size:size)
 for(const type of groups){
  assert.ok(types.includes(type))
  const pack=type==='hound',members=elites.filter(e=>e.elite===type)
  assert.equal(members.length,pack?size+2:1)
  for(const e of members){
   assert.equal(e.kind,pack?'runner':'brute')
   assert.equal(e.max,Math.round(hp[type]*(pack?1:size)*(1+.16*Math.max(0,wave-3))))
  }
 }
 return elites[0].elite
}

function field(size=2,trees=[],seed=502,battle=true){
 const events=[],g=start(trees,seed,e=>events.push(e))
 if(size>1){
  g.joinSquad([0,1,2,3].slice(0,size))
  if(battle){g.t=WAVE_CALM;g.tick(dt);g.enemies.length=events.length=0}
  g.squad.forEach((m,i)=>Object.assign(m,{x:i*1.5,z:6,a:0}))
 }
 const count=type=>events.filter(e=>e.type===type).length
 const step=(frames=1,input)=>{for(let i=0;i<frames;i++)g.tick(dt,{},input)}
 return {g,count,step}
}
function calling(size=2){
 const state=field(size),{g,count,step}=state
 const e=g.spawn('howler',0,11)
 assert.equal(e.kind,'brute')
 assert.equal(e.elite,'howler')
 assert.equal(e.howler,true)
 assert.equal(e.max,hp.howler*size)
 step()
 assert.equal(count('howlerCharge'),1)
 assert.ok(Math.abs(e.howl-3)<=dt+1e-7)
 return {...state,e}
}

function solo(day,seed=502){
 const prior=start()
 prior.day=day-1
 prior.result='win'
 return start([],seed,undefined,null,undefined,prior)
}

test('omens vary in spacing and pulse count, always predicting the actual attacker',()=>{
 const counts=new Set(),signatures=new Set(),seen=new Set()
 for(let seed=1;seed<=30;seed++){
  const {g,step}=field(2,[],seed*71837,false)
  g.t=2*WAVE_CYCLE-5.05
  step(2);assert.ok(!g.omen)
  step(2)
  const {flashes,elite,heading}=g.omen
  counts.add(flashes.length);seen.add(elite);signatures.add(flashes.join(','))
  assert.equal(OMEN_SECONDS,8.5)
  assert.ok(g.omen.left>8.48&&g.omen.left<OMEN_SECONDS)
  assert.ok(flashes[0]>WAVE_CALM&&flashes[0]<OMEN_SECONDS&&flashes.at(-1)>.3)
  assert.ok(flashes.slice(1).every((t,i)=>flashes[i]-t>=.7))
  step(508)
  assert.deepEqual(g.omen.flashes,flashes)
  assert.equal(g.omen.heading,heading)
  assert.ok(g.omen.left<.02)
  step()
  assert.ok(!g.omen)
  assert.equal(checkWave(g.enemies,2,true),elite)
  const boss=g.enemies.find(e=>e.elite),p=g.squad[0]
  assert.ok(Math.cos(Math.atan2(boss.x-p.x,boss.z-p.z)-heading)>.96)
 }
 assert.deepEqual(counts,new Set([2,3]))
 assert.deepEqual(seen,new Set(types))
 assert.equal(signatures.size,30)
})
test('the first two waves and a full roster of three living groups have no omen',()=>{
 for(const n of [1,2,5]){
  const {g,step}=field(2,[],123,false)
  if(n===5)for(const [i,type] of ['guard','spitter','howler'].entries())g.spawn(type,i*3,15)
  g.t=(n-1)*WAVE_CYCLE-(n===1?0:5)
  const before=g.enemies.slice()
  for(let i=0;i<(n===1?WAVE_CALM:OMEN_SECONDS)*60;i++){step();assert.ok(!g.omen)}
  assert.deepEqual(g.enemies.filter(e=>e.elite),before)
 }
})
test('solo from day two gets one elite encounter on the first wave after 90s',()=>{
 for(const day of [2,10,50]){
  const g=solo(day)
  let appeared=false,warning,arrival
  assert.equal(g.day,day)
  for(let frame=1;frame<=DAY*60+1;frame++){
   g.fire=50
   g.tick(dt)
   if(g.omen){
    assert.equal(appeared,false)
    if(!warning)assert.ok(g.omen.left>8.46&&g.omen.left<=OMEN_SECONDS)
    assert.ok(!g.omen.partner)
    warning??=g.omen.elite
    arrival??=g.t+g.omen.left
    assert.equal(warning,g.omen.elite)
    assert.ok(Math.abs(g.t+g.omen.left-arrival)<.02)
   }
   if(!g.enemies.length)continue
   const due=!appeared&&frame>90*60
   const type=checkWave(g.enemies,1,due)
   if(due){
    appeared=true
    assert.equal(warning,type)
    assert.ok(Math.abs(g.t-arrival)<.02)
   }
   g.enemies.length=0
  }
  assert.ok(appeared)
  assert.equal(g.result,'win')
 }
})

test('solo day two supports every type and resolves attacks without a team roster',()=>{
 for(const type of types){
  const g=solo(2)
  Object.assign(g.p,{x:0,z:6})
  const e=g.spawn(type,0,11)
  assert.equal(e.elite,type)
  assert.equal(e.max,hp[type])
  for(let frame=0;frame<185;frame++)g.tick(dt)
  if(type==='howler')assert.equal(g.enemies.filter(o=>o.kind==='runner').length,1)
  if(type==='charger')assert.equal(g.p.hp,70)
  if(type==='spitter')assert.equal(g.p.hp,76)
 }
})

test('the first night telegraphs one solo boss at 116s, and dawn still rescues a player who evades it',()=>{
 const {g,step,count}=field(1)
 let warning,arrived
 for(let frame=1;frame<=DAY*60+1;frame++){
  g.fire=50
  step()
  if(g.omen){
   assert.ok(!arrived)
   if(!warning)assert.ok(Math.abs(g.omen.left-OMEN_SECONDS)<dt)
   warning??=g.omen.elite
   assert.equal(g.omen.elite,warning)
   assert.ok(Math.abs(g.t+g.omen.left-116)<1e-6)
  }
  g.enemies=g.enemies.filter(e=>e.elite)
  if(!g.enemies.length)continue
  assert.equal(g.enemies.length,warning==='hound'?2:1)
  const [enemy]=g.enemies
  if(!arrived){
   assert.ok(Math.abs(g.t-116)<=dt)
   assert.equal(enemy.elite,warning)
   assert.equal(count(warning+'Arrive'),1)
   arrived=enemy
   for(const member of g.enemies)member.stun=DAY // Isolate dawn eligibility from attacks.
  }
  assert.equal(enemy,arrived)
 }
 assert.ok(arrived?.hp>0)
 assert.equal(g.kills,0)
 assert.equal(g.result,'win')
})

test('all five first-night draws have reduced health and speed, a pair of hounds or a flash for the guard',()=>{
 const seen=new Set()
 for(let i=1;i<=64&&seen.size<types.length;i++){
  const {g,step}=field(1,[],i*71837)
  g.t=116-OMEN_SECONDS-.025
  step()
  assert.equal(g.omen,null)
  step()
  const {elite}=g.omen
  seen.add(elite)
  for(let frame=0;frame<OMEN_SECONDS*60;frame++){
   g.enemies=g.enemies.filter(e=>e.elite)
   step()
  }
  assert.equal(g.omen,null)
  const bosses=g.enemies.filter(e=>e.elite)
  assert.equal(bosses.length,elite==='hound'?2:1)
  for(const boss of bosses){
   assert.equal(boss.elite,elite)
   assert.equal(boss.max,Math.round(hp[elite]*.65))
   assert.equal(boss.pace,solo(2).spawn(elite,0,11).pace*.85)
  }
  assert.equal(g.p.flashbang,Number(elite==='guard'))
  assert.equal(g.p.vaccine,0)
 }
 assert.deepEqual(seen,new Set(types))
})

test('successive solo nights draw all five bosses before repeats and never repeat at a set boundary',()=>{
 let prior=null
 const nights=[]
 for(let day=1;day<=11;day++){
  const g=start([],502,undefined,null,undefined,prior)
  assert.equal(g.day,day)
  for(let i=0;i<DAY*60+2&&!g.result;i++){
   g.fire=54
   g.tick(dt)
   const boss=g.enemies.find(e=>e.elite)
   if(boss)nights.push(boss.elite)
   g.enemies.length=0
  }
  assert.equal(g.result,'win')
  assert.equal(nights.length,day)
  if(day>1)assert.notEqual(nights[day-1],nights[day-2])
  if(day%5===0)assert.deepEqual(new Set(nights.slice(-5)),new Set(types))
  prior=g
 }
})

test('blocked first-night arrivals retry the announced boss at the next opening',()=>{
 const {g,step}=field(1)
 g.t=115.9
 g.rush=1
 const original=g.solids
 // Block the full depth of each fixed entrance without touching camp.
 const plugs=g.gates.map(o=>({x:o.x-7*Math.sin(o.a),z:o.z-7*Math.cos(o.a),r:6.5}))
 g.solids=original.concat(plugs)
 step()
 const expected=g.omen.elite
 step(10)
 assert.ok(!g.omen&&!g.enemies.some(e=>e.elite))
 g.solids=original
 step(4*60)
 assert.deepEqual(g.enemies.filter(e=>e.elite).map(e=>e.elite),expected==='hound'?[expected,expected]:[expected])
})

test('teams face one group in W3–4 and two each wave from W5',()=>{
 for(const size of [2,3,4]){
  const {g,step}=field(size,[],502,false),seen=new Set()
  let encounters=0
  // Measure the team waves without a crowd cap.
  for(let frame=1;frame<=20*WAVE_CYCLE*60;frame++){
   g.fire=0
   step()
   if(!g.enemies.length)continue
   const wave=g.waves?.number||1
   const scheduled=wave>=3&&frame%(WAVE_CYCLE*60)===WAVE_CALM*60
   checkWave(g.enemies,size,scheduled,wave)
   if(scheduled){
    encounters++
    for(const e of g.enemies)if(e.elite)seen.add(e.elite)
    if(wave===5)assert.equal(seen.size,4)
    if(wave===6)assert.deepEqual(seen,new Set(types))
   }
   g.enemies.length=0
  }
  assert.equal(encounters,18)
  assert.equal(g.result,'')
 }
})

function firstWave(size,index){
 const seed=index*71837
 const g=size===1?solo(2,seed):field(size,[],seed,false).g
 // Skip the earlier scripted rushes, so only the requested wave is present.
 g.rush=g.big=g.last=1
 g.t=size===1?90:2*WAVE_CYCLE+WAVE_CALM
 g.tick(dt)
 const type=checkWave(g.enemies,size,true)
 return {g,type}
}
test('solo and team encounter pools include all five types, with packs sized to the party',()=>{
 for(const size of [1,2,3,4]){
  const first=new Set()
  for(let i=1;i<=64&&first.size<types.length;i++)first.add(firstWave(size,i).type)
  assert.deepEqual(first,new Set(types))
 }
})

test('elite health scales with each squad member except for individual pack animals',()=>{
 for(const size of [2,3,4])for(const type of types){
  const {g}=field(size)
  const e=g.spawn(type,0,11)
  assert.equal(e.max,type==='hound'?hp.hound:hp[type]*size,type+' x '+size)
  assert.equal(e.hp,e.max)
 }
})

test('no elite in the tutorial, no duplicate species on a surviving team boss',()=>{
 const tutorial=start([],502,undefined,null,undefined,null,true)
 for(const type of types){
  tutorial.spawn(type,0,11)
  assert.equal(tutorial.enemies.length,0)
  const {g,count,step}=field()
  const e=g.spawn(type,0,11)
  e.stun=20
  g.t=4*WAVE_CYCLE+WAVE_CALM
  step()
  assert.ok(g.enemies.includes(e))
  assert.equal(g.enemies.filter(i=>i.elite===type).length,1)
  assert.equal(new Set(g.enemies.filter(i=>i.elite).map(i=>i.elite)).size,3)
  assert.equal(count('howlerCall'),0)
 }
})

test('new and surviving bosses gain health and pace by wave without erasing damage',()=>{
 for(const type of types){
  const {g,step}=field(2,[],502,false)
  g.t=2*WAVE_CYCLE;step()
  const survivor=g.spawn(type,0,19)
  const base=survivor.max,pace=survivor.pace
  assert.equal(base,hp[type]*(type==='hound'?1:2))
  survivor.hp=base/2
  for(const wave of [4,5,10,40,100]){
   const previous={hp:survivor.hp,max:survivor.max,pace:survivor.pace,speed:survivor.speed}
   g.t=(wave-1)*WAVE_CYCLE;step()
   const fresh=g.spawn(type,6,19)
   assert.equal(fresh.max,Math.round(base*(1+.16*(wave-3))))
   assert.equal(fresh.hp,fresh.max)
   assert.equal(survivor.max,fresh.max)
   assert.equal(survivor.hp,Math.round(previous.hp*fresh.max/previous.max))
   assert.equal(survivor.pace,fresh.pace)
   assert.ok(fresh.pace>previous.pace&&fresh.pace<1.5*pace)
   // Beyond all cast ranges, both should actually cover more ground.
   g.t=(wave-1)*WAVE_CYCLE+WAVE_CALM;step()
   assert.ok(survivor.speed>previous.speed)
   assert.ok(Math.abs(survivor.speed-fresh.speed)<1e-6)
   g.enemies=[survivor]
  }
 }
})

test('charging requires a survivor within six metres and a clear sightline',()=>{
 for(const covered of [false,true]){
  const {g,step,count}=field(2,covered?[{x:.35,z:8.5,r:.9}]:[])
  const e=g.spawn('howler',0,covered?11:12.5)
  step()
  assert.equal(count('howlerCharge'),0)
  assert.ok(!e.howl)
  Object.assign(e,{x:3,z:11})
  step()
  assert.equal(count('howlerCharge'),1)
 }
})

test('a three-second howl calls one runner per member, outside every survivor’s safe radius',()=>{
 for(const size of [2,3,4]){
  const {g,count,step,e}=calling(size)
  step(179)
  assert.ok(e.howl>0)
  assert.equal(g.enemies.length,1)
  step()
  assert.equal(count('howlerCall'),1)
  assert.equal(e.howl,0)
  const arrivals=g.enemies.filter(enemy=>enemy.kind==='runner')
  assert.equal(arrivals.length,size)
  for(const runner of arrivals)for(const m of g.squad)assert.ok(dist(m,runner)>=8)
 }
})

test('a call can fill the last crowd slot but cannot exceed it',()=>{
 const {g,step,count}=calling()
 for(let i=0;i<28;i++)g.spawn('walker',i%7*2-6,-8-2*Math.floor(i/7)).stun=10
 step(185)
 assert.equal(count('howlerCall'),1)
 assert.equal(g.enemies.length,30)
 assert.equal(g.enemies.filter(e=>e.kind==='runner').length,1)
})

test('two axe hits below 90 damage interrupt only if different teammates land them',()=>{
 for(const cooperate of [false,true]){
  const {g,step,count,e}=calling()
  for(const hitter of [0,cooperate?1:0]){
   g.select(g.squad[hitter])
   Object.assign(g.p,{x:e.x,z:e.z-1.6})
   g.action('attack',0)
   step(32)
  }
  assert.equal(e.max-e.hp,76)
  assert.equal(count('howlerStop'),Number(cooperate))
  assert.equal(e.howl===0,cooperate)
  step(145)
  assert.equal(count('howlerCall'),Number(!cooperate))
 }
})

test('a lone shooter can interrupt by dealing enough damage, or a flashbang can silence it immediately',()=>{
 for(const flash of [false,true]){
  const {g,e,step,count}=calling()
  if(flash){
   g.p.flashbang=1
   g.action('flashbang')
   assert.equal(g.p.flashbang,0)
   assert.ok(e.blind>0)
  }else{
   g.action('swap','pistol')
   g.action('attack',0)
   assert.equal(e.max-e.hp,87)
   step(23)
   assert.ok(e.howl>0)
   g.action('attack',0)
  }
  assert.ok(e.hp>0)
  assert.equal(e.howl,0)
  assert.equal(count('howlerStop'),1)
  step(190)
  assert.equal(count('howlerCall'),0)
 }
})

function casting(type,size=2){
 const state=field(size),{g,step}=state
 const e=g.spawn(type,0,11)
 assert.equal(e.elite,type)
 assert.equal(e.kind,'brute')
 step()
 assert.ok(Math.abs(e.cast-(type==='charger'?1.6:2.3))<=dt+1e-7)
 return {...state,e}
}

test('Charger locks an eight-metre lane for 1.6 seconds and hits once unless sidestepped',()=>{
 for(const dodge of [false,true]){
  const {g,e,step}=casting('charger')
  const [target,other]=g.squad
  const lane=[e.aimX,e.aimZ]
  assert.ok(Math.abs(e.aimX)<1e-6&&Math.abs(e.aimZ-3)<1e-6)
  step(55,dodge?{0:{x:-1}}:{})
  if(dodge)assert.ok(target.x<-2)
  step(40)
  assert.ok(e.cast>0)
  assert.deepEqual([e.aimX,e.aimZ],lane)
  assert.equal(target.hp,100)
  step(43)
  assert.equal(target.hp,dodge?100:70)
  assert.equal(other.hp,100)
  assert.ok(Math.abs(e.x)<.1&&Math.abs(e.z-3)<.3)
 }
})

test('Spitter marks a fixed point, so walking away avoids a 2.35m blast that can hit multiple teammates',()=>{
 for(const dodge of [false,true]){
  const {g,e,step}=casting('spitter',3)
  const [target,near,far]=g.squad
  near.x=2.34
  Object.assign(far,{x:0,z:3.64})
  assert.deepEqual([e.aimX,e.aimZ],[target.x,target.z])
  step(60,dodge?{0:{x:-1}}:{})
  step(77)
  assert.deepEqual([e.aimX,e.aimZ],[0,6])
  assert.ok(e.cast>0)
  assert.deepEqual(g.squad.map(m=>m.hp),[100,100,100])
  step(2)
  assert.deepEqual(g.squad.map(m=>m.hp),[dodge?100:76,76,100])
 }
})

test('flashbangs interrupt both the charge and the spit before either can land',()=>{
 for(const type of ['charger','spitter']){
  const {g,e,step}=casting(type)
  step(60)
  g.p.flashbang=1
  g.action('flashbang')
  assert.ok(e.blind>0)
  assert.equal(e.cast,0)
  step(150)
  assert.deepEqual(g.squad.map(m=>m.hp),[100,100])
  assert.equal(e.z,11)
 }
})

test('Guard gives a flashbang to each standing survivor, including those who already have one',()=>{
 const {g}=field(4)
 g.squad[1].flashbang=2
 Object.assign(g.squad[2],{hp:0,down:1})
 g.spawn('guard',0,11)
 assert.deepEqual(g.squad.map(m=>m.flashbang),[1,3,0,1])
 const single=solo(2)
 single.spawn('guard',0,11)
 assert.equal(single.p.flashbang,1)
})

test('Guard reduces damage from every direction and source by 95% until flashed',()=>{
 for(const source of ['front','rear','axe','trap','grenade'])for(const flash of [false,true]){
  const {g,step}=field()
  const e=g.spawn('guard',0,11)
  e.a=source==='rear'?0:Math.PI
  if(flash){
   g.action('flashbang')
   assert.ok(e.blind>0)
   step(31)
  }
  if(source==='grenade')g.action('grenade')
  else if(source==='axe'){
   g.p.z=9.5
   g.action('attack',0)
  }else if(source==='trap'){
   g.traps.push({x:e.x,z:e.z,id:999,hp:2,cd:0})
   step()
  }else{
   g.action('swap','pistol')
   g.action('attack',0)
  }
  const damage={front:87,rear:87,axe:38,trap:70,grenade:180}[source]
  assert.equal(e.max-e.hp,flash?damage:Math.max(1,Math.round(damage*.05)),source)
 }
})

test('a hound accelerates at close range and a bite never spends a vaccine or infects a downed teammate',()=>{
 for(const lethal of [false,true]){
  const {g,step}=field()
  const [victim,other]=g.squad
  Object.assign(victim,{hp:lethal?18:100,vaccine:1})
  other.x=10
  const e=g.spawn('hound',0,16)
  step()
  assert.ok(e.speed>=4&&e.speed<5)
  let fastest=0
  for(let i=0;i<240&&victim.hp===(lethal?18:100);i++){
   step()
   fastest=Math.max(fastest,e.speed)
  }
  assert.ok(fastest>6.5)
  assert.equal(victim.hp,lethal?0:82)
  assert.equal(victim.vaccine,1)
  assert.equal(victim.turn,0)
  if(lethal){
   assert.equal(victim.down,1)
   g.enemies=[]
   step(420)
   assert.ok(!victim.feral)
   assert.ok(!g.enemies.some(i=>i.feralSlot===victim.slot))
  }
 }
})

function checkRewards(drops){
 assert.equal(drops.length,1)
 const [drop]=drops
 assert.ok(drop.dropped)
 if(drop.kind==='cache'){
  assert.ok(['shotgun','rifle'].includes(drop.weapon))
  assert.ok(!drop.vaccine)
 }else assert.ok(['ammo','kit'].includes(drop.kind))
}

test('a scheduled pack gives one reward only after the final hound dies',()=>{
 let g
 for(let i=1;i<=64;i++){
  const wave=firstWave(3,i)
  if(wave.type==='hound'){g=wave.g;break}
 }
 assert.ok(g)
 const pack=g.enemies.slice(),existing=new Set(g.items)
 assert.equal(pack.length,5)
 for(const [index,e] of pack.entries()){
  Object.assign(e,{hp:1,x:0,z:7.5})
  g.p.cool=0
  g.action('attack',0)
  assert.ok(e.dead)
  assert.equal(g.kills,index+1)
  const drops=g.items.filter(i=>!existing.has(i))
  if(index===pack.length-1)checkRewards(drops)
  else assert.deepEqual(drops,[])
 }
})

test('every elite kill cancels the attack and drops one reward exactly once',()=>{
 for(const type of types){
  const {g,step,count}=field()
  const e=g.spawn(type,0,11)
  step()
  const existing=new Set(g.items)
  e.hp=1
  const [host,guest]=g.squad
  g.select(guest);g.action('swap','pistol')
  g.action('attack',Math.atan2(e.x-guest.x,e.z-guest.z))
  assert.ok(e.dead)
  step(200)
  if(type==='howler')assert.equal(count('howlerKill'),1)
  assert.equal(count('howlerCall'),0)
  assert.deepEqual([host.hp,guest.hp],[100,100])
  assert.deepEqual([host.kills,guest.kills,g.kills],[0,1,1])
  const drops=g.items.filter(item=>!existing.has(item))
  checkRewards(drops)
  for(const drop of drops)assert.ok(dist(drop,e)<3)
 }
})
