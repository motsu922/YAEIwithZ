// node --test dev/burst.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {start,guns}=require('../simulation.js')
function frames(g,n,input){
 for(let i=0;i<n;i++)g.tick(1/60,input)
}
function range({trees=[],terrain,weapon='rifle'}={}){
 const shots=[]
 const g=start(trees,502,e=>{
  if(e.type==='shot')shots.push({...e,frame:Math.round(g.t*60)})
 },null,terrain)
 const p=g.p
 Object.assign(p,{x:-12,z:-12,a:0,arsenal:['axe','pistol','rifle'],rounds:1})
 if(terrain)p.y=terrain.height(p.x,p.z)
 g.action('swap',weapon)
 g.noise=1 // Keep unrelated reinforcement spawns off the firing range.
 function target(d,x=0,kind='walker'){
  const e=g.spawn(kind,p.x+x,p.z+d)
  e.stun=10
  return e
 }
 return {g,p,target,shots}
}

test('the last displayed rifle charge fires three audible shots at one assisted angle',()=>{
 const {g,p,target,shots}=range()
 const e=target(10,.56,'brute')
 e.max=e.hp=300
 g.action('attack',0)
 assert.equal(p.rounds,0)
 assert.ok(shots[0].a>0,'The first shot should correct a slight miss')
 const redirect={attack:true,aim:Math.PI/2,look:-Math.PI/2}
 frames(g,5,redirect)
 assert.equal(shots.length,1)
 g.action('swap','axe')
 assert.equal(p.weapon,'rifle','The normal firing animation locks the weapon')
 frames(g,6,redirect)
 assert.equal(shots.length,2)
 frames(g,1,redirect)
 assert.deepEqual(shots.map(s=>s.frame),[0,6,12])
 assert.ok(shots.every(s=>s.a===shots[0].a&&s.weapon==='rifle'&&!s.silent))
 assert.equal(e.max-e.hp,198)
 assert.equal(p.rounds,0)
 frames(g,3)
 g.action('swap','axe')
 assert.equal(p.weapon,'axe')
 frames(g,40)
 assert.equal(shots.length,3)
})

test('each bullet finds the first surviving target, including a third at 24 m',()=>{
 const {g,shots,target}=range()
 const row=[5,10,24].map(d=>target(d))
 g.action('attack',0)
 assert.deepEqual(row.map(e=>!!e.dead),[true,false,false])
 frames(g,6)
 assert.deepEqual(row.map(e=>!!e.dead),[true,true,false])
 frames(g,6)
 assert.equal(g.kills,3)
 assert.deepEqual(shots.map(s=>s.len),[5,10,24])
})

test('a strafe changes the muzzle position but not the angle, and cover blocks later shots',()=>{
 const {g,shots,target}=range({trees:[{x:-11.72,z:-8,r:.18}]})
 const e=target(10,0,'brute')
 g.action('attack',0)
 frames(g,12,{x:1,look:Math.PI/2})
 assert.equal(shots.length,3)
 assert.ok(shots.every(s=>s.a===0))
 assert.ok(shots[0].x<shots[1].x&&shots[1].x<shots[2].x)
 assert.ok(shots[0].len===10&&shots.slice(1).every(s=>s.len<4))
 assert.equal(e.max-e.hp,66)
})

test('the rifle reaches 25 m and the pistol still reaches 14 m',()=>{
 for(const [weapon,reach] of [['rifle',25],['pistol',14]]){
  assert.equal(guns[weapon].reach,reach)
  for(const d of [reach-.1,reach+.1]){
   const {g,target}=range({weapon})
   const e=target(d)
   g.action('attack',0)
   frames(g,18)
   assert.equal(!!e.dead,d<reach)
  }
 }
})

test('a held trigger respects the original cooldown between bursts and consumes two charges',()=>{
 const {g,p,shots}=range()
 p.rounds=2
 frames(g,60,{attack:true,aim:0})
 assert.deepEqual(shots.map(s=>s.frame),[1,7,13,45,51,57])
 assert.equal(p.rounds,0)
})

test('a dodge, a fall or a fatal bite interrupts the burst without delayed fire',()=>{
 for(const reason of ['dodge','fall','bite']){
  const terrain=reason==='fall'?{height:x=>x< -11.93?2:0,rootAt:()=>false}:undefined
  const {g,p,shots}=range({terrain})
  if(reason==='bite')g.spawn('walker',p.x+1,p.z).windup=.05
  g.action('attack',0)
  if(reason==='dodge'){
   frames(g,6)
   g.action('dodge',Math.PI/2)
   assert.ok(p.roll)
  }
  frames(g,60,{x:reason==='fall'?1:0})
  if(reason==='fall')assert.ok(p.hp<100)
  if(reason==='bite')assert.equal(g.result,'lose')
  assert.equal(shots.length,reason==='dodge'?2:1,reason)
  assert.equal(p.rounds,0)
 }
})
