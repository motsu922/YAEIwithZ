'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,dist,SQUAD_SECONDS}=require('../simulation.js')
const dt=1/60

function field(size=2,trees=[]){
 const events=[],g=start(trees,502,e=>events.push(e))
 if(size>1){
  g.joinSquad([0,1,2,3].slice(0,size))
  g.squad.forEach((m,i)=>Object.assign(m,{x:i*1.5,z:6,a:0}))
 }
 const count=type=>events.filter(e=>e.type===type).length
 const step=(frames=1)=>{for(let i=0;i<frames;i++)g.tick(dt)}
 return {g,count,step}
}
function calling(size=2){
 const state=field(size),{g,count,step}=state
 const e=g.spawn('howler',0,11)
 assert.equal(e.kind,'brute')
 assert.equal(e.howler,true)
 assert.equal(e.max,320+80*(size-2))
 step()
 assert.equal(count('howlerCharge'),1)
 assert.ok(Math.abs(e.howl-3)<=dt+1e-7)
 return {...state,e}
}

test('only co-op replaces a regular arrival in the first wave after minutes 3, 6 and 9',()=>{
 for(const size of [1,2,3,4]){
  const {g,count,step}=field(size),due=[180,360,540]
  // Keep solo going beyond dawn and measure the team waves without a crowd cap.
  for(let frame=1;frame<=SQUAD_SECONDS*60;frame++){
   g.fire=0
   step()
   if(!g.enemies.length)continue
   const scheduled=size>1&&frame>due[0]*60
   assert.equal(g.enemies.filter(e=>e.howler).length,Number(scheduled),size+' players at '+g.t)
   if(scheduled){
    assert.equal(g.enemies.length,size)
    assert.ok(g.t-due.shift()<5)
   }
   g.enemies.length=0
  }
  assert.equal(count('howlerArrive'),size===1?0:3)
  if(size>1)assert.equal(g.result,'win')
 }
})

test('an existing Howler never stacks with another scheduled arrival',()=>{
 const {g,count,step}=field()
 const e=g.spawn('howler',0,11)
 e.stun=20
 g.t=180
 step(240)
 assert.ok(g.enemies.includes(e))
 assert.equal(g.enemies.filter(i=>i.howler).length,1)
 assert.equal(count('howlerCall'),0)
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

test('killing a charging Howler cancels the call and drops one ammo pack and one kit exactly once',()=>{
 const {g,e,step,count}=calling()
 const existing=new Set(g.items)
 e.hp=1
 const [host,guest]=g.squad
 g.select(guest);g.action('swap','pistol')
 g.action('attack',Math.atan2(e.x-guest.x,e.z-guest.z))
 assert.ok(e.dead)
 step(200)
 assert.equal(count('howlerKill'),1)
 assert.equal(count('howlerCall'),0)
 assert.deepEqual([host.kills,guest.kills,g.kills],[0,1,1])
 const drops=g.items.filter(item=>!existing.has(item))
 assert.deepEqual(drops.map(d=>d.kind).sort(),['ammo','kit'])
 for(const drop of drops)assert.ok(dist(drop,e)<3)
})
