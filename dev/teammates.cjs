'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const rules=require('../simulation.js')
const cpu=require('../teammates.js')

function setup(){
 const events=[]
 const g=rules.start([],502,e=>events.push(e))
 g.joinSquad([0,1])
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
