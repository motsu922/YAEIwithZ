'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,DAY,WAVE_SECONDS,WAVE_BREAK,WAVE_CYCLE,WAVE_CALM,TURN_SECONDS,FERAL_SECONDS,maxSquadEnemies,dist}=require('../simulation.js')
function field(n=2,trees=[]){
 const events=[],g=start(trees,502,e=>events.push(e))
 g.joinSquad([0,1,2,3].slice(0,n))
 g.squad.forEach((m,i)=>Object.assign(m,{x:0,z:6+1.5*i,a:0}))
 const time=(count,keys={})=>{for(let i=0;i<count;i++)g.tick(1/60,{},keys)}
 return {g,events,time,team:g.squad}
}
test('only two through four distinct members, one clock, individual supplies and a searchable vaccine',()=>{
 for(const invalid of [[0],[0,0],[0,4],[0,1,2,3,4]])assert.throws(()=>start().joinSquad(invalid))
 const {g,time,team:[a,b,c,d]}=field(4)
 assert.equal(start().p.vaccine,0)
 assert.deepEqual(g.squad.map(m=>m.vaccine),[1,1,1,1])
 assert.ok(g.items.some(i=>i.kind==='cache'&&i.vaccine))
 assert.equal(g.give(b.slot,'vaccine'),false)
 assert.ok(g.give(b.slot,'wood'))
 assert.equal(a.wood,0);assert.equal(b.wood,2)
 assert.equal(g.give(b.slot,'wood'),false)
 assert.equal(g.give(c.slot,'kit'),false)
 assert.equal(g.give(b.slot,'hp'),false)
 assert.equal(g.give(a.slot,'meal'),false)
 g.select(d);g.action('lantern');g.select(a)
 time(60,{1:{x:1},2:{x:-1}})
 assert(Math.abs(g.t-1)<1e-7&&Math.abs(g.fire-53)<1e-6)
 assert.ok(b.x>3&&c.x<-3&&a.x===0&&a.oil>d.oil)
 assert.ok(g.items.length>0)
})
test('ammo gifts move one unit per tap without granting the matching gun',()=>{
 for(const key of ['ammo','shells','rounds']){
  const {g,team:[a,b,c]}=field(3)
  a[key]=2;b[key]=0
  const arsenal=b.arsenal.slice()
  assert.equal(g.give(a.slot,key),false)
  assert.equal(g.give(c.slot,key),false,'out of reach')
  b.hp=0
  assert.equal(g.give(b.slot,key),false,'downed recipient')
  b.hp=100
  assert.equal(g.give(b.slot,key),true)
  assert.deepEqual([a[key],b[key]],[1,1])
  assert.equal(g.give(b.slot,key),true)
  assert.equal(g.give(b.slot,key),false,'empty stock')
  assert.deepEqual([a[key],b[key]],[0,2])
  assert.deepEqual(b.arsenal,arsenal)
 }
})
test('only the finishing player earns each kill, including multiple victims of one grenade',()=>{
 const {g,team:[a,b]}=field()
 assert.deepEqual([a.kills,b.kills,g.kills],[0,0,0])
 const tank=g.spawn('brute',1,6)
 g.action('attack',Math.PI/2)
 assert.ok(tank.hp>0&&tank.hp<tank.max)
 assert.deepEqual([a.kills,b.kills,g.kills],[0,0,0])
 g.spawn('runner',-1,7)
 g.select(b);g.action('grenade')
 assert.deepEqual([a.kills,b.kills,g.kills],[0,2,2])
})
test('a delayed trap kill belongs to its builder, not the last player processed',()=>{
 const {g,time,team:[a,b,c]}=field(3)
 g.select(b);g.action('trap');g.select(a)
 time(192)
 const [trap]=g.traps
 g.spawn('walker',trap.x,trap.z)
 time(1)
 assert.deepEqual([a.kills,b.kills,c.kills,g.kills],[0,1,0,1])
 g.squad=[a,c]
 const replacement=g.addMember(b.slot)
 time(40)
 g.spawn('walker',trap.x,trap.z)
 time(1)
 assert.deepEqual([a.kills,replacement.kills,c.kills,g.kills],[0,0,0,2])
})
test('drop-ins exclude solo kills and a reused seat starts fresh without changing the team total',()=>{
 const g=start()
 g.spawn('walker',1,4)
 g.action('grenade')
 g.tick(1/60)
 g.joinSquad([0,1],true)
 const [host,guest]=g.squad
 assert.deepEqual([host.kills,guest.kills,g.waves.kills,g.kills],[0,0,0,1])
 g.spawn('runner',-1,5)
 g.select(guest);g.action('grenade');g.select(host)
 assert.deepEqual([host.kills,guest.kills,g.waves.kills,g.kills],[0,1,1,2])
 g.squad=[host]
 const replacement=g.addMember(1)
 assert.deepEqual([host.kills,replacement.kills,g.waves.kills,g.kills],[0,0,1,2])
})
test('friendly shots deal 30% to the first teammate on the ray, without kill credit',()=>{
 for(const [gun,damage] of [['pistol',26],['shotgun',72],['rifle',20]]){
  const {g,time,team:[a,b,c],events}=field(3)
  Object.assign(a,{arsenal:['axe',gun],shells:2,rounds:2})
  g.action('swap',gun)
  assert.ok(g.risk(0))
  g.action('attack',0)
  assert.equal(b.hp,100-damage)
  time(13)
  const shots=gun==='rifle'?3:1
  assert.deepEqual([b.hp,b.down,b.turn,b.vaccine,b.biterId],[100-shots*damage,0,0,1,null])
  assert.deepEqual([a.hp,c.hp,g.kills,a.kills],[100,100,0,0])
  assert.deepEqual(events.filter(e=>e.type==='friendly'),
   Array(shots).fill({type:'friendly',slot:0,victim:1,damage,fatal:false}))
 }
})
test('a point-blank shotgun blast can still down a teammate without consuming a vaccine',()=>{
 const {g,team:[a,b],events}=field()
 Object.assign(a,{arsenal:['axe','shotgun'],shells:1})
 b.z=a.z+.9
 g.action('swap','shotgun');g.action('attack',0)
 assert.deepEqual([b.hp,b.down,b.turn,b.vaccine,g.kills],[0,1,TURN_SECONDS,1,0])
 assert.deepEqual(events.filter(e=>e.type==='friendly'),
  [{type:'friendly',slot:0,victim:1,damage:100,fatal:true}])
})
test('cover, range, nearer enemies, axes and the direction of fire matter',()=>{
 for(const cause of ['tree','infected','range','behind','axe']){
  const {g,team:[a,b]}=field(2,cause==='tree'?[{x:0,z:6.75,r:.2}]:[])
  if(cause==='range')b.z=25
  if(cause==='behind')b.z=4
  if(cause==='infected')g.spawn('walker',0,6.8)
  if(cause!=='axe')g.action('swap','pistol')
  assert.equal(g.risk(0),false,cause)
  g.action('attack',0)
  assert.equal(b.hp,100,cause)
 }
})
test('a vaccine is spent only on completed rescue, not on a tap, interruption, or duplicate help',()=>{
 const {g,time,team:[a,b,c]}=field(3)
 b.hp=26
 g.action('swap');g.action('attack',0)
 a.vaccine=0
 assert.equal(g.revive(1),false)
 a.vaccine=1
 time(24)
 assert.ok(g.revive(1))
 g.select(c);assert.equal(g.revive(1),false)
 g.select(a);time(18)
 assert.ok(b.rescue>0)
 time(1,{0:{x:1}})
 assert.equal(a.vaccine,1);assert.equal(b.rescue,0)
 assert.ok(g.revive(1));time(179)
 assert.equal(b.hp,0);assert.equal(a.vaccine,1)
 time(1)
 assert.equal(a.vaccine,0);assert.equal(c.vaccine,1)
 assert.equal(b.hp,35);assert.equal(b.down,0)
 assert.ok(b.inv>0)
 time(150)
 assert.ok(!b.feral)
})
test('only the patient receiving an injection pauses, even in the last second, and interruption resumes the timer',()=>{
 const {g,time,team:[a,b,c]}=field(3)
 g.t=WAVE_CALM;time(1);g.enemies=[]
 for(const m of [b,c])Object.assign(m,{hp:0,down:1,turn:.8})
 assert.ok(g.revive(b.slot))
 time(45)
 assert.equal(b.turn,.8)
 assert.ok(c.turn>0&&c.turn<.06)
 time(1,{0:{x:1}})
 assert.equal(b.rescue,0)
 assert.ok(Math.abs(b.turn-(.8-1/60))<1e-7)
 assert.equal(a.vaccine,1)
 c.turn=10
 const left=b.turn
 assert.ok(g.revive(b.slot))
 time(179)
 assert.equal(b.turn,left)
 assert.ok(b.rescue>.99&&b.down&&!b.feral)
 time(1)
 assert.deepEqual([b.hp,b.turn,b.rescue,b.down,a.vaccine],[35,0,0,0,0])
})
test('a turned teammate survives a grenade but never leaves a revivable body when killed',()=>{
 const {g,time,team:[a,b],events}=field()
 g.t=WAVE_CALM;time(1);g.enemies.length=0
 const attacker=g.spawn('walker',0,8.4)
 time(60)
 assert.equal(b.hp,65);assert.equal(b.vaccine,0);assert.equal(b.down,0)
 for(let i=0;i<180&&!b.down;i++)time(1)
 assert.equal(b.hp,0);assert.equal(b.turn,TURN_SECONDS-1/60)
 assert.equal(b.biterId,attacker.id)
 assert.equal(b.eliminated,0)
 g.enemies=g.enemies.filter(e=>e!==attacker)
 a.z=3
 time(12*60-2)
 assert.ok(b.turn>0&&!b.feral)
 time(1)
 const mutant=g.enemies.find(e=>e.feralSlot===1)
 assert.ok(mutant&&mutant.hp>180&&mutant.pace>3)
 // A second group has spawned during the longer countdown. Isolate the mutant for kill credit.
 g.enemies=[mutant]
 assert.equal(b.feral,1)
 assert.equal(b.eliminated,1)
 const before=dist(a,mutant)
 time(44)
 assert.ok(dist(a,mutant)<before)
 assert.ok(dist(b,mutant)<.01)
 a.z=mutant.z-1.6
 assert.equal(g.revive(1),false)
 g.action('grenade');assert.ok(mutant.hp>0)
 g.action('swap');g.action('attack',0)
 time(1)
 assert.equal(b.feral,0);assert.equal(b.down,1);assert.equal(b.turn,0)
 assert.equal(g.enemies.filter(e=>e.feralSlot!=null).length,0)
 a.z=b.z-1.65
 g.enemies=[]
 time(28)
 assert.equal(g.revive(1),false)
 time(180)
 assert.equal(b.hp,0);assert.equal(b.eliminated,1);assert.equal(a.vaccine,1)
 assert.equal(g.kills,1)
 assert.equal(events.filter(e=>e.type==='contained'&&e.victim===1).length,1)
})
test('a rescue started seven seconds after the bite still clears the camera target and cancels conversion',()=>{
 const {g,time,team:[a,b]}=field()
 b.vaccine=0
 g.t=WAVE_CALM;time(1);g.enemies.length=0
 const attacker=g.spawn('walker',0,8.4)
 time(60)
 assert.equal(b.biterId,attacker.id)
 g.enemies=[]
 time(7*60)
 assert.ok(b.turn>3&&b.turn<5)
 assert.ok(g.revive(1))
 time(180)
 assert.equal(b.hp,35)
 assert.equal(b.biterId,null)
 time(200)
 assert.ok(!b.eliminated&&!b.feral&&!b.turn)
})
test('a pending conversion delays the break until the mutant expires, with no drops, kill or blocking body',()=>{
 const {g,time,team:[a,b],events}=field()
 g.t=WAVE_SECONDS-1/60;a.inv=60
 Object.assign(b,{hp:0,down:1,turn:.5})
 a.vaccine=1
 time(29)
 assert.ok(b.turn>0&&!b.feral)
 assert.equal(g.waves.breakLeft,0)
 assert.equal(g.waves.quiet,false)
 assert.equal(g.enemies.length,0)
 time(1)
 const e=g.enemies.find(m=>m.feralSlot===b.slot)
 assert.equal(e.feralLeft,FERAL_SECONDS)
 e.stun=50
 const before=g.items.slice()
 time(FERAL_SECONDS*60-1)
 assert.equal(g.waves.cleared,0)
 assert.equal(g.waves.breakLeft,0)
 assert.equal(g.waves.quiet,false)
 assert.ok(g.enemies.includes(e))
 time(1)
 assert.ok(!g.enemies.includes(e))
 assert.equal(b.eliminated,1)
 assert.equal(b.feral,0)
 assert.equal(g.revive(1),false)
 assert.equal(g.kills,0)
 assert.deepEqual(g.items,before)
 assert.equal(events.filter(e=>e.type==='contained'&&e.victim===1).length,1)
 time(1)
 assert.equal(g.waves.cleared,1)
 assert.equal(g.waves.breakLeft,WAVE_BREAK)
 assert.equal(g.waves.score,500)
 Object.assign(b,{x:a.x,z:a.z+1.06})
 g.action('barricade')
 assert.equal(g.holding?.key,'barricade')
})
test('a hound victim cannot deadlock a wave, but an active injection may finish past the rescue window',()=>{
 for(const rescuing of [false,true]){
  const {g,time,team:[medic,patient]}=field()
  g.t=WAVE_SECONDS-1/60
  Object.assign(patient,{hp:0,down:1,turn:0})
  medic.vaccine=Number(rescuing)
  time(TURN_SECONDS*60)
  assert.ok(g.waves.overtime)
  assert.equal(patient.feral,0)
  if(rescuing){
   assert.ok(g.revive(patient.slot))
   time(179)
   assert.ok(g.waves.overtime&&patient.rescue>.99)
   time(1)
   assert.equal(patient.hp,35)
  }
  time(1)
  assert.equal(g.waves.breakLeft,WAVE_BREAK)
  assert.equal(g.waves.cleared,1)
  assert.equal(patient.eliminated,0)
  assert.equal(patient.down,Number(!rescuing))
  assert.equal(medic.vaccine,0)
 }
})
test('a transformed guest leaving preserves the threat without linking it to a replacement player',()=>{
 const {g,time,team:[a,b],events}=field()
 g.t=WAVE_CALM
 Object.assign(b,{hp:0,down:1,turn:.01})
 time(1)
 const e=g.enemies.find(m=>m.feralSlot===1)
 g.detachFeral(1)
 g.squad=[a]
 const fresh=g.addMember(1)
 a.inv=fresh.inv=60
 assert.equal(e.feralSlot,null)
 assert.equal(fresh.eliminated,0)
 assert.equal(fresh.biterId,null)
 e.stun=50
 time(FERAL_SECONDS*60-1)
 assert.ok(g.enemies.includes(e))
 time(1)
 assert.ok(!g.enemies.includes(e))
 assert.equal(g.kills,0)
 assert.ok(fresh.hp>0&&!fresh.down)
 assert.ok(!events.some(e=>e.type==='contained'))
})
test('seat churn cannot overflow snapshots, duplicate a slot marker or inflate future attacks',()=>{
 const {g,time,team:[a,b]}=field()
 g.t=WAVE_CALM;time(1);g.enemies=[]
 for(let i=0;i<maxSquadEnemies-4;i++)g.spawn('walker',i%10-5,-6-Math.floor(i/10)).stun=30
 for(let i=0;i<5;i++){
  const player=i?g.addMember(1):b
  Object.assign(player,{hp:0,down:1,turn:.01})
  time(1)
  assert.ok(g.enemies.length<=maxSquadEnemies)
  assert.equal(g.enemies.filter(e=>e.feralSlot===1).length,1)
  assert.ok(player.eliminated)
  if(i<4)g.squad=[a]
 }
 assert.equal(g.enemies.filter(e=>e.feralLeft>0).length,5)
 g.enemies=[]
 g.t=WAVE_CYCLE+WAVE_CALM
 time(1)
 assert.equal(g.enemies.length,1)
 assert.equal(g.spawn('howler',-6,-7).max,320)
})
test('interrupting a late injection resumes conversion without spending a vaccine',()=>{
 const {g,time,team:[a,b]}=field()
 g.t=WAVE_CALM
 Object.assign(b,{hp:0,down:1,turn:1})
 a.vaccine=1
 assert.ok(g.revive(1))
 time(119)
 assert.equal(b.turn,1);assert.ok(b.rescue>0)
 time(1,{0:{x:1}})
 time(58)
 assert.ok(b.turn>0&&!b.eliminated)
 time(1)
 assert.equal(b.eliminated,1)
 assert.equal(b.rescue,0)
 assert.equal(a.reviving,null)
 assert.equal(a.vaccine,1)
})

