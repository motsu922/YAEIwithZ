'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,fire,fireCapacity,FIRE_HIT,FIRE_WIND,WAVE_CALM,WAVE_SECONDS,WAVE_CYCLE,PREP_SECONDS}=require('../simulation.js')
const dt=1/60, wind=Math.round(FIRE_WIND/dt)
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,actual+' vs '+expected)

function field({team=false,time=WAVE_CALM,plan,terrain,trees=[],kind='walker',range=1.3,practice=false}={}){
 const hits=[],g=start(trees,502,e=>{if(e.type==='fireHit')hits.push(e)},plan,terrain,null,practice)
 const step=(n=1)=>{for(let j=0;j<n;j++)g.tick(dt)}
 const {x,z}=g.fireplace
 if(team){
  g.joinSquad([0,1])
  // Advance past the first spawn, then isolate a single attacker.
  g.t=time
  step()
  g.enemies.length=0
 }
 for(const [index,m] of (g.squad||[g.p]).entries())Object.assign(m,{x:x+4*index,z:z+6})
 const e=g.spawn(kind,x,z+range)
 return {g,e,step,hits}
}

test('each completed strike removes 20% of full capacity, in addition to elapsed burn time',()=>{
 assert.equal(fireCapacity,100)
 assert.equal(FIRE_HIT,20)
 assert.equal(FIRE_WIND,1.1)
 const plan={spawn:{x:12,z:17},fire:{x:12,z:11,r:.56}}
 const terrain={height:()=>2.7,rootAt:()=>false}
 const {g,e,hits,step}=field({plan,terrain})
 g.fire=fireCapacity
 step()
 assert.equal(e.fireTarget,true)
 close(e.windup,FIRE_WIND)
 assert.equal(e.speed,0)
 step(wind-1)
 assert.equal(hits.length,0)
 close(g.fire,fireCapacity-g.t)
 step()
 assert.deepEqual(hits,[{type:'fireHit',x:12,z:11,y:2.7,damage:20}])
 assert(!e.fireTarget&&e.swing>0&&e.cool>0)
 close(g.fire,fireCapacity-g.t-20)
 step(4*60)
 assert.deepEqual(hits.map(h=>h.damage),[20,20])
 close(g.fire,fireCapacity-g.t-40)
 assert.equal(g.p.hp,100)
})

test('co-op shares one standard fire and one fuel debit for each blow',()=>{
 const {g,e,hits,step}=field({team:true,kind:'runner'})
 const before=g.fire
 step()
 assert.equal(e.fireTarget,true)
 step(wind)
 assert.equal(hits.length,1)
 const h=hits[0]
 assert.deepEqual([h.x,h.z,h.y,h.damage],[fire.x,fire.z,0,20])
 close(g.fire,before-(wind+1)*dt-FIRE_HIT)
 assert(g.squad.every(m=>m.hp===100))
})

test('two simultaneous blows cannot overdraft low fuel, cause blackout and allow relighting',()=>{
 const {g,hits,step}=field()
 g.spawn('runner',fire.x-1.3,fire.z)
 g.fire=12
 step(wind+1)
 assert.equal(hits.length,1)
 close(hits[0].damage,12-(wind+1)*dt)
 assert.equal(g.fire,0)
 assert.equal(g.blackout,true)
 assert.equal(g.sight(g.fireplace),0)
 step(180)
 assert.equal(hits.length,1)
 assert(g.enemies.every(e=>!e.fireTarget))
 g.items.length=0
 Object.assign(g.p,{x:fire.x+2,z:fire.z,wood:1})
 g.action('use')
 assert.equal(g.fire,48)
 assert.equal(g.p.wood,0)
 assert.equal(g.blackout,false)
 assert(g.byFire)
})

test('naturally exhausted fuel cancels the pending strike and stays unlit',()=>{
 const {g,e,hits,step}=field()
 g.fire=.2
 step()
 assert(e.fireTarget)
 step(wind*2)
 assert(!e.fireTarget&&!e.windup)
 assert.equal(g.fire,0)
 assert.equal(hits.length,0)
})

test('gun damage, an axe blow and a flash each interrupt even a surviving brute',()=>{
 for(const action of ['pistol','axe','flashbang']){
  const {g,e,hits,step}=field({kind:'brute'})
  step(wind)
  assert(e.fireTarget&&e.windup<=dt+1e-7)
  if(action==='flashbang'){
   g.p.flashbang=1
   g.action('flashbang')
   assert(e.blind>0)
  }else{
   if(action==='axe')g.p.z=fire.z+3.4
   else g.action('swap','pistol')
   g.action('attack',Math.PI)
   assert(e.hp>0&&e.hp<e.max)
  }
  assert(!e.fireTarget&&!e.windup)
  step(wind)
  assert.equal(hits.length,0)
  close(g.fire,54-g.t)
 }
})

