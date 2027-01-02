'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const rules=require('../simulation.js')
const cpu=require('../teammates.js')

function setup(battle=true){
 const events=[]
 const g=rules.start([],502,e=>events.push(e))
 g.joinSquad([0,1])
 // Exercise isolated orders and fights in the gap after the first assault.
 if(battle){g.t=rules.WAVE_CALM;g.tick(1/60);g.enemies.length=events.length=0}
 g.items=[]
 const [human,bot]=g.squad
 Object.assign(human,{x:6,z:5})
 Object.assign(bot,{cpu:true,x:0,z:5})
 const update=cpu.create(502,rules)
 const run=(frames,move={})=>{
  for(let i=0;i<frames;i++){
   const controls={0:move}
   const selected=g.p
   update(g,1/60,controls)
   assert.equal(g.p,selected)
   assert.equal(controls[0],move)
   g.tick(1/60,move,controls)
  }
 }
 return {g,human,bot,events,run,update}
}

test('CPU escorts hold fire while stragglers withdraw during the calm',()=>{
 const {g,bot,events,run}=setup(false)
 const e=g.spawn('walker',bot.x,bot.z+2)
 run(170)
 assert.ok(g.waves.calm>0)
 assert.equal(bot.ammo,7)
 assert.equal(e.hp,e.max)
 assert.ok(!events.some(e=>e.type==='shot'))
})

test('the escort takes time to react and shoots with a real owned weapon',()=>{
 const {g,bot,events,run}=setup()
 const enemy=g.spawn('walker',0,10)
 enemy.stun=4
 bot.shells=2 // a handoff of shells alone does not unlock the shotgun
 run(8)
 assert.equal(bot.ammo,7)
 run(76)
 assert.ok(bot.ammo<7&&enemy.hp<enemy.max)
 assert.equal(bot.shells,2)
 assert.ok(events.some(e=>e.type==='shot'&&e.slot===1&&e.weapon==='pistol'))
})

test('an ally in the firing lane blocks a CPU shot even if a target is visible',()=>{
 const {g,human,events,bot,update}=setup()
 Object.assign(human,{x:0,z:8})
 const enemy=g.spawn('walker',0,11)
 enemy.stun=5
 // Fix the three positions in line and sample several decisions.
 for(let i=0;i<9;i++){g.t+=.2;update(g,.2,{})}
 assert.equal(human.hp,100)
 assert.equal(bot.ammo,7)
 assert.ok(!events.some(e=>e.type==='friendly'||e.type==='shot'))
})

test('the CPU waits for an opening against a guard and spends a flash when available',()=>{
 const {g,bot,run}=setup()
 const guard=g.spawn('guard',0,8.8)
 const hp=guard.hp
 assert.equal(bot.flashbang,1)
 bot.flashbang=0;run(24)
 assert.equal(guard.hp,hp)
 bot.flashbang=1;run(38)
 assert.equal(bot.flashbang,0)
 assert.ok(guard.blind>0&&guard.hp<hp)
})

test('a bot maintains the fire, shares supplies, and spends time cooking its own meal',()=>{
 const {g,human,bot,run}=setup()
 Object.assign(bot,{x:-1.8,z:3.5})
 Object.assign(human,{x:-.3,z:3.5,ammo:0})
 g.fire=10
 run(4)
 assert.equal(human.ammo,1)
 assert.equal(bot.ammo,6)
 assert.equal(bot.wood,0)
 assert.ok(g.fire>55)
 Object.assign(bot,{food:12,meal:1})
 run(53)
 assert.equal(bot.holding?.key,'cook')
 assert.equal(bot.meal,1)
 run(114)
 assert.equal(bot.meal,0)
 assert.ok(bot.food>70)
})

test('the escort can reach a survivor and spend its vaccine before they turn',()=>{
 const {human,bot,run}=setup()
 Object.assign(human,{hp:0,turn:6,down:1,x:3.4,z:5})
 bot.vaccine=1
 run(90)
 assert.ok(human.rescue>0&&human.rescue<1)
 assert.equal(bot.vaccine,1)
 run(152)
 assert.equal(human.hp,35)
 assert.equal(bot.vaccine,0)
})