test('day two drop-ins start fresh without copying the host’s weapons or supplies',()=>{
 const prior=start()
 prior.result='win'
 Object.assign(prior.p,{wood:9,meal:3,vaccine:1,rounds:5,flashbang:2,grenade:3,weapon:'rifle',gun:true,arsenal:['axe','pistol','rifle']})
 const g=start([],822,()=>{},null,undefined,prior)
 g.t=33
 g.joinSquad([0,1],true)
 assert.equal(g.day,2)
 assert.equal(g.p.wood,9)
 assert.equal(g.p.weapon,'rifle')
 assert.equal(g.p.grenade,3)
 assert.equal(g.p.vaccine,2)
 assert.throws(()=>g.joinSquad([0,1],true))
 assert.equal(g.p.vaccine,2)
 const fresh=start().p
 for(const m of [g.squad[1],g.addMember(3)]){
  assert.equal(m.vaccine,1)
  for(const key of ['wood','meal','rounds','flashbang','grenade','weapon','gun','arsenal'])assert.deepEqual(m[key],fresh[key])
 }
 assert.equal(g.p.vaccine,2)
})
test('team light follows each active lantern, fading to zero at 6m, without changing solo range',()=>{
 const {g,team:[a,b]}=field()
 g.night=1
 b.x=10;b.z=6
 const point={x:10,z:11}
 assert.equal(g.sight(point),0)
 b.lantern=true
 assert.equal(g.sight(point),2/3)
 assert.equal(g.sight({x:10,z:12}),0)
 b.hp=0
 assert.equal(g.sight(point),0)
 a.lantern=true
 assert.equal(g.sight({x:0,z:16}),0)
 const solo=start()
 Object.assign(solo.p,{x:0,z:6,lantern:true})
 solo.night=1
 assert.equal(solo.sight({x:0,z:16}),1)
})
test('a lit camp at solo dawn does not end the team night, but a full wipe does',()=>{
 const {g,time,team:[a,b,c]}=field(3)
 g.t=DAY-.01;g.fire=0
 Object.assign(a,{x:.3,z:3.1})
 Object.assign(c,{hp:0,down:1})
 time(1);assert.equal(g.result,'')
 g.fire=20;time(1);assert.equal(g.result,'')
 Object.assign(b,{x:-.9,z:4.1})
 time(1);assert.equal(g.result,'')
 assert.ok(g.t>DAY&&!g.dawn)
 assert.equal(g.night,1)
 Object.assign(a,{hp:0,down:1})
 time(1);assert.equal(g.result,'')
 Object.assign(b,{hp:0,down:1})
 time(1);assert.equal(g.result,'lose')
 const end=g.t
 time(30);assert.equal(g.t,end)
 const empty=field()
 empty.team.forEach(m=>m.hp=0)
 empty.time(1);assert.equal(empty.g.result,'lose')
})
test('the last survivor keeps fighting at ten minutes unless the squad is wiped',()=>{
 for(const wipe of [false,true]){
  const {g,time,team:[a,b]}=field()
  Object.assign(a,{hp:0,down:1})
  Object.assign(b,{x:19,z:19})
  g.fire=0;g.t=600-2/60
  time(1)
  assert.ok(g.t>=599&&g.t<600)
  assert.equal(g.result,'')
  if(wipe)Object.assign(b,{hp:0,down:1})
  time(1)
  assert.equal(g.result,wipe?'lose':'')
  assert.equal(g.waves.number,16)
  assert.ok(Math.abs(g.t-600)<1e-7)
 }
})
test('solo still needs a lit fire for rescue at dawn',()=>{
 const g=start()
 g.t=DAY-.01;g.fire=0
 g.tick(1/60)
 assert.ok(g.dawn)
 assert.equal(g.night,0)
 assert.equal(g.result,'')
 g.fire=20
 g.tick(1/60)
 assert.equal(g.result,'win')
})
test('looted supplies return every wave only in co-op',()=>{
 function loot(g){
  const {x,z}=g.p
  for(const item of g.items.slice()){
   Object.assign(g.p,{x:item.x,z:item.z,work:0,oil:0})
   g.action('use')
  }
  Object.assign(g.p,{x,z})
  assert.equal(g.items.length,0)
 }
 const team=field().g,solo=start()
 loot(team);loot(solo)
 for(let frame=1;frame<=120*60+1;frame++){
  for(const g of [team,solo]){
   g.fire=50
   g.tick(1/60)
   g.enemies.length=0
  }
  assert.equal(solo.items.length,0)
  if(frame%(WAVE_CYCLE*60)===WAVE_SECONDS*60){
   assert.ok(team.items.length>0)
   assert.equal(new Set(team.items.map(i=>i.id)).size,team.items.length)
   loot(team)
  }else assert.equal(team.items.length,0)
 }
})