test('a rock or imported wall protects the fire while in the way',()=>{
 const trees=[{kind:'rock',x:fire.x,z:fire.z+.69,r:.24}]
 const plan={spawn:{x:fire.x,z:fire.z+6},barriers:[{kind:'wall',x:fire.x,z:fire.z+.72,w:2,d:.27,a:0}]}
 for(const props of [{trees},{plan}]){
  const {e,g,hits,step}=field(props)
  step()
  assert(!e.fireTarget&&e.wallTarget)
  const obstacle=e.wallTarget
  step(wind)
  assert(obstacle.hp>0&&obstacle.hp<obstacle.max)
  assert.equal(hits.length,0)
  close(g.fire,54-g.t)
 }
})

test('impact rechecks knockback and a barricade completed during the windup',()=>{
 for(const change of ['distance','barricade']){
  const {g,e,hits,step}=field()
  step(wind)
  assert(e.fireTarget)
  if(change==='distance')e.z+=.8
  else{
   g.traps.push({id:1024,kind:'barricade',x:fire.x,z:fire.z+.68,a:0,hp:100})
   g.syncBarricades()
  }
  step()
  assert(!e.fireTarget&&e.cool>0)
  assert.equal(hits.length,0)
  close(g.fire,54-g.t)
 }
})

test('an enemy out of reach or at another elevation cannot strike the fire',()=>{
 for(const props of [{range:3},{terrain:{height:(x,z)=>z>fire.z+.65?2:0,rootAt:()=>false}}]){
  const {e,hits,step}=field(props)
  step(wind)
  assert(!e.fireTarget)
  assert.equal(hits.length,0)
 }
})

test('the last attacker can complete a campfire strike after the spawn timer expires',()=>{
 const {g,e,hits,step}=field({team:true,time:WAVE_SECONDS-.5})
 const before=g.fire
 step()
 assert(e.fireTarget)
 step(30)
 assert.ok(g.waves.overtime&&e.windup&&e.fireTarget)
 // Discard other scheduled arrivals from the jump to the last half-second.
 g.enemies=[e]
 step(wind-30)
 assert.equal(hits.length,1)
 assert.equal(hits[0].damage,FIRE_HIT)
 close(g.fire,before-(wind+1)*dt-FIRE_HIT)
 g.action('grenade')
 assert.ok(e.dead)
 step()
 assert.equal(g.waves.breakLeft,WAVE_CYCLE-WAVE_SECONDS)
 step((WAVE_CYCLE-WAVE_SECONDS)*60)
 assert(g.waves.calm>0)
 assert.equal(hits.length,1)
})

test('solo preparation permits movement and bursts, without advancing survival or attracting enemies',()=>{
 const shots=[],g=start([],502,e=>{if(e.type==='shot')shots.push(g.prepLeft)}),p=g.p
 const {x,z,food,oil}=p
 g.prepare()
 Object.assign(p,{gun:true,weapon:'rifle',rounds:9,lantern:true})
 for(let i=0;i<PREP_SECONDS*60;i++){
  if(i===350)g.prepare()
  g.tick(dt,{x:i<20?1:0,attack:i===30,look:0})
 }
 assert.equal(g.prepLeft,0)
 assert.ok(Math.hypot(p.x-x,p.z-z)>.45)
 assert.equal(p.rounds,8)
 assert.equal(shots.length,3)
 assert(shots[0]>shots[1]&&shots[1]>shots[2]&&shots[2]>0)
 assert.deepEqual([g.fire,g.t,p.food,p.oil,g.enemies.length],[54,0,food,oil,0])
 g.prepare()
 assert.equal(g.prepLeft,0)
 g.tick(dt)
 assert(g.t>0&&p.food<food&&p.oil<oil&&g.fire<54)
})

test('setup holds the clock and fuel, tutorial practice never permits a fire strike',()=>{
 for(const practice of [false,true]){
  const {g,e,hits,step}=field({practice})
  g.prepare()
  step(PREP_SECONDS*60-1)
  assert(!e.fireTarget&&!e.windup)
  step()
  assert.equal(g.t,0)
  assert.equal(g.fire,54)
  assert.equal(hits.length,0)
  step(wind+1)
  assert.equal(hits.length,practice?0:1)
 }
})

test('a survivor within bite reach takes priority over the campfire',()=>{
 for(const team of [false,true]){
  const {g,e,hits,step}=field({team})
  const victim=team?g.squad[1]:g.p
  Object.assign(victim,{x:fire.x,z:fire.z+2.45,vaccine:1})
  step()
  assert(!e.fireTarget)
  close(e.windup,e.wind)
  step(wind)
  assert.equal(victim.vaccine,0)
  assert.equal(victim.hp,65)
  assert.equal(hits.length,0)
 }
})