test('a CPU with a vaccine ignores eliminated teammates even after their mutant vanishes',()=>{
 const {human,bot,run,g}=setup()
 Object.assign(human,{hp:0,turn:0,down:1,eliminated:1,x:1,z:5})
 bot.vaccine=1
 const attempts=[]
 g.revive=slot=>attempts.push(slot)
 run(120)
 assert.deepEqual(attempts,[])
 assert.equal(bot.vaccine,1)
})

test('follow escorts the issuing guest away from the fire, then responds to new commands',()=>{
 const {g,human,bot,run}=setup()
 const guest=g.addMember(2)
 Object.assign(guest,{x:14,z:7})
 Object.assign(bot,{order:'follow',commander:2})
 g.fire=16
 run(208)
 assert.ok(rules.dist(bot,guest)<4.5)
 assert.equal(bot.wood,1)
 bot.commander=0
 run(106,{z:1})
 assert.ok(rules.dist(bot,human)<5.5)
 bot.order='guard'
 run(161)
 assert.ok(rules.dist(bot,g.fireplace)<4)
 assert.equal(bot.wood,0)
 assert.ok(g.fire>50)
})

test('a guard collects nearby wood, refuels and holds the camp while the caller leaves',()=>{
 const {g,bot,human,run}=setup()
 Object.assign(bot,{order:'guard',commander:0,x:-1.8,wood:0})
 g.fire=10
 g.items=[{kind:'food',x:-1.8,z:5,y:0},{kind:'log',x:-7,z:6,y:0},{kind:'log',x:-18,z:6,y:0}]
 run(241,{x:1})
 assert.ok(rules.dist(bot,g.fireplace)<3.5)
 assert.ok(rules.dist(human,bot)>16)
 assert.deepEqual(g.items.map(i=>i.x),[-1.8,-18])
 assert.equal(g.logs,1)
 assert.equal(bot.wood,0)
 assert.ok(g.fire>50)
})

test('a fetch order delivers real crate supplies to the issuer, preserving equipment and human pickups',()=>{
 const {g,human,bot,events,run}=setup()
 const guest=g.addMember(2)
 Object.assign(guest,{x:10,z:4})
 Object.assign(bot,{order:'gather',commander:2})
 g.items=[{kind:'food',x:6,z:4,y:0},{kind:'oil',x:0,z:7,y:0},{kind:'cache',x:-6,z:5,y:0,weapon:'shotgun'}]
 run(93)
 assert.deepEqual(g.items.map(i=>i.kind),['food','oil'])
 assert.ok(rules.dist(bot,guest)>8)
 assert.equal(bot.meal,1)
 assert.equal(guest.meal,0)
 run(271)
 assert.equal(bot.shells,0)
 assert.ok(bot.arsenal.includes('shotgun'))
 assert.deepEqual([bot.ammo,bot.wood,bot.kit,bot.meal],[7,1,1,0])
 assert.deepEqual([guest.ammo,guest.wood,guest.kit,guest.meal,guest.shells],[11,2,2,1,5])
 assert.equal(human.ammo,7)
 assert.equal(events.filter(e=>e.type==='pickup'&&e.recipient===2).length,12)
})

test('gatherers divide targets and giving a new order cancels the current search',()=>{
 const {g,bot,human,run}=setup()
 const second=g.addMember(2)
 Object.assign(second,{x:0,z:4.5,cpu:true})
 for(const m of [bot,second])Object.assign(m,{order:'gather',commander:0})
 g.items=[{kind:'log',x:-5,z:5,y:0},{kind:'food',x:0,z:11,y:0}]
 run(24)
 assert.ok(bot.x<-1&&second.z>5.5)
 bot.order='follow'
 run(224)
 assert.deepEqual(g.items.map(i=>i.kind),['log'])
 assert.equal(human.meal,1)
 assert.equal(human.wood,1)
 assert.ok(rules.dist(bot,human)<4.5)
})

test('a collector returns before the next trip and stops collecting on auto',()=>{
 const {g,bot,human,events,run}=setup()
 Object.assign(bot,{order:'gather',commander:0})
 g.items=[{kind:'log',x:0,z:6,y:0},{kind:'food',x:0,z:9,y:0}]
 run(240)
 assert.deepEqual(events.filter(e=>e.type==='pickup').map(e=>e.recipient),[undefined,0,undefined,0])
 assert.equal(human.wood,2)
 assert.equal(human.meal,1)
 g.items.push({kind:'food',x:6,z:10,y:0})
 Object.assign(bot,{order:'auto',commander:null})
 run(84)
 assert.equal(g.items.length,1)
})
