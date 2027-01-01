'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const ZGame=require('../simulation.js')
const source=readFileSync(require.resolve('../coop.js'),'utf8')+'\n;ZSquad'

// Real squad controllers and simulation, with a controllable ordered channel.
// Serialize at send time just as the data channel does.
async function pair({holdInitial=false}={}){
 let now=1000
 function peer(slot){
  const p={out:[]}
  const ZSquadUI={
   init(api){p.api=api},lobby(){},play(){p.playing=true},
   hud(players,me,sync){p.self=players.find(m=>m.slot===me);p.sync=sync},
   error(why){assert.fail('Seat '+slot+' failed: '+why)}
  }
  const ZCoopNet={async open({onMessage,onPeers}){
   p.join=()=>onPeers([0,1])
   p.receive=data=>onMessage(1-slot,data)
   return {slot,lock(){},close(){},send(to,data){
    assert.equal(to,1-slot)
    p.out.push(JSON.parse(JSON.stringify(data)))
    return true
   }}
  }}
  const controller=vm.runInNewContext(source,{
   ZGame,ZSquadUI,ZCoopNet,ZTeamRank:{init(){}},AbortController,addEventListener(){},
   performance:{now:()=>now},crypto:{getRandomValues:arr=>arr.fill(502)},
   createZScores:()=>({newId:()=>'a'.repeat(32)})
  })
  p.engine=controller.init({view:{obstacles:[]},standardize:()=>false,
   emit(){},notify(){},begin(game){p.game=game}})
  return p
 }
 const host=peer(0),guest=peer(1)
 function deliver(from,to){
  for(const msg of from.out.splice(0))to.receive(msg)
 }
 // A null input simulates a suspended guest animation loop. Delaying only
 // delivery lets us test a healthy downlink with a stalled uplink separately.
 function step(count,input={},delay=false,holdState=false){
  for(let i=0;i<count;i++){
   now+=1000/60
   if(input!==null)guest.engine.tick(1/60,input)
   if(!delay)deliver(guest,host)
   host.engine.tick(1/60,{})
   if(!holdState)deliver(host,guest)
   host.engine.hud()
   if(input!==null)guest.engine.hud()
  }
 }
 await host.api.connect({mode:'private'})
 await guest.api.connect({mode:'join',code:'a'.repeat(32)})
 host.join();guest.join();host.api.start()
 if(holdInitial)guest.receive(host.out.shift())
 else deliver(host,guest)
 assert.ok(host.playing&&guest.playing)
 assert.equal(host.game.p.slot,0)
 assert.equal(guest.game.p.slot,1)
 return {host,guest,step}
}

test('a connected guest must send input before the host starts the night',async()=>{
 const {host,guest,step}=await pair()
 step(180,null,true)
 assert.equal(host.game.t,0)
 assert.equal(host.game.squad[1].hp,100)
 step(12,{},true)
 assert.equal(guest.self.slot,1)
 assert.equal(guest.self.hp,100)
 assert.ok(guest.out.some(msg=>msg.type==='input'))
 assert.equal(host.game.t,0)
 step(30)
 assert.ok(host.game.t>0&&guest.game.t>0)
 assert.ok(guest.game.t<=host.game.t)
})

test('a 300 ms drag and release delivered together still move the guest and then stop',async()=>{
 const {host,guest,step}=await pair()
 step(30)
 const actor=host.game.squad[1],start=actor.z
 step(18,{z:1},true)
 step(4,{},true)
 const inputs=guest.out.filter(msg=>msg.type==='input')
 assert.ok(inputs.some(msg=>msg.move.z>0))
 assert.equal(inputs.at(-1).move.z,0)
 assert.equal(actor.z,start)
 step(30)
 assert.ok(actor.z>start)
 const stopped=actor.z
 step(30)
 assert.equal(actor.z,stopped)
 assert.ok(guest.game.p.z>start)
 assert.ok(Math.abs(guest.game.p.z-stopped)<.01)
})

test('the host stops a moving guest after 700 ms without fresh input',async()=>{
 const {host,step}=await pair()
 step(30)
 const actor=host.game.squad[1],start=actor.z
 step(12,{z:1})
 assert.ok(actor.z>start)
 step(45,null)
 const stopped=actor.z
 assert.equal(actor.speed,0)
 step(60,null)
 assert.equal(actor.z,stopped)
 step(18,{z:-1})
 assert.ok(actor.z<stopped)
})

test('start alone is insufficient, and stalled world delivery recovers without a backlog',async()=>{
 const {host,guest,step}=await pair({holdInitial:true})
 step(180,{},false,true)
 assert.equal(guest.game.t,0)
 assert.equal(host.game.t,0)
 assert.ok(guest.sync&&host.sync)
 assert.ok(host.out.length>0&&host.out.length<14)
 step(40)
 assert.ok(guest.game.t>0)
 assert.ok(!guest.sync&&!host.sync)
 const t=guest.game.t
 step(140,{},false,true)
 assert.equal(guest.game.t,t)
 assert.ok(host.game.t>t+2)
 assert.ok(host.out.length<=11)
 assert.ok(guest.sync&&host.sync)
 step(32,{x:1})
 assert.ok(!guest.sync&&!host.sync)
 assert.ok(Math.abs(host.game.t-guest.game.t)<.06)
 assert.ok(guest.game.p.x>0)
})

test('first wave has finite warning and hit radii on the guest, and enemies advance',async()=>{
 const {host,guest,step}=await pair()
 step(580)
 assert.ok(guest.game.enemies.length)
 const enemy=guest.game.enemies[0],other=host.game.enemies.find(m=>m.id===enemy.id)
 const {x,z}=enemy
 for(const key of ['r','reach','wind']){
  assert.ok(Number.isFinite(enemy[key])&&enemy[key]>0)
  assert.ok(Math.abs(enemy[key]-other[key])<.001)
 }
 step(45)
 assert.ok(Math.hypot(enemy.x-x,enemy.z-z)>.1)
})
