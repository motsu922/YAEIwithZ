'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const ZGame=require('../simulation.js')
const source=readFileSync(require.resolve('../coop.js'),'utf8')+'\n;ZSquad'
const nickname=vm.runInNewContext(readFileSync(require.resolve('../scores.js'),'utf8')+'\n;createZScores().nickname',{location:{protocol:'file:'}})

// Real squad controllers and simulation, with a controllable ordered channel.
// Serialize at send time just as the data channel does.
async function pair({holdInitial=false,publicMatch=false,cpu=false,train=false,cpuWait=false,preparing=false,respond,drop,names,ranked,seed=502}={}){
 let now=1000
 function peer(slot){
  const p={out:[],notices:0,howls:[],surges:0,fireHits:[],signals:[]},listeners={}
  const document={hidden:false,addEventListener:(type,fn)=>{listeners[type]=fn}}
  p.hide=hidden=>{document.hidden=hidden;listeners.visibilitychange()}
  const ZSquadUI={
   init(api){p.api=api},lobby(info){p.names=Array.from(info.names)},play(){p.playing=true},dropStatus(){},reset(){},
   playerName:()=>names?.[slot]||'',rankName:()=>ranked?.[slot],
   hud(players,me,sync,seconds,gates){p.self=players.find(m=>m.slot===me);p.sync=sync;p.seconds=seconds;p.gates=gates},
   finish(win,kills,waves){p.result={win,kills,waves}},
   training(n){p.training=n},trainingRoster(n){p.training=n},
   returnToRoom(row){p.summary=row},waveResult(row){p.summary=row},
   error(why){assert.fail('Seat '+slot+' failed: '+why)}
  }
  const ZTeamRank={init(){},recordCpu(row){(p.practice??=[]).push({...row})},finish(record,submit){p.record=record;p.submit=submit}}
  const ZCoopNet={async open({onMessage,onPeers,onClose}){
   p.disconnect=()=>onClose('network')
   p.join=(ids=[0,1])=>onPeers(ids)
   p.dropGuest=()=>onPeers([0])
   p.receive=(data,from=1-slot)=>onMessage(from,data)
   return {slot,lock(){},close(){},send(to,data){
    if(p.otherSeats&&to>1){p.otherSeats.push([to,JSON.parse(JSON.stringify(data))]);return true}
    assert.equal(to,1-slot)
    if(p.blockStates&&data.type==='state')return false
    if(p.blockSignals&&data.type==='signal')return false
    if(p.blockReplies&&data.type==='signalReply')return false
    p.out.push(JSON.parse(JSON.stringify(data)))
    return true
   }}
  }}
  const ZTeammates={create(...args){
   const drive=require('../teammates.js').create(...args)
   if(respond)drive.signal=(g,actor,kind)=>{
    assert.equal(g,p.game)
    assert.ok(g.squad.includes(actor)&&!actor.cpu)
    ;(p.requests??=[]).push([actor.slot,kind])
    return respond(g,actor,kind)
   }
   return drive
  }}
  const controller=vm.runInNewContext(source,{
   document,ZGame,ZTeammates,ZSquadUI,ZCoopNet,ZTeamRank,AbortController,addEventListener(){},
   performance:{now:()=>now},crypto:{getRandomValues:arr=>arr.fill(seed)},
   createZScores:()=>({newId:()=>'a'.repeat(32),nickname})
  })
  const view={obstacles:[]}
  if(drop)view.terrain={roots:[],height:()=>0,rootAt:()=>false}
  p.engine=controller.init({view,standardize:()=>false,home(){},
   onSignal:(slot,kind)=>p.signals.push([slot,kind]),
   emit(e){
    if(e.type==='restock')p.notices++
    if(e.type==='friendly')(p.friendly??=[]).push([e.slot,e.victim,e.damage,e.fatal])
    if(e.type==='fireHit')p.fireHits.push([e.x,e.y,e.z,e.damage,e.slot])
    if(e.type==='surge')p.surges++
    if(e.type.startsWith('howler'))p.howls.push(e.type)
   },notify(key){p.notice=key},standby(){},begin(game){
    if(preparing&&!slot)game.prepare()
    p.game=game
   }})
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
 if(drop)host.engine.listen(drop,502)
 else await host.api.connect({mode:publicMatch?'public':'private',cpuWait})
 await guest.api.connect({mode:'join',code:'a'.repeat(32)})
 host.join();guest.join()
 if(train)return {host,guest,step}
 if(cpu){
  guest.api.cpu();assert.equal(guest.playing,undefined)
  host.api.cpu()
 }else if(!drop)host.api.start()
 if(holdInitial)guest.receive(host.out.shift())
 else deliver(host,guest)
 assert.ok(host.playing&&guest.playing)
 assert.equal(host.game.p.slot,0)
 assert.equal(guest.game.p.slot,1)
 return {host,guest,step}
}

function combat(g){
 g.t+=ZGame.WAVE_CALM
 g.tick(1/60)
 g.enemies.length=0
}

const gateRows=g=>Array.from(g.gates,({x,z,y,a})=>[x,z,y,a])

test('the host sends the exact entrances at launch, without adding them to snapshots',async()=>{
 for(const options of [{},{publicMatch:true},{cpu:true}]){
  const {host,guest,step}=await pair({train:true,...options})
  if(options.cpu)host.api.cpu()
  else host.api.start()
  const start=host.out.shift()
  assert.equal(start.type,'start')
  const expected=gateRows(host.game)
  assert.ok([2,3].includes(expected.length))
  assert.deepEqual(start.gates,expected)
  guest.receive(start)
  assert.deepEqual(gateRows(guest.game),expected)
  for(const frame of host.out.splice(0)){
   assert.equal(frame.gates,undefined)
   guest.receive(frame)
  }
  step(12,{},false,true)
  assert.ok(host.out.some(frame=>frame.type==='state'))
  for(const frame of host.out.splice(0)){
   assert.equal(frame.gates,undefined)
   guest.receive(frame)
  }
  assert.deepEqual(gateRows(guest.game),expected)
 }
})

test('a drop-in and a later new seat inherit the original solo gates, not their local terrain draw',async()=>{
 const drop=ZGame.start()
 drop.tick(1/60)
 drop.gates=[{x:8.02345,z:-5,y:0,a:-1.1},{x:-9,z:3,y:0,a:1.6},{x:1,z:10,y:0,a:Math.PI}]
 const expected=gateRows(drop)
 const {host,guest,step}=await pair({drop})
 step(12)
 for(const side of [host,guest])assert.deepEqual(gateRows(side.game),expected)
 host.otherSeats=[]
 host.join([0,1,2])
 const added=host.otherSeats.filter(([,msg])=>msg.type==='start')
 assert.equal(added.length,1)
 assert.equal(added[0][0],2)
 assert.deepEqual(added[0][1].gates,expected)
 assert.equal(host.out.some(msg=>msg.type==='start'),false)
})

test('legacy starts suppress local entrances and a second start cannot move them',async()=>{
 const {host,guest}=await pair({train:true})
 host.api.start()
 const start=host.out.shift()
 const legacy={...start}
 delete legacy.gates
 guest.receive(legacy)
 assert.equal(guest.game.gates.length,0)
 guest.receive(start)
 assert.equal(guest.game.gates.length,0)
})

test('malformed entrance counts, coordinates and headings are rejected before world creation',async()=>{
 const good=[4,7,0,-1]
 for(const gates of [null,{},[],[good],[good,good,good,good],[good,{}],[good,[1,2,3]],[good,[1,2,3,0,5]],
  [good,[null,0,0,0]],[good,[0,'4',0,0]],[good,[0,0,false,0]],[good,[0,0,0,NaN]],
  [good,[-33,0,0,0]],[good,[0,33,0,0]],[good,[0,0,18,0]],[good,[0,0,0,7]]]){
  const {host,guest}=await pair({train:true})
  host.api.start()
  assert.throws(()=>guest.receive({...host.out.shift(),gates}),/Seat 1 failed: network/)
  assert.equal(guest.game,undefined)
 }
})

test('peer names are normalized for the lobby and match without copying them into world frames or bots',async()=>{
 const {host,guest,step}=await pair({train:true,names:[' 森　の  猫 ','Cafe\u0301']})
 const expected=['森 の 猫','Café']
 for(const packet of guest.out.splice(0))host.receive(packet)
 for(const packet of host.out.splice(0))guest.receive(packet)
 for(const side of [host,guest])assert.deepEqual(side.names,expected)
 host.api.cpu()
 for(const packet of host.out.splice(0)){
  assert.doesNotMatch(JSON.stringify(packet),/森|Café/)
  guest.receive(packet)
 }
 step(6)
 for(const side of [host,guest]){
  assert.deepEqual(Array.from(side.game.squad,m=>m.nickname),[...expected,undefined,undefined])
 }
})

test('a peer cannot rename other seats, send markup, or replace a previous name',async()=>{
 const {host,guest,step}=await pair({names:['木陰','']})
 step(4)
 for(const name of [null,123,['John'],{},'😈','A'.repeat(80),'<script>','    ']){
  host.receive({type:'nickname',name})
 }
 host.receive({type:'nicknames',names:['Spoof','Fake']})
 guest.receive({type:'nicknames',names:['Spoof','Fake']})
 step(4)
 for(const side of [host,guest])assert.deepEqual(Array.from(side.game.squad,m=>m.nickname),['木陰',''])
 host.receive({type:'nickname',name:'Haru',slot:0})
 host.receive({type:'nickname',name:'Other'})
 assert.deepEqual(Array.from(host.game.squad,m=>m.nickname),['木陰','Haru'])
})

test('a late or replacement guest gets its own name even if the seat number is reused',async()=>{
 const drop=ZGame.start()
 drop.tick(1/60)
 const {host,guest,step}=await pair({drop,names:['North','East']})
 step(6)
 for(const side of [host,guest])assert.deepEqual(Array.from(side.game.squad,m=>m.nickname),['North','East'])
 host.dropGuest()
 host.join()
 assert.equal(drop.squad[1].nickname,'')
 host.receive({type:'nickname',name:'West'})
 assert.deepEqual(Array.from(drop.squad,m=>m.nickname),['North','West'])
})

test('the host relays a four-person roster and preserves sparse seat numbers after a departure',async()=>{
 const {host,guest}=await pair({train:true,names:['Host','One']})
 host.otherSeats=[]
 host.join([0,1,2,3]);guest.join([0,1,2,3])
 for(const packet of guest.out.splice(0))host.receive(packet)
 host.receive({type:'nickname',name:'Three',slot:2},3)
 host.receive({type:'nickname',name:'Two',slot:3},2)
 for(const packet of host.out.splice(0))guest.receive(packet)
 for(const side of [host,guest])assert.deepEqual(side.names,['Host','One','Two','Three'])
 host.join([0,1,3]);guest.join([0,1,3])
 for(const packet of host.out.splice(0))guest.receive(packet)
 for(const side of [host,guest])assert.deepEqual(side.names,['Host','One','','Three'])
})

test('each human can pick one pack per wave independently across the break and calm',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 const {shotgun,rifle}=ZGame.supplyPacks
 const pick=(p,wave,kind)=>p.game.action('supply',{wave,kind})
 step(4)
 assert.equal(guest.game.noSupply,false)
 pick(host,1,'shotgun')
 step(6)
 assert.deepEqual([...guest.game.squad[0].supplyPicks],['shotgun'])
 assert.equal(guest.game.p.supplyWave,0)
 pick(guest,1,'rifle')
 assert.equal(guest.game.p.rounds,0,'the guest must wait for host approval')
 step(6)
 pick(guest,1,'rifle')
 pick(host,1,'shotgun')
 step(6)
 for(const p of [host,guest]){
  const [a,b]=p.game.squad
  assert.deepEqual([a.supplyWave,a.shells,a.rounds,a.grenade],[1,shotgun,0,1])
  assert.deepEqual([b.supplyWave,b.shells,b.rounds,b.grenade],[1,0,rifle,1])
  assert.deepEqual([...a.supplyPicks],['shotgun'])
  assert.deepEqual([...b.supplyPicks],['rifle'])
  assert.ok(a.arsenal.includes('shotgun')&&!a.arsenal.includes('rifle'))
  assert.ok(b.arsenal.includes('rifle')&&!b.arsenal.includes('shotgun'))
 }
 pick(guest,1,'shotgun');pick(guest,1,'flashbang')
 pick(host,1,'rifle');pick(host,1,'wood')
 step(6)
 for(const p of [host,guest]){
  const [a,b]=p.game.squad
  assert.deepEqual([...a.supplyPicks],['shotgun'])
  assert.deepEqual([...b.supplyPicks],['rifle'])
  assert.deepEqual([a.shells,a.rounds,a.wood,a.flashbang],[shotgun,0,1,0])
  assert.deepEqual([b.shells,b.rounds,b.wood,b.flashbang],[0,rifle,1,0])
 }
 host.game.prepLeft=0;host.game.t=ZGame.WAVE_SECONDS
 step(6)
 assert.equal(guest.game.waves.breakLeft,ZGame.WAVE_BREAK)
 pick(host,2,'grenade');pick(guest,2,'flashbang')
 step(6)
 host.game.t=ZGame.WAVE_CYCLE
 step(6)
 pick(guest,2,'flashbang');pick(guest,2,'grenade')
 pick(host,2,'flashbang')
 step(6)
 for(const p of [host,guest]){
  const [a,b]=p.game.squad
  assert.deepEqual([a.supplyWave,a.grenade,a.flashbang],[2,2,0])
  assert.deepEqual([b.supplyWave,b.grenade,b.flashbang],[2,1,2])
  assert.deepEqual([...a.supplyPicks],['grenade'])
  assert.deepEqual([...b.supplyPicks],['flashbang'])
 }
 host.game.t=ZGame.WAVE_CYCLE+ZGame.WAVE_SECONDS
 step(6)
 pick(host,3,'wood');pick(guest,3,'ammo')
 step(6)
 for(const p of [host,guest]){
  const [a,b]=p.game.squad
  assert.deepEqual([a.supplyWave,a.wood,a.ammo],[3,4,7])
  assert.deepEqual([b.supplyWave,b.wood,b.ammo,b.shells,b.rounds],[3,1,19,3,rifle+2])
  assert.deepEqual([...b.supplyPicks],['ammo'])
 }
})

test('the guest dismisses the tray on tap and waits for the host before receiving a pack',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 step(6)
 const g=guest.game
 g.action('supply',{wave:1,kind:'wood'})
 assert.equal(g.pendingSupply.wave,1)
 g.action('supply',{wave:1,kind:'ammo'})
 step(12,{},true)
 assert.equal(g.pendingSupply.wave,1,'older snapshots cannot reopen the tray')
 assert.equal(guest.out.flatMap(packet=>packet.commands||[]).filter(cmd=>cmd[1]==='supply').length,1)
 assert.deepEqual([g.p.wood,g.p.supplyWave,host.game.squad[1].supplyWave],[1,0,0])
 step(6)
 assert.equal(g.pendingSupply,null)
 assert.deepEqual([g.p.wood,g.p.ammo,...g.p.supplyPicks],[4,7,'wood'])
})

test('host rejects forged, out-of-phase and stale deliveries and never accepts a client quantity or slot',async()=>{
 const {host,guest,step}=await pair()
 step(6)
 let serial=0
 const inject=(...args)=>host.receive({type:'input',commands:args.map(arg=>[++serial,'supply',arg])})
 const grenade={kind:'grenade',wave:1}
 inject(null,[],{},'rifle',{wave:1,kind:'constructor'},{wave:'1',kind:'grenade'},{wave:1,kind:['grenade']},{wave:2,kind:'grenade'})
 combat(host.game)
 inject(grenade)
 host.game.t=ZGame.WAVE_SECONDS
 step(6)
 inject(grenade)
 assert.ok(host.game.squad.every(m=>!m.supplyWave&&m.grenade===1))
 inject({...grenade,wave:2,slot:0,count:99},{kind:'grenade',wave:2},{kind:'flashbang',wave:2})
 step(6)
 for(const p of [host,guest]){
  const [a,b]=p.game.squad
  assert.ok(!a.supplyWave&&a.grenade===1)
  assert.deepEqual([b.supplyWave,b.grenade,b.flashbang],[2,2,0])
 }
})

test('a guest never offers a pick before the first state or against a legacy host',async()=>{
 const {host,guest}=await pair({holdInitial:true})
 const initial=host.out.shift()
 assert.deepEqual(initial.supply,[])
 delete initial.supply
 for(const snapshot of [null,initial]){
  if(snapshot)guest.receive(snapshot)
  assert.equal(guest.game.noSupply,true)
  guest.game.action('supply',{kind:'wood',wave:1})
  guest.engine.tick(1/60,{})
  assert.ok(guest.out.every(packet=>!packet.commands?.length))
 }
})

test('a local pick during recruitment does not use an online supply or alter CPU packs',async()=>{
 const {host,guest,step}=await pair({train:true,publicMatch:true,cpuWait:true})
 host.game.action('supply',{wave:1,kind:'wood'})
 assert.equal(host.game.p.wood,4)
 assert.ok(host.game.squad.slice(1).every(m=>m.cpu&&!m.supplyWave&&m.wood===1))
 assert.equal(host.out.length,0)
 host.api.stopTraining()
 host.api.start();step(6)
 for(const p of [host,guest])assert.ok(p.game.squad.every(m=>!m.supplyWave&&m.wood===1))
})

test('host issues and syncs one supply to every CPU without spending a human pick',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true})
 for(const wave of [1,2]){
  if(wave===2){
   host.game.prepLeft=0
   host.game.t=ZGame.WAVE_SECONDS
  }
  step(10)
  for(const p of [host,guest]){
   const [a,b,...bots]=p.game.squad
   assert.equal(a.supplyWave,0)
   assert.equal(b.supplyWave,0)
   assert.equal(bots.length,2)
   for(const m of bots){
    assert.ok(m.cpu)
    assert.equal(m.supplyWave,wave)
    assert.equal(m.supplyPicks.length,1)
    assert.ok(Object.hasOwn(ZGame.supplyPacks,m.supplyPicks[0]))
   }
  }
  const stock=p=>p.game.squad.map(m=>[...m.supplyPicks,m.ammo,m.wood,m.rounds,m.shells,m.flashbang,m.grenade,...m.arsenal])
  assert.deepEqual(stock(guest),stock(host))
 }
})

test('one starting vaccine per human and CPU on both screens, with no refills on roster refresh or resume',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true})
 step(6)
 const stock=p=>Array.from(p.game.squad,m=>m.vaccine)
 for(const p of [host,guest])assert.deepEqual(stock(p),[1,1,1,1])
 for(const m of host.game.squad)m.vaccine=0
 step(6)
 guest.hide(true);step(10);guest.hide(false)
 host.join();guest.join();step(10)
 for(const p of [host,guest])assert.deepEqual(stock(p),[0,0,0,0])
})

test('public solo conversion grants the host one dose exactly once, including after all guests leave and new ones arrive',async()=>{
 const drop=ZGame.start()
 drop.tick(1/60)
 const survivor=drop.p
 Object.assign(survivor,{ammo:2,vaccine:1})
 const {host,guest,step}=await pair({drop})
 step(6)
 assert.equal(host.game,drop)
 assert.equal(host.game.squad[0],survivor)
 for(const side of [host,guest]){
  assert.equal(side.game.squad[0].ammo,2)
  assert.deepEqual(Array.from(side.game.squad,m=>m.vaccine),[2,1])
 }
 survivor.vaccine=0
 host.dropGuest()
 assert.equal(drop.squad.length,1)
 host.otherSeats=[]
 host.join([0,2])
 host.join([0,2])
 assert.deepEqual(Array.from(drop.squad,m=>[m.slot,m.vaccine]),[[0,0],[2,1]])
})

test('quick calls use the host echo, stay off the action queue and cool down per speaker during frozen prep',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 step(4)
 for(const side of [host,guest]){
  assert.equal(side.api.canSignal(),true)
  assert.equal(side.engine.signalReadyIn(),0)
  for(const invalid of [null,{},['help'],'Help','text','ammo ','<script>','constructor']){
   assert.equal(side.api.signal(invalid),false)
  }
 }
 assert.equal(guest.api.signal('help'),true)
 assert.deepEqual(guest.out,[{type:'signal',kind:'help'}])
 assert.deepEqual(guest.signals,[])
 assert.ok(Math.abs(guest.api.signalReadyIn()-1.5)<.001)
 assert.equal(host.engine.signal('rally'),true)
 assert.equal(host.api.signal('ok'),false)
 assert.equal(guest.engine.signal('thanks'),false)
 step(10)
 for(const p of [host,guest]){
  assert.deepEqual(p.signals,[[0,'rally'],[1,'help']])
  assert.equal(p.game.t,0)
  assert.ok(p.api.signalReadyIn()>1)
 }
 step(82)
 for(const [a,b] of [['fire','ammo'],['thanks','ok']]){
  assert.equal(host.api.signal(a),true)
  assert.equal(guest.engine.signal(b),true)
  step(92)
  assert.deepEqual(host.signals.slice(-2),[[0,a],[1,b]])
  assert.deepEqual(guest.signals,host.signals)
 }
})

test('the host strips impersonation and arbitrary data, rate limits raw packets and relays to all seats',async()=>{
 const {host,guest,step}=await pair({train:true})
 host.otherSeats=[]
 host.join([0,1,2,3]);guest.join([0,1,2,3])
 host.api.start()
 step(2)
 host.otherSeats.length=0
 for(const kind of [undefined,null,0,'FREE TEXT',['ok'],'__proto__'])host.receive({type:'signal',kind},3)
 for(let i=0;i<50;i++)host.receive({type:'signal',kind:'ammo',slot:0,text:'FREE TEXT'},3)
 host.receive({type:'signal',kind:'ok',slot:3},2)
 step(2)
 assert.deepEqual(host.signals,[[3,'ammo'],[2,'ok']])
 assert.deepEqual(guest.signals,host.signals)
 const packets=host.otherSeats.filter(([,data])=>data.type==='signal')
 for(const to of [2,3])assert.deepEqual(packets.filter(([seat])=>seat===to).map(([,msg])=>msg),[
  {type:'signal',slot:3,kind:'ammo'},{type:'signal',slot:2,kind:'ok'}
 ])
 guest.receive({type:'signal',kind:'fire',slot:2},3)
 guest.receive({type:'signal',kind:'bad',slot:1})
 guest.receive({type:'signal',kind:'fire',slot:4})
 assert.deepEqual(guest.signals,host.signals)
 for(let i=0;i<20;i++)guest.receive({type:'signal',kind:'rally',slot:0})
 assert.deepEqual(guest.signals,[[3,'ammo'],[2,'ok'],[0,'rally']])
})

const accept=g=>({slot:g.squad.find(m=>m.cpu).slot,kind:'ok'})
test('the actual casualty signals to a CPU even when the camera selects someone else',async()=>{
 for(const slot of [0,1]){
  const {host,guest,step}=await pair({cpu:true,preparing:true,respond:accept})
  const sender=[host,guest][slot]
  step(5)
  Object.assign(host.game.squad[slot],{hp:0,turn:6,down:1})
  step(4)
  assert.notEqual(sender.game.p.slot,slot)
  assert.ok(sender.api.signal('help'))
  step(93)
  assert.deepEqual(host.signals,[[slot,'help'],[2,'ok']])
  assert.deepEqual(guest.signals,host.signals)
  assert.deepEqual(host.requests,[[slot,'help']])
  assert.equal(guest.requests,undefined)
  host.game.squad[slot].eliminated=1
  step(4)
  assert.equal(sender.api.canSignal(),false)
  assert.equal(sender.api.signal('ok'),false)
  if(slot)host.receive({type:'signal',kind:'ok'})
  assert.equal(host.signals.length,2)
 }
 const {host,guest,step}=await pair({cpu:true,respond:accept})
 step(5)
 host.dropGuest()
 assert.ok(host.game.squad.some(m=>m.cpu))
 assert.ok(host.api.signal('rally'))
 host.receive({type:'signal',kind:'help'})
 assert.deepEqual(host.signals,[[0,'rally'],[2,'ok']])
 guest.receive({type:'signal',kind:'fire',slot:3})
 assert.deepEqual(guest.signals,[])
})

test('lobbies are silent and CPU training calls are local even while a real guest waits',async()=>{
 const {host,guest,step}=await pair({train:true,respond:accept})
 for(const p of [host,guest]){
  assert.equal(p.api.canSignal(),false)
  assert.equal(p.api.signal('rally'),false)
  p.api.train()
  assert.ok(p.api.canSignal())
  assert.ok(p.api.signal('rally'))
  assert.equal(p.api.signal('fire'),false)
  assert.deepEqual(p.signals,[[0,'rally'],[1,'ok']])
  assert.deepEqual(p.requests,[[0,'rally']])
  assert.equal(p.out.length,0)
 }
 host.api.stopTraining()
 assert.equal(host.api.canSignal(),false)
 host.api.start()
 step(6)
 assert.ok(guest.api.signal('help'))
 step(2)
 for(const p of [host,guest]){
  assert.deepEqual(p.signals,[[0,'rally'],[1,'ok'],[1,'help']])
  assert.equal(p.requests.length,1)
 }
})

test('public training keeps its local calls and cooldown after losing the lobby',async()=>{
 const {host,step}=await pair({publicMatch:true,cpuWait:true,train:true,respond:accept})
 assert.ok(host.engine.signal('ammo'))
 host.disconnect()
 assert.equal(host.engine.signal('fire'),false)
 step(93, null)
 assert.ok(host.engine.signal('fire'))
 assert.deepEqual(host.signals,[[0,'ammo'],[1,'ok'],[0,'fire'],[1,'ok']])
 assert.deepEqual(host.out,[])
})

test('a player with three CPUs can request support without a network seat',async()=>{
 const {host}=await pair({train:true,respond:accept})
 host.dropGuest()
 host.api.cpu()
 assert.ok(host.engine.canSignal())
 assert.ok(host.api.signal('help'))
 assert.equal(host.api.signal('help'),false)
 assert.deepEqual(host.signals,[[0,'help'],[1,'ok']])
 assert.deepEqual(host.out,[])
})

test('only the authority dispatches a CPU and its queued reply never duplicates the human call',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true,respond:accept})
 step(5)
 host.blockReplies=true
 assert.ok(guest.engine.signal('fire'))
 step(6)
 assert.deepEqual(host.signals,[[1,'fire'],[2,'ok']])
 assert.deepEqual(guest.signals,[[1,'fire']])
 host.blockReplies=false
 step(94)
 assert.deepEqual(host.signals,guest.signals)
 assert.ok(host.api.signal('rally'))
 step(94)
 assert.deepEqual(guest.signals.slice(-2),[[0,'rally'],[2,'ok']])
 assert.ok(host.api.signal('ok'))
 assert.ok(guest.api.signal('thanks'))
 step(4)
 assert.deepEqual(host.signals.slice(-2),[[0,'ok'],[1,'thanks']])
 assert.deepEqual(host.requests,[[1,'fire'],[0,'rally']])
 assert.deepEqual(guest.signals,host.signals)
 assert.equal(guest.requests,undefined)
})

test('busy CPU and missing ammunition are reported only to the human who called',async()=>{
 for(const [kind,reply] of [['ammo','noAmmo'],['help','busy'],['fire','busy'],['rally','busy']]){
  const {host,guest,step}=await pair({cpu:true,preparing:true,respond:()=>null})
  step(4)
  assert.ok(guest.engine.signal(kind))
  step(3)
  assert.deepEqual(guest.signals,[[1,kind],[-1,reply]])
  assert.deepEqual(host.signals,[[1,kind]])
  assert.ok(host.engine.signal(kind))
  step(3)
  assert.deepEqual(host.signals,[[1,kind],[0,kind],[-1,reply]])
  assert.deepEqual(guest.signals,[[1,kind],[-1,reply],[0,kind]])
 }
})

test('the real CPU driver acknowledges a guest rally and only notifies that guest of exhausted ammo',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(4)
 assert.ok(guest.engine.signal('rally'))
 step(95)
 assert.equal(host.signals.length,2)
 const [slot,reply]=host.signals[1]
 assert.ok(host.game.squad.some(m=>m.slot===slot&&m.cpu))
 assert.equal(reply,'ok')
 assert.deepEqual(guest.signals,host.signals)
 for(const m of host.game.squad)if(m.cpu)m.ammo=m.rounds=m.shells=0
 assert.ok(guest.engine.signal('ammo'))
 step(4)
 assert.deepEqual(host.signals.slice(2),[[1,'ammo']])
 assert.deepEqual(guest.signals.slice(2),[[1,'ammo'],[-1,'noAmmo']])
})

test('a real guest call moves exactly one round from the responding CPU in both worlds',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 // Two rounds avoids the bot's normal auto-gift to a player with zero.
 host.game.squad[1].ammo=2
 step(4)
 const before=host.game.squad.map(m=>m.ammo)
 assert.ok(guest.api.signal('ammo'))
 step(36)
 const donor=host.signals[1][0]
 assert.ok(host.game.squad[donor].cpu)
 for(const peer of [host,guest]){
  assert.deepEqual(peer.signals,[[1,'ammo'],[donor,'ok']])
  assert.deepEqual(peer.game.squad.map(m=>m.ammo),
   before.map((n,i)=>i===1?n+1:i===donor?n-1:n))
 }
})

test('a guest cannot impersonate the CPU, solicit repeated responses or forge a refusal',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true,respond:accept})
 step(4)
 const fake={type:'signalReply',requester:1,slot:2,kind:'ok'}
 host.receive(fake)
 guest.receive(fake)
 guest.receive({...fake,slot:-1,kind:'busy'})
 host.receive({type:'signal',slot:-1,kind:'noAmmo'})
 assert.deepEqual(host.signals,[])
 assert.deepEqual(guest.signals,[])
 for(let i=0;i<8;i++)host.receive({type:'signal',kind:'help',slot:2,requester:3})
 step(3)
 guest.receive(fake)
 guest.receive({...fake,slot:-1,kind:'busy'})
 assert.deepEqual(host.requests,[[1,'help']])
 for(const p of [host,guest])assert.deepEqual(p.signals,[[1,'help'],[2,'ok']])
})

test('transient congestion does not duplicate calls or make a rejected guest send consume cooldown',async()=>{
 const {host,guest,step}=await pair()
 step(5)
 guest.blockSignals=true
 assert.equal(guest.api.signal('fire'),false)
 assert.equal(guest.api.signalReadyIn(),0)
 guest.blockSignals=false
 assert.ok(guest.api.signal('fire'))
 host.blockSignals=true
 step(10)
 assert.deepEqual(host.signals,[[1,'fire']])
 assert.deepEqual(guest.signals,[])
 host.blockSignals=false
 step(12)
 assert.deepEqual(guest.signals,host.signals)
 assert.equal(host.signals.length,1)
 host.blockSignals=true
 assert.ok(host.api.signal('thanks'))
 step(190)
 host.blockSignals=false
 step(8)
 assert.deepEqual(guest.signals,[[1,'fire']])
})

test('the host shares opening prep without advancing WAVE 1 and clears it at the start',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 assert.equal(guest.game.prepLeft,10)
 step(300)
 for(const {game} of [host,guest]){
  assert.ok(Math.abs(game.prepLeft-5)<.1)
  assert.equal(game.t,0)
  assert.equal(game.waves.calm,ZGame.WAVE_CALM)
 }
 step(312)
 for(const {game} of [host,guest]){
  assert.equal(game.prepLeft,0)
  assert.ok(game.t>0&&game.t<.3)
  assert.ok(game.waves.calm>3)
 }
})

test('each waiting player can train locally while the real game stays in the lobby',async()=>{
 const {host,guest,step}=await pair({train:true})
 host.api.train();guest.api.train()
 const local=guest.game
 step(10,{},true,true)
 for(const p of [host,guest]){
  assert.equal(p.training,2)
  assert.equal(p.game.p.slot,0)
  assert.deepEqual(Array.from(p.game.squad,m=>m.vaccine),[1,1,1,1])
  assert.equal(p.game.waves.breakLeft,0)
  assert.equal(p.out.length,0)
 }
 host.game.t=30;guest.game.kills=2
 step(2)
 host.api.stopTraining()
 assert.equal(host.summary.waves,1)
 assert.equal(host.practice.length,1)
 assert.equal(host.practice[0].score,500)
 host.api.start();step(10)
 assert.equal(guest.practice.length,1)
 assert.equal(guest.practice[0].score,200)
 assert.notEqual(guest.game,local)
 assert.equal(guest.game.p.slot,1)
 for(const p of [host,guest]){
  assert.equal(p.game.waves.score,0)
  assert.equal(p.game.waves.breakLeft,0)
  assert.equal(p.game.waves.number,1)
  assert.ok(p.game.t>0&&p.game.t<1)
 }
})

test('public CPU matchmaking launches one local squad and keeps the room available',async()=>{
 const {host,guest,step}=await pair({train:true,publicMatch:true,cpuWait:true})
 const field=host.game
 assert.ok(field)
 assert.equal(host.training,2)
 assert.equal(field.squad.filter(m=>m.cpu).length,3)
 assert.equal(guest.playing,undefined)
 host.api.train()
 assert.equal(host.game,field)
 field.t=30
 step(4,null)
 assert.equal(field.waves.breakLeft,10)
 host.api.stopTraining()
 assert.equal(host.practice.length,1)
 assert.equal(host.practice[0].size,4)
 assert.equal(host.practice[0].cpu,3)
 assert.equal(host.practice[0].waves,1)
 host.api.start();step(12)
 assert.equal(guest.game.waves.number,1)
 assert.equal(host.game.waves.score,0)
 assert.equal(host.game.squad.length,2)
})

test('losing the waiting room does not drop the local practice run or post it twice',async()=>{
 const {guest}=await pair({train:true})
 guest.api.train()
 const g=guest.game
 guest.disconnect()
 assert.equal(guest.notice,'waveOffline')
 assert.equal(guest.training,0)
 assert.equal(guest.practice,undefined)
 g.t=30
 guest.engine.tick(1/60,{})
 assert.ok(g.t>30)
 assert.equal(g.waves.cleared,1)
 guest.api.stopTraining()
 guest.api.stopTraining()
 assert.equal(guest.summary.waves,1)
 assert.equal(guest.practice.length,1)
 assert.equal(guest.practice[0].score,500)
 assert.equal(guest.out.length,0)
})

test('CPU orders go to one or all, and follow the sender on both screens',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(10)
 function checkOrders(a,b){
  for(const p of [host,guest]){
   const current=Array.from(p.game.squad.filter(m=>m.cpu),m=>[m.order,m.commander])
   assert.deepEqual(current,[a,b])
   assert.ok(p.game.squad.filter(m=>!m.cpu).every(m=>m.order===undefined))
  }
 }
 const auto=['auto',null]
 checkOrders(auto,auto)
 assert.ok(guest.api.order(2,'follow'))
 assert.equal(host.game.squad[2].order,'auto')
 step(6)
 checkOrders(['follow',1],auto)
 assert.ok(host.api.order(3,'guard'))
 step(6)
 checkOrders(['follow',1],['guard',0])
 assert.ok(guest.api.order(-1,'gather'))
 step(6)
 checkOrders(['gather',1],['gather',1])
 assert.ok(host.api.order(2,'follow'))
 step(6)
 checkOrders(['follow',0],['gather',1])
 assert.ok(guest.api.order(-1,'auto'))
 step(6)
 checkOrders(auto,auto)
})

test('break duties and combat roles are independent, targetable and cleared on both screens',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(12)
 function checkTasks(a,b){
  for(const {game} of [host,guest]){
   assert.deepEqual(Array.from(game.squad.filter(m=>m.cpu),m=>[m.duty,m.order,m.commander]),[a,b])
   assert.ok(game.squad.every(m=>m.cpu||m.duty===undefined))
  }
 }
 const idle=['none','auto',null]
 checkTasks(idle,idle)
 assert.ok(host.api.order(2,'follow'))
 assert.ok(guest.api.order(-1,'trap'))
 assert.equal(host.game.squad[2].duty,'none')
 step(6)
 checkTasks(['trap','follow',0],['trap','auto',null])
 assert.ok(host.api.order(3,'barricade'))
 assert.ok(guest.api.order(-1,'gather'))
 step(6)
 checkTasks(['trap','gather',1],['barricade','gather',1])
 assert.ok(guest.api.order(2,'dutyOff'))
 assert.ok(guest.api.order(3,'auto'))
 step(6)
 checkTasks(['none','gather',1],['barricade','auto',null])
 assert.ok(host.api.order(-1,'dutyOff'))
 step(6)
 checkTasks(['none','gather',1],idle)
})

test('gate assignments sync by seat and temporarily replace the original break task',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(6)
 const checkBots=(a,b)=>{
  for(const p of [host,guest]){
   assert.equal(p.gates,3)
   assert.deepEqual(Array.from(p.game.squad.filter(m=>m.cpu),m=>[m.gate,m.duty,m.order,m.commander]),[a,b])
   assert.ok(p.game.squad.every(m=>m.cpu||m.gate===undefined))
  }
 }
 assert.ok(host.api.order(2,'trap'))
 assert.ok(guest.api.order(-1,'gateA'))
 step(6)
 const post=[0,'barricade','guard',1]
 checkBots(post,post)
 assert.equal(guest.api.order(2,'trap'),false)
 assert.equal(host.api.order(-1,'dutyOff'),false)
 assert.ok(host.api.order(2,'gateC'))
 assert.ok(guest.api.order(3,'gateB'))
 step(6)
 checkBots([2,'barricade','guard',0],[1,'barricade','guard',1])
 assert.ok(guest.api.order(2,'guard'))
 assert.ok(host.api.order(3,'auto'))
 step(6)
 checkBots([null,'trap','guard',1],[null,'none','auto',null])
})

test('entrance guards keep their post through rescue and their commander leaving',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true})
 step(6)
 assert.ok(guest.api.order(2,'gateA'))
 step(6)
 const g=host.game,bot=g.squad[2]
 Object.assign(bot,{hp:0,down:1,turn:10,x:-1,z:6})
 Object.assign(g.p,{x:0,z:6,vaccine:1})
 step(6)
 assert.equal(host.api.order(2,'gateB'),false)
 host.api.revive(2)
 step(190)
 for(const p of [host,guest]){
  const m=p.game.squad[2]
  assert.ok(m.hp>0)
  assert.deepEqual([m.order,m.gate,m.duty],['guard',0,'barricade'])
 }
 assert.ok(guest.api.order(2,'gateB'))
 step(6)
 assert.equal(bot.commander,1)
 host.dropGuest()
 assert.deepEqual([bot.order,bot.gate,bot.commander],['guard',1,null])
})

test('commands reject missing gates locally and over the wire, including during recruitment',async()=>{
 const {host,guest,step}=await pair({cpu:true,seed:1})
 step(6)
 for(const p of [host,guest]){
  assert.equal(p.gates,2)
  assert.equal(p.api.order(2,'gateC'),false)
  assert.equal(p.api.order(0,'gateA'),false)
 }
 host.receive({type:'input',commands:[[1,'order',-1,'gateC'],[2,'order',2,'gateD']]})
 assert.ok(host.game.squad.every(m=>m.gate==null))
 const room=await pair({train:true,seed:1})
 room.guest.api.train()
 room.guest.engine.hud()
 assert.equal(room.guest.gates,2)
 assert.equal(room.guest.api.order(2,'gateC'),false)
 assert.ok(room.guest.api.order(2,'gateB'))
 assert.equal(room.guest.game.squad[2].gate,1)
 assert.equal(room.guest.out.length,0)
})

test('legacy hosts with entrances but no assignment support hide the commands',async()=>{
 const {host,guest}=await pair({train:true})
 host.api.cpu()
 const start=host.out.shift()
 delete start.gateOrders
 guest.receive(start)
 guest.receive(host.out.shift())
 guest.engine.hud()
 assert.equal(guest.game.gates.length,3)
 assert.equal(guest.gates,0)
 assert.equal(guest.api.order(-1,'gateA'),false)
 assert.ok(guest.api.order(-1,'guard'))
})

test('a malformed post cannot assign a human, override a task or point outside the map',async()=>{
 for(const [slot,gate] of [[0,0],[2,0],[2,-1],[2,1.5],[2,2],[2,'0'],[4,0]]){
  const {host,guest}=await pair({holdInitial:true,cpu:true,seed:1})
  const frame=host.out.shift()
  frame.posts=[]
  frame.posts[slot]=gate
  if(gate!==0)frame.builders=[null,null,'barricade']
  assert.throws(()=>guest.receive(frame),/Seat 1 failed: network/)
 }
})

test('waiting-room construction orders belong only to their local CPU run',async()=>{
 const {host,guest,step}=await pair({train:true})
 host.api.train();guest.api.train()
 assert.ok(guest.api.order(-1,'barricade'))
 assert.ok(guest.api.order(3,'trap'))
 assert.ok(guest.api.order(2,'follow'))
 step(6)
 const tasks=peer=>peer.game.squad.filter(m=>m.cpu).map(m=>m.duty)
 assert.deepEqual(tasks(guest),['barricade','barricade','trap'])
 assert.deepEqual(tasks(host),['none','none','none'])
 assert.equal(guest.out.length,0)
 assert.equal(guest.api.order(0,'trap'),false)
 guest.disconnect()
 assert.deepEqual(tasks(guest),['barricade','barricade','trap'])
 assert.ok(guest.api.order(-1,'dutyOff'))
 assert.deepEqual(tasks(guest),['none','none','none'])
})

test('remote orders cannot drive a human, impersonate another commander or replay an old order',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(12)
 const send=commands=>host.receive({type:'input',commands,move:{}})
 send([[1,'order',2,'gather',0]])
 assert.equal(host.game.squad[2].commander,1)
 send([[1,'order',2,'guard'],[2,'order',2,'bad'],[3,'order',0,'guard'],[4,'order',null,'follow']])
 assert.equal(host.game.squad[2].order,'gather')
 assert.equal(host.game.squad[0].order,undefined)
 send([[5,'order',2,'trap'],[5,'order',2,'dutyOff'],[6,'order',1,'barricade'],[7,'order',0,'trap']])
 assert.equal(host.game.squad[2].duty,'trap')
 assert.equal(host.game.squad[2].order,'gather')
 assert.equal(host.game.squad[0].duty,undefined)
 assert.equal(host.game.squad[1].duty,undefined)
 for(const p of [host,guest]){
  assert.equal(p.api.order(1,'guard'),false)
  assert.equal(p.api.order(-1,'bad'),false)
  assert.equal(p.api.order('2','follow'),false)
  assert.equal(p.api.order(0,'trap'),false)
  assert.equal(p.api.order('2','barricade'),false)
  assert.equal(p.api.order(-1,'none'),false)
  assert.equal(p.api.order(-1,'cook'),false)
 }
 for(const p of await pair().then(({host,guest})=>[host,guest]))assert.equal(p.api.order(-1,'guard'),false)
})

test('follow and gathering end when the sender falls or leaves, fire duty stays, downed CPUs ignore orders',async()=>{
 for(const gone of ['down','exit']){
  const {host,guest,step}=await pair({cpu:true})
  step(10)
  guest.api.order(2,gone==='exit'?'follow':'gather')
  guest.api.order(3,'guard')
  guest.api.order(-1,'trap')
  step(6)
  const [,human,escort,sentry]=host.game.squad
  assert.equal(escort.commander,1)
  assert.equal(sentry.commander,1)
  if(gone==='exit')host.dropGuest()
  else{
   Object.assign(human,{hp:0,down:1})
   step(6)
   assert.equal(guest.api.order(3,'follow'),false)
   host.receive({type:'input',commands:[[10,'order',3,'follow'],[11,'order',-1,'dutyOff']]})
   assert.equal(guest.game.squad[2].order,'auto')
  }
  assert.deepEqual([escort.order,escort.commander,sentry.order,sentry.commander],['auto',null,'guard',null])
  assert.equal(escort.duty,'trap')
  assert.equal(sentry.duty,'trap')
  Object.assign(sentry,{hp:0,down:1})
  step(3)
  assert.equal(host.api.order(3,'guard'),false)
  assert.equal(host.api.order(3,'dutyOff'),false)
  assert.ok(host.api.order(-1,'barricade'))
  assert.equal(escort.duty,'barricade')
  assert.equal(sentry.duty,'trap')
  assert.ok(host.api.order(-1,'guard'))
  assert.equal(sentry.order,'auto')
  assert.equal(escort.order,'guard')
 }
})

test('both peers ignore CPU commands while an invite is paused',async()=>{
 const {host,guest,step}=await pair({cpu:true})
 step(15)
 guest.hide(true);step(8,null)
 assert.equal(host.api.order(-1,'follow'),false)
 assert.equal(guest.api.order(-1,'gather'),false)
 assert.equal(host.api.order(-1,'trap'),false)
 assert.equal(guest.api.order(-1,'barricade'),false)
 guest.hide(false);step(30)
 assert.ok(host.api.order(2,'guard'))
 step(4)
 assert.equal(guest.game.squad[2].order,'guard')
 assert.equal(guest.game.squad[3].order,'auto')
})

test('CPU seats use host simulation, do not require a channel and get their own leaderboard',async()=>{
 const {host,guest,step}=await pair({cpu:true,holdInitial:true})
 const g=host.game
 for(const world of [g,guest.game]){
  assert.deepEqual(Array.from(world.squad,m=>!!m.cpu),[false,false,true,true])
 }
 const z=g.squad[2].z
 step(18,null)
 assert.equal(g.t,0)
 assert.equal(g.squad[2].z,z)
 step(5)
 // A downed host must not suppress bot actions, including medical aid.
 Object.assign(g.squad[0],{hp:0,down:1,turn:0,x:0,z:6})
 Object.assign(g.squad[2],{x:-1,z:6,vaccine:1})
 g.enemies.length=0
 step(215)
 for(const world of [g,guest.game]){
  assert.ok(world.squad[0].hp>0)
  assert.equal(world.squad[2].vaccine,0)
  assert.ok(world.squad[2].cpu)
 }
 assert.equal(g.p.slot,0);assert.equal(guest.game.p.slot,1)
 assert.equal(host.sync,false)
 const t=g.t
 guest.hide(true);step(130,null)
 assert.equal(g.t,t)
 guest.hide(false);step(30)
 assert.ok(g.t>t)
 g.t=20*ZGame.WAVE_CYCLE-1/60;step(2)
 assert.equal(g.result,'')
 for(const m of g.squad)Object.assign(m,{hp:0,down:1})
 step(2)
 host.engine.finish();guest.engine.finish()
 assert.equal(host.record.cpu,2)
 assert.equal(host.record.size,4)
 assert.equal(host.record.waves,20)
 assert.equal(host.submit,true)
 assert.equal(guest.submit,false)
 assert.deepEqual({...host.record},{...guest.record})
})

test('CPU play survives a sign-in failure and ignores a room opened after quitting',async()=>{
 for(const cancel of [false,true]){
  let game,open,stop,signal,closed=false,offline=false,summary=false
  const api={},net={open:options=>new Promise((resolve,reject)=>{
   signal=options.signal;open=resolve;stop=reject
  })}
  const ui={init:h=>Object.assign(api,h),lobby(){assert.fail('unexpected lobby')},training(){},
   trainingRoster(n){assert.equal(n,0)},waveResult(row,n){assert.equal(n,0);summary=true}}
  const init=vm.runInNewContext(source,{
   ZGame,ZTeammates:require('../teammates.js'),ZSquadUI:ui,ZCoopNet:net,
   ZTeamRank:{init(){},recordCpu(){}},AbortController,addEventListener(){},
   performance:{now:()=>1000},crypto:{getRandomValues:arr=>arr.fill(502)},
   createZScores:()=>({newId:()=>'a'.repeat(32)})
  }).init
  const engine=init({view:{obstacles:[]},standardize:()=>false,begin:g=>{game=g},emit(){},
   standby(){},notify:key=>{offline=key==='waveOffline'}})
  const done=api.connect({mode:'public',cpuWait:true})
  assert.equal(game.squad.filter(m=>m.cpu).length,3)
  engine.tick(1/60,{})
  assert.ok(game.t>0)
  if(cancel){
   api.stopTraining()
   assert.ok(signal.aborted)
   open({slot:0,close(){closed=true}})
   await done
   assert.ok(closed&&summary&&!offline)
  }else{
   stop(Error('authFailed'))
   await done
   assert.ok(offline&&!summary)
   const before=game.t
   engine.tick(1/60,{})
   assert.ok(game.t>before)
   assert.ok(api.canSignal()&&api.signal('thanks'))
   api.stopTraining()
   assert.ok(summary)
  }
 }
})

test('CPU fills nonconsecutive vacancies up to four and never waits for a bot acknowledgement',async()=>{
 for(const seats of [[0],[0,2],[0,1,3],[0,1,2,3]]){
  const sent=[],api={},rank={}
  let onPeers,world
  const net={open:async options=>{
   onPeers=options.onPeers
   return {slot:0,lock(){},close(){},send(to,data){sent.push({to,data});return true}}
  }}
  const ui={init:h=>Object.assign(api,h),lobby(){},play(){},hud(){},finish(){}}
  const init=vm.runInNewContext(source,{
   ZGame,ZTeammates:require('../teammates.js'),ZSquadUI:ui,ZCoopNet:net,
   ZTeamRank:{init(){},finish:r=>Object.assign(rank,r)},AbortController,addEventListener(){},
   performance:{now:()=>1000},crypto:{getRandomValues:arr=>arr.fill(502)},
   createZScores:()=>({newId:()=>'a'.repeat(32)})
  }).init
  const engine=init({view:{obstacles:[]},standardize:()=>false,begin:g=>{world=g},emit(){},notify(){}})
  if(seats.length>1){await api.connect({mode:'public'});onPeers(seats)}
  api.cpu()
  if(seats.length===4){assert.equal(world,undefined);continue}
  assert.equal(world.squad.length,4)
  assert.ok(world.squad.every(m=>!!m.cpu===!seats.includes(m.slot)))
  if(seats.length===1){
   assert.ok(api.canSignal()&&api.signal('thanks'))
   assert.equal(sent.length,0)
  }
  assert.ok(api.order(-1,'barricade'))
  assert.ok(world.squad.every(m=>m.cpu?m.duty==='barricade':m.duty===undefined))
  assert.ok(sent.every(({to})=>to&&seats.includes(to)))
  if(seats.length>1){
   // Drop all remote humans while waiting for their very first input frame.
   onPeers([0])
   assert.equal(world.squad.length,5-seats.length)
   assert.ok(world.squad.slice(1).every(m=>m.cpu))
  }
  engine.tick(1/60,{})
  assert.ok(world.t>0)
  engine.finish()
  assert.equal(rank.cpu,4-seats.length)
  assert.equal(rank.size,4)
 }
})

test('a remaining walker keeps the wave active on both screens until a guest kills it',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game
 Object.assign(g.squad[0],{x:-3,z:6})
 Object.assign(g.squad[1],{x:0,z:6,a:0})
 const last=g.spawn('walker',0,9)
 g.t=ZGame.WAVE_SECONDS-1/60
 step(12)
 assert.ok(last.z<9,'the remaining walker keeps advancing')
 last.stun=15
 for(const {game} of [host,guest])game.action('supply',{wave:2,kind:'wood'})
 step(ZGame.WAVE_BREAK*60+6)
 for(const {game} of [host,guest]){
  const w=game.waves
  assert.ok(game.t>ZGame.WAVE_CYCLE)
  assert.deepEqual([w.number,w.remaining,w.breakLeft,w.cleared,w.score],[1,0,0,0,0])
  assert.ok(!w.quiet)
  assert.equal(game.enemies.length,1)
  assert.equal(game.enemies[0].id,last.id)
  assert.equal(ZGame.supplyWave(game),0)
  assert.ok(game.squad.every(m=>!m.supplyWave&&m.wood===1))
 }
 guest.game.action('swap','pistol')
 step(6)
 guest.game.action('attack',0)
 step(6)
 for(const {game} of [host,guest]){
  const w=game.waves
  assert.ok(!game.enemies.some(e=>!e.dead),'the finishing shot does not summon another attacker')
  assert.equal(game.squad[1].kills,1)
  assert.deepEqual([w.number,w.breakLeft,w.cleared,w.score],[1,ZGame.WAVE_BREAK,1,600])
  assert.equal(ZGame.supplyWave(game),2)
 }
 guest.game.action('supply',{wave:2,kind:'wood'})
 step(ZGame.WAVE_BREAK*60-12)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.breakLeft,1)
  assert.equal(game.squad[1].wood,4)
 }
 step(12)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.number,2)
  assert.equal(game.waves.breakLeft,0)
  assert.equal(game.waves.score,600)
 }
})

test('a mutation at the end of a wave delays both supply trays until the infected is gone',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game
 Object.assign(g.squad[1],{hp:0,down:1,turn:.2})
 g.t=ZGame.WAVE_SECONDS-1/60
 step(18)
 for(const {game} of [host,guest]){
  assert.ok(game.squad[1].feral)
  assert.ok(game.enemies.some(e=>e.feralSlot===1))
  assert.equal(game.waves.breakLeft,0)
  assert.equal(ZGame.supplyWave(game),0)
 }
 g.enemies.find(e=>e.feralSlot===1).feralLeft=.05
 step(9)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.breakLeft,ZGame.WAVE_BREAK)
  assert.equal(game.waves.cleared,1)
  assert.equal(ZGame.supplyWave(game),2)
  assert.equal(game.kills,0)
 }
})

test('both screens wait for the three-second vaccine rescue before offering supplies',async()=>{
 for(const medic of [0,1]){
  const {host,guest,step}=await pair()
  step(12)
  const patient=1-medic,worlds=[host.game,guest.game],helper=medic?guest:host
  host.game.t=ZGame.WAVE_SECONDS
  Object.assign(host.game.squad[medic],{x:0,z:6})
  Object.assign(host.game.squad[patient],{x:1,z:6,hp:0,down:1,turn:12})
  step(6)
  for(const world of worlds){
   assert.equal(world.waves.breakLeft,0)
   assert.equal(ZGame.supplyWave(world),0)
   assert.ok(world.squad[patient].turn>11&&world.squad[patient].turn<12)
  }
  if(medic){
   // A remote move cancels the injection without spending the dose.
   helper.api.revive(patient)
   step(60)
   for(const world of worlds)assert.ok(world.squad[patient].rescue>.3)
   step(6,{x:-1});step(6)
   for(const world of worlds){
    assert.equal(world.squad[medic].reviving,null)
    assert.equal(world.squad[patient].rescue,0)
    assert.equal(world.squad[medic].vaccine,1)
   }
  }
  const remaining=host.game.squad[patient].turn
  helper.api.revive(patient)
  step(179)
  for(const world of worlds){
   assert.equal(world.waves.breakLeft,0)
   assert.equal(ZGame.supplyWave(world),0)
   assert.equal(world.p.slot,medic)
   assert.equal(world.squad[medic].vaccine,1)
   assert.equal(world.squad[medic].reviving,patient)
   const m=world.squad[patient]
   assert.ok(Math.abs(m.turn-remaining)<.001,'the injection pauses the mutation timer on both screens')
   assert.equal(m.hp,0)
   assert.ok(m.rescue>.97&&m.rescue<1)
  }
  step(1)
  for(const [slot,world] of worlds.entries()){
   assert.equal(world.p.slot,slot)
   assert.equal(world.squad[medic].vaccine,0)
   assert.equal(world.squad[medic].reviving,null)
   const m=world.squad[patient]
   assert.equal(m.hp,35)
   assert.equal(m.down,0)
   assert.equal(m.turn,0)
   assert.equal(m.riseLeft,ZGame.RISE_SECONDS)
  }
  if(patient===1){
   // The protected rise is a visual cue, not an extra input lock.
   step(6,{x:1})
   for(const world of worlds)assert.ok(world.squad[patient].x>1)
  }else{
   step(72)
   for(const world of worlds)assert.ok(world.squad[patient].riseLeft>0)
   step(6)
  }
  for(const world of worlds){
   assert.equal(world.squad[patient].riseLeft,0)
   assert.equal(world.waves.cleared,1)
   assert.ok(world.waves.breakLeft>=ZGame.WAVE_BREAK-1)
   assert.equal(ZGame.supplyWave(world),2)
  }
 }
})

test('single and paired omens continue from the last five break seconds to arrival on both screens',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const worlds=[host.game,guest.game]
 for(const wave of [3,4,5,6]){
  host.game.enemies.length=0
  host.game.t=(wave-1)*ZGame.WAVE_CYCLE-5.1
  step(3)
  for(const world of worlds)assert.ok(!world.omen)
  step(12)
  const {elite,heading,flashes,partner}=host.game.omen
  assert.ok(Number.isFinite(heading))
  assert.equal(!!partner,wave>=5)
  const expected=new Set([elite])
  if(partner){
   assert.ok(Number.isFinite(partner.heading))
   assert.notEqual(partner.elite,elite)
   expected.add(partner.elite)
  }
  assert.ok(flashes.length===2||flashes.length===3)
  assert.ok(flashes.every((t,i)=>t>0&&t<(i?flashes[i-1]:ZGame.OMEN_SECONDS)))
  for(let i=0;i<83;i++){
   for(const world of worlds){
    assert.equal(world.waves.number,i<49?wave-1:wave)
    assert.equal(world.omen.elite,elite)
    assert.equal(world.omen.heading,heading)
    assert.equal(world.omen.partner?.elite,partner?.elite)
    assert.equal(world.omen.partner?.heading,partner?.heading)
    assert.deepEqual([...world.omen.flashes],[...flashes])
    assert.ok(Math.abs(world.omen.left-(8.35-i/10))<.001)
    assert.ok(!world.enemies.some(e=>e.elite))
   }
   step(6)
  }
  step(9)
  for(const world of worlds){
   assert.ok(!world.omen)
   assert.deepEqual(new Set(world.enemies.map(e=>e.elite).filter(Boolean)),expected)
  }
 }
})

test('longer omens use a separate field while legacy fifth-wave warnings remain readable',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 for(const wave of [3,5,6]){
  host.game.t=(wave-1)*ZGame.WAVE_CYCLE
  step(3,{},false,true)
  const state=host.out.shift()
  const {elite,heading,flashes,left}=host.game.omen
  assert.equal(state.omen,undefined)
  assert.deepEqual(state.approach,[left,elite,heading,...flashes])
  assert.equal(!!state.omenPartner,wave>=5)
  delete state.omenPartner
  delete state.approach
  if(wave===5)state.omen=[elite,heading,2.5,1.5,.5]
  guest.receive(state)
  assert.equal(guest.game.omen?.elite,wave===5?elite:undefined)
  if(wave===5)assert.equal(guest.game.omen.left,guest.game.waves.calm)
  assert.ok(!guest.game.omen?.partner)
 }
})

test('a surviving guard and a whole pack leave one boss slot on both screens',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game
 g.spawn('guard',-8,4)
 for(let i=0;i<3;i++)g.spawn('hound',8,i*2)
 g.t=4*ZGame.WAVE_CYCLE
 step(6)
 const incoming=g.omen.elite
 assert.ok(!['hound','guard'].includes(incoming))
 for(const world of [g,guest.game]){
  assert.equal(world.omen.elite,incoming)
  assert.ok(!world.omen.partner)
 }
 step(210)
 g.t=5*ZGame.WAVE_CYCLE
 step(6)
 for(const world of [g,guest.game]){
  assert.ok(!world.omen)
  const types=world.enemies.map(e=>e.elite).filter(Boolean)
  assert.deepEqual(types.sort(),['guard','hound','hound','hound',incoming].sort())
 }
})

test('both peers see the elite tell and the same cancellation, reinforcement, loot and kill',async()=>{
 for(const interrupt of [false,true]){
  const {host,guest,step}=await pair()
  step(15)
  const g=host.game
  combat(g)
  const howler=g.spawn('howler',.3,7)
  const normal=g.spawn('brute',-9,6);normal.stun=15
  g.squad[1].flashbang=1
  step(44)
  for(const peer of [host,guest]){
   const e=peer.game.enemies.find(i=>i.id===howler.id)
   assert.ok(e.howler&&e.howl>2&&e.howl<2.5&&e.max===640)
   assert.ok(!peer.game.enemies.find(i=>i.id===normal.id).howler)
   assert.deepEqual(peer.howls,['howlerArrive','howlerCharge'])
  }
  if(interrupt)guest.game.action('flashbang')
  step(150)
  for(const peer of [host,guest]){
   assert.equal(peer.game.enemies.filter(e=>e.kind==='runner').length,interrupt?0:2)
   assert.equal(peer.howls.at(-1),interrupt?'howlerStop':'howlerCall')
   assert.equal(peer.game.enemies.find(i=>i.howler).howl,0)
  }
  const before=g.items.length
  howler.hp=1
  guest.game.action('grenade')
  step(12)
  for(const peer of [host,guest]){
   assert.equal(peer.howls.at(-1),'howlerKill')
   assert.equal(peer.game.squad[1].kills,1)
   assert.equal(peer.game.kills,1)
   const drops=Array.from(peer.game.items.slice(before),i=>i.kind)
   assert.equal(drops.length,1)
   assert.ok(['ammo','kit','cache'].includes(drops[0]))
   assert.deepEqual(drops,Array.from(g.items.slice(before),i=>i.kind))
  }
 }
})

test('a guest sees assigned CPU construction, including continued barricade reinforcement',async()=>{
 for(const key of ['trap','barricade']){
  const {host,guest,step}=await pair({cpu:true})
  step(12)
  assert.ok(guest.api.order(2,key))
  step(18)
  const g=host.game,worker=g.squad[2]
  assert.equal(worker.duty,key)
  assert.ok(!worker.holding)
  for(const m of g.squad)Object.assign(m,{x:4+m.slot*2,z:5})
  Object.assign(worker,{x:-2,z:5,a:0,wood:3})
  g.t=ZGame.WAVE_SECONDS;g.fire=44
  let sawBuild=false,sawReinforce=false
  for(let frame=0;frame<600;frame+=3){
   step(3)
   const job=worker.holding,remote=guest.game.squad[2].holding
   if(job?.key!==key)continue
   assert.equal(remote.key,key)
   assert.equal(remote.id,job.id)
   assert.ok(Math.abs(remote.progress-job.progress)<.001)
   assert.equal(!!remote.reinforcing,!!job.reinforcing)
   if(remote.reinforcing)sawReinforce=true
   else sawBuild=true
  }
  assert.ok(sawBuild)
  assert.equal(sawReinforce,key==='barricade')
  for(const world of [g,guest.game]){
   assert.equal(world.squad[2].duty,key)
   const site=world.traps.find(b=>b.kind===(key==='trap'?'stake':'barricade'))
   assert.ok(site)
   if(key==='barricade')assert.ok(site.reinforcements>=1)
  }
 }
})

test('guest cancellation during opening prep releases a CPU without spending wood',async()=>{
 const {host,guest,step}=await pair({cpu:true,preparing:true})
 step(12)
 const worker=host.game.squad[2]
 Object.assign(worker,{x:-2,z:5,a:0,wood:3})
 assert.ok(host.api.order(2,'guard'))
 assert.ok(guest.api.order(2,'trap'))
 step(30)
 assert.equal(guest.game.squad[2].holding?.key,'trap')
 assert.ok(guest.api.order(2,'dutyOff'))
 step(12)
 for(const {game} of [host,guest]){
  const m=game.squad[2]
  assert.equal(m.duty,'none')
  assert.equal(m.order,'guard')
  assert.equal(m.wood,3)
  assert.ok(!m.holding)
  assert.equal(game.traps.length,0)
 }
})

test('a guest seals the marked opening and both peers see the first wave attack its panel',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 const g=host.game,gate=g.gates[0],builder=g.squad[1]
 // Stand inside A and aim slightly off centre so this placement must snap.
 Object.assign(builder,{x:gate.x+1.35*Math.sin(gate.a),z:gate.z+1.35*Math.cos(gate.a),a:gate.a+Math.PI+.15})
 step(12)
 const preview=guest.game.buildSite('barricade')
 assert.ok(preview&&ZGame.dist(preview,gate)<.001)
 guest.game.action('barricade')
 step(85)
 for(const {game} of [host,guest]){
  assert.equal(game.squad[1].wood,0)
  const [panel]=game.traps
  assert.equal(panel.kind,'barricade')
  assert.ok(ZGame.dist(panel,gate)<.001)
  assert.ok(Math.abs(Math.cos(panel.a-gate.a))>.999)
 }
 // Return to camp so the first lane meets the spawn safety distance.
 Object.assign(builder,{x:-.9,z:4.1})
 g.prepLeft=0
 step(ZGame.WAVE_CALM*60+10)
 const attacker=g.enemies.find(e=>ZGame.dist(e,gate)<3)
 assert.ok(attacker)
 for(let t=0;t<180&&g.traps[0].hp===ZGame.BARRICADE_HP;t++)step(1)
 step(6)
 for(const {game} of [host,guest]){
  assert.ok(game.traps[0].hp<ZGame.BARRICADE_HP)
  assert.equal(game.traps[0].hp,g.traps[0].hp)
  const e=game.enemies.find(o=>o.id===attacker.id)
  assert.ok((e.x-gate.x)*Math.sin(gate.a)+(e.z-gate.z)*Math.cos(gate.a)<0)
 }
})

test('radar reads exact gate durability on both peers through damage, reinforcement and destruction',async()=>{
 const {host,guest,step}=await pair({preparing:true})
 const g=host.game,gate=g.gates[1],s=Math.sin(gate.a),c=Math.cos(gate.a)
 const check=expected=>{
  for(const {game} of [host,guest]){
   const fence=game.gateFence(game.gates[1])
   assert.deepEqual(fence&&[fence.hp,fence.max],expected)
   assert.equal(game.gateFence(game.gates[0]),undefined)
  }
 }
 Object.assign(g.squad[1],{x:gate.x+1.35*s,z:gate.z+1.35*c,a:gate.a+Math.PI,wood:2})
 step(12)
 check(undefined)
 guest.game.action('barricade')
 step(85)
 check([100,100])
 const panel=g.gateFence(gate)
 panel.hp=25
 step(10)
 check([25,100])
 step(120)
 check([85,160])
 // A reinforced panel is critical at 40 HP, even though the base is 100.
 panel.hp=40
 step(10)
 check([40,160])
 g.prepLeft=0
 combat(g)
 g.spawn('walker',gate.x-s,gate.z-c)
 for(let n=0;n<300&&g.gateBlocked(gate);n++)step(1)
 step(8)
 check(undefined)
})

test('a guest builds nonlethal cover that blocks both peers until the enemy breaks it',async()=>{
 const {host,guest,step}=await pair()
 const g=host.game
 Object.assign(g.squad[0],{x:-5,z:6})
 Object.assign(g.squad[1],{x:0,z:6,a:0})
 step(24)
 guest.game.action('barricade')
 step(35)
 for(const peer of [host,guest]){
  const q=peer.game.squad[1]
  assert.equal(q.holding?.key,'barricade')
  assert.ok(q.holding.progress>0&&q.holding.progress<1)
  assert.equal(q.wood,1)
 }
 step(44)
 for(const peer of [host,guest]){
  const world=peer.game
  assert.equal(world.traps[0].kind,'barricade')
  assert.equal(world.squad[1].wood,0)
  world.select(world.squad[1])
  assert.ok(world.limit(0,3)<1)
  world.select(world.squad[peer===host?0:1])
 }
 combat(g)
 const e=g.spawn('walker',0,8)
 for(let frame=0;frame<650&&g.traps.length;frame++)step(1)
 step(5)
 assert.equal(e.hp,e.max)
 for(const peer of [host,guest]){
  const world=peer.game
  assert.equal(world.traps.length,0)
  world.select(world.squad[1])
  assert.equal(world.limit(0,3),3)
 }
})
test('a guest can hold through placement, release mid-upgrade and resume a damaged fence',async()=>{
 const {host,guest,step}=await pair()
 Object.assign(host.game.squad[0],{x:-4,z:7})
 Object.assign(host.game.squad[1],{x:0,z:7,a:0,wood:3})
 step(12)
 guest.game.action('barricade')
 const job=guest.game.holding
 step(84)
 assert.equal(guest.game.holding,job)
 assert.ok(job.reinforcing)
 assert.equal(job.duration,2)
 for(const {game:g} of [host,guest]){
  assert.equal(g.traps.length,1)
  assert.equal(g.traps[0].id,job.id)
  assert.equal(g.traps[0].reinforcements,0)
  assert.equal(g.squad[1].wood,2)
 }
 host.game.traps[0].hp-=20
 step(132)
 assert.equal(guest.game.holding,job)
 guest.game.cancelHold()
 step(150)
 for(const {game:g} of [host,guest]){
  const [b]=g.traps
  assert.equal(g.squad[1].holding,null)
  assert.deepEqual([b.hp,b.max,b.reinforcements,g.squad[1].wood],[140,160,1,1])
 }
 guest.game.action('barricade')
 step(12)
 assert.equal(guest.game.holding.id,job.id)
 assert.ok(guest.game.holding.reinforcing)
 step(120)
 for(const {game:g} of [host,guest]){
  const [b]=g.traps
  assert.equal(g.traps.length,1)
  assert.equal(g.squad[1].holding,null)
  assert.deepEqual([b.hp,b.max,b.reinforcements,g.squad[1].wood],[200,220,2,0])
 }
})

test('a stalled uplink stops further reinforcement spending',async()=>{
 const {host,guest,step}=await pair({publicMatch:true})
 Object.assign(host.game.squad[0],{x:-4,z:7})
 Object.assign(host.game.squad[1],{x:0,z:7,a:0,wood:5})
 step(12)
 guest.game.action('barricade')
 step(84)
 assert.ok(guest.game.holding.reinforcing)
 step(240,null,true)
 assert.equal(host.game.squad[1].holding,null)
 assert.equal(host.game.squad[1].wood,4)
 assert.equal(host.game.traps[0].max,100)
})

test('guest sees every elite, locked approach, pack and noninfectious down',async()=>{
 const {host,guest,step}=await pair()
 const g=host.game
 Object.assign(g.p,{x:0,z:6})
 Object.assign(g.squad[1],{x:4,z:6})
 step(10)
 combat(g)
 for(const kind of ['charger','spitter','guard','hound']){
  g.enemies.length=0
  const boss=g.spawn(kind,0,11)
  if(kind==='hound')for(let i=1;i<4;i++)g.spawn(kind,3*i,11)
  step(12)
  const remote=guest.game.enemies[0]
  assert.equal(remote.elite,kind)
  assert.equal(remote.max,boss.max)
  if(kind==='charger'||kind==='spitter'){
   assert.ok(Math.abs(boss.cast-remote.cast)<.06)
   assert.equal(remote.aimX,0);assert.equal(remote.aimZ,kind==='charger'?3:6)
   if(kind==='charger'){step(98);assert.ok(guest.game.enemies[0].dash>0)}
  }else if(kind==='guard'){
   assert.deepEqual(guest.game.squad.map(m=>m.flashbang).join(), '1,1')
  }else{
   assert.equal(guest.game.enemies.filter(e=>e.elite==='hound').length,4)
   g.enemies.length=1;g.p.hp=10;boss.x=0;boss.z=7
   step(50)
   for(const peer of [host,guest]){
    const m=peer.game.squad[0]
    assert.ok(m.down&&!m.turn&&!m.feral)
   }
  }
 }
})

test('guest death keeps the attacker and personal identity separate from the spectated survivor',async()=>{
 const {host,guest,step}=await pair()
 const g=host.game
 step(15);combat(g)
 Object.assign(g.squad[0],{x:-6,z:6,inv:30})
 Object.assign(g.squad[1],{x:0,z:6,a:0,inv:0,vaccine:0})
 const e=g.spawn('walker',0,6.95)
 Object.assign(e,{windup:.04,victim:1,a:Math.PI})
 step(9)
 assert.equal(guest.engine.localPlayer(),guest.game.squad[1])
 assert.equal(host.engine.localPlayer(),g.squad[0])
 for(const world of [g,guest.game]){
  assert.equal(world.p.slot,0)
  assert.equal(world.squad[1].biterId,e.id)
  assert.ok(world.squad[1].down&&world.squad[1].turn>11)
 }
 g.squad[1].turn=.02
 step(6)
 for(const world of [g,guest.game]){
  assert.ok(world.squad[1].eliminated&&world.squad[1].feral)
  assert.equal(world.enemies.filter(e=>e.feralSlot===1).length,1)
 }
 const feral=g.enemies.find(e=>e.feralSlot===1)
 feral.feralLeft=.05
 const prev=g.t
 step(12,{x:1})
 for(const world of [g,guest.game]){
  assert.ok(world.squad[1].eliminated&&!world.squad[1].feral)
  assert.equal(world.enemies.some(e=>e.feralSlot===1),false)
  assert.equal(world.result,'')
  assert.ok(world.t>prev)
  assert.equal(world.p.x,-6)
 }
})

test('guest departure leaves the active infected in the host world until expiry',async()=>{
 const {host,step}=await pair()
 const g=host.game
 step(15);combat(g)
 Object.assign(g.squad[1],{hp:0,down:1,turn:.02})
 step(6)
 const feral=g.enemies.find(e=>e.feralSlot===1)
 assert.ok(feral)
 host.dropGuest()
 assert.equal(g.squad.length,1)
 assert.equal(feral.feralSlot,null)
 assert.ok(g.enemies.includes(feral))
 feral.feralLeft=.05
 step(8,null)
 assert.ok(!g.enemies.includes(feral))
 assert.equal(g.result,'')
})

test('a disconnect after the final snapshot cannot interrupt the local death shot or erase the result',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 for(const m of host.game.squad)Object.assign(m,{hp:0,down:1})
 step(2)
 assert.equal(guest.game.result,'lose')
 guest.disconnect()
 host.dropGuest()
 for(const peer of [host,guest]){
  assert.equal(peer.game.squad.length,2)
  peer.engine.finish()
  assert.equal(peer.record.size,2)
 }
 assert.deepEqual({...host.record},{...guest.record})
})

test('the late pack and its sound cue cross the network once per wave, from the host',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game
 for(const m of g.squad)m.inv=300
 for(const n of [0,1]){
  g.enemies.length=0
  const at=n*ZGame.WAVE_CYCLE+ZGame.SURGE_AT
  g.t=at-.22
  step(6)
  const count=g.enemies.length
  for(const peer of [host,guest])assert.equal(peer.surges,n)
  step(12)
  for(const peer of [host,guest]){
   assert.equal(peer.game.waves.remaining,10)
   assert.equal(peer.surges,n+1)
   assert.ok(peer.game.enemies.length>=count+4)
   assert.equal(peer.game.enemies.length,g.enemies.length)
  }
  step(10)
  assert.equal(host.surges,n+1)
  assert.equal(guest.surges,n+1)
 }
})

test('item deltas mark dropped guns at pickup range without marking regular supplies',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game,m=g.squad[1],box=g.items.find(i=>i.weapon)
 const rifle={id:9001,kind:'cache',x:m.x-.3,y:m.y,z:m.z,weapon:'rifle',dropped:true}
 const shotgun={...rifle,id:9002,x:m.x-1,weapon:'shotgun'}
 g.items.push(rifle,shotgun)
 step(3,{},false,true)
 const state=host.out.shift()
 assert.equal(state.items.find(row=>row[0]===box.id).length,5)
 guest.receive(state)
 assert.ok(!guest.game.items.find(i=>i.id===box.id).dropped)
 assert.equal(guest.game.near.id,rifle.id)
 assert.equal(guest.game.near.weapon,'rifle')
 assert.equal(guest.game.near.dropped,true)
 step(3,{},false,true)
 const delta=host.out.shift()
 assert.equal(delta.items,undefined)
 guest.receive(delta)
 assert.equal(guest.game.near.weapon,'rifle')
 const supplies=m=>[m.ammo,m.meal,m.wood,m.kit,m.vaccine],before=supplies(m)
 guest.game.action('use')
 step(6)
 for(const world of [g,guest.game]){
  assert.ok(!world.items.some(i=>i.id===rifle.id))
  assert.ok(world.squad[1].arsenal.includes('rifle'))
  assert.deepEqual(supplies(world.squad[1]),before)
  const remaining=world.items.find(i=>i.id===shotgun.id)
  assert.equal(remaining.weapon,'shotgun')
  assert.ok(remaining.dropped)
 }
})

test('each new wave refills only picked sites on both screens',async()=>{
 const {host,guest,step}=await pair()
 step(10)
 const g=host.game,initial=g.items.length
 const fixed=g.items.find(i=>i.kind==='food')
 const box=g.items.find(i=>i.weapon==='rifle')
 let prev=box
 for(let wave=1;wave<=21;wave++){
  g.enemies.length=0;g.fire=40
  g.items.splice(g.items.indexOf(prev),1)
  g.t=ZGame.WAVE_CYCLE*(wave-1)+ZGame.WAVE_SECONDS-.15
  step(6)
  assert.equal(guest.game.items.length,initial-1)
  // Discard the attack generated by the time jump before testing the refill.
  g.enemies.length=0
  g.t=ZGame.WAVE_CYCLE*(wave-1)+ZGame.WAVE_SECONDS-1/60
  step(9)
  assert.equal(g.items.length,initial)
  const current=g.items.find(i=>i.x===box.x&&i.z===box.z)
  assert.equal(current.weapon,box.weapon)
  assert.notEqual(current.id,prev.id)
  for(const peer of [host,guest]){
   assert.equal(peer.game.waves.cleared,wave)
   assert.equal(peer.game.items.length,initial)
   assert.ok(peer.game.items.some(i=>i.id===fixed.id))
   assert.ok(peer.game.items.some(i=>i.id===current.id))
   assert.ok(!peer.game.items.some(i=>i.id===prev.id))
  }
  prev=current
 }
})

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

test('guest ammo gifts update both inventories on both peers exactly once',async()=>{
 const {host,guest,step}=await pair()
 const keys=['ammo','shells','rounds']
 for(const key of keys){
  host.game.squad[0][key]=0
  host.game.squad[1][key]=2
 }
 step(30)
 for(const key of keys){
  guest.api.give(0,key)
  step(18)
  for(const {game} of [host,guest]){
   const [recipient,donor]=game.squad
   assert.deepEqual([recipient[key],donor[key]],[1,1])
   assert.deepEqual([...recipient.arsenal],['axe','pistol'])
  }
 }
})

test('friendly fire reports actual pistol damage and only flags a down at zero HP on both peers',async()=>{
 for(const hp of [100,22]){
  const {host,guest,step}=await pair()
  step(12)
  const g=host.game
  Object.assign(g.squad[0],{x:0,z:6})
  Object.assign(g.squad[1],{x:0,z:7.5,hp})
  g.action('swap','pistol')
  g.action('attack',0)
  step(12)
  for(const side of [host,guest]){
   const victim=side.game.squad[1]
   assert.deepEqual(side.friendly,[[0,1,Math.min(hp,26),hp<=26]])
   assert.equal(victim.hp,Math.max(0,hp-26))
   assert.equal(!!victim.down,hp<=26)
   assert.equal(victim.vaccine,1)
   assert.notEqual(side.notice,'squadDown')
  }
 }
})

test('two teammates can split the axe hits and only the finishing guest earns the kill',async()=>{
 const {host,guest,step}=await pair()
 step(12)
 const g=host.game
 Object.assign(g.squad[0],{x:0,z:6})
 Object.assign(g.squad[1],{x:1.6,z:8})
 const target=g.spawn('walker',0,7.5)
 g.action('attack',0)
 step(6)
 for(const {game} of [host,guest]){
  const e=game.enemies.find(m=>m.id===target.id)
  assert.ok(e.hp>0&&e.hp<e.max&&!e.dead)
  assert.deepEqual([game.kills,...game.squad.map(m=>m.kills)],[0,0,0])
 }
 guest.game.action('attack',-Math.PI/2)
 step(6)
 for(const {game} of [host,guest]){
  assert.ok(game.enemies.find(m=>m.id===target.id).dead)
  assert.deepEqual([game.kills,...game.squad.map(m=>m.kills)],[1,0,1])
 }
})

test('individual and team kill counts agree across both peers after a guest attack',async()=>{
 const {host,guest,step}=await pair()
 step(30)
 host.game.spawn('walker',1,4)
 host.game.action('grenade')
 host.game.spawn('runner',-1,5)
 host.game.spawn('walker',1,6)
 guest.game.action('grenade')
 step(30)
 for(const {game} of [host,guest]){
  const [a,b]=game.squad
  assert.deepEqual([a.kills,b.kills,game.kills],[1,2,3])
 }
 assert.equal(host.self.kills,1)
 assert.equal(guest.self.kills,2)
})

test('a fire strike and its cleared windup reach both peers once after a congested snapshot',async()=>{
 for(const closest of [0,1]){
  const {host,guest,step}=await pair()
  step(12)
  const g=host.game,fire=g.fireplace
  combat(g)
  Object.assign(g.squad[closest],{x:-13,z:8})
  Object.assign(g.squad[1-closest],{x:15,z:13})
  g.fire=70
  const enemy=g.spawn('walker',fire.x-1.1,fire.z)
  step(6)
  for(const world of [g,guest.game]){
   const attacker=world.enemies.find(e=>e.id===enemy.id)
   assert.ok(attacker.fireTarget&&attacker.windup>0&&!attacker.wallTarget)
  }
  host.blockStates=true
  for(let frame=0;frame<120&&!host.fireHits.length;frame+=3)step(3)
  assert.equal(host.fireHits.length,1)
  assert.equal(host.fireHits[0][3],20)
  assert.equal(guest.fireHits.length,0)
  host.blockStates=false
  step(12)
  assert.deepEqual(guest.fireHits,host.fireHits)
  assert.equal(guest.game.fire,g.fire)
  assert.ok(g.fire>47&&g.fire<50)
  assert.ok(!guest.game.enemies.find(e=>e.id===enemy.id).fireTarget)
 }
})

test('fire goes out and can be relit for all peers even with team lanterns on',async()=>{
 const {host,guest,step}=await pair()
 step(30)
 const g=host.game
 for(const p of g.squad)p.lantern=true
 g.p.wood=1
 g.fire=.01
 step(12)
 for(const {game} of [host,guest]){
  assert.equal(game.blackout,true)
  assert.equal(game.sight(game.p),1)
  assert.equal(game.sight({x:game.p.x+2,z:game.p.z}),0)
  assert.equal(game.result,'')
 }
 g.action('use')
 step(12)
 for(const {game} of [host,guest]){
  assert.equal(game.blackout,false)
  assert.ok(game.fire>47&&game.fire<48)
  assert.equal(game.sight({x:game.p.x+2,z:game.p.z}),1)
 }
})

test('both peers see the quiet opening, rush, supplies and score past ten minutes until a team wipe',async()=>{
 const {host,guest,step}=await pair()
 const g=host.game
 step(180)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.number,1)
  assert.ok(game.waves.calm>0)
  assert.equal(game.enemies.length,0)
 }
 step(45)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.calm,0)
  assert.ok(game.enemies.length>0)
 }
 g.items.length=0
 g.t=29.8
 step(6)
 assert.equal(guest.game.items.length,0)
 g.enemies.length=0
 g.t=ZGame.WAVE_SECONDS-1/60
 step(24)
 const items=game=>Array.from(game.items,i=>[i.id,i.kind])
 assert.ok(g.items.length>0)
 assert.deepEqual(items(guest.game),items(g))
 for(const {game} of [host,guest]){
  assert.equal(game.waves.number,1)
  assert.equal(game.waves.breakLeft,10)
  assert.equal(game.waves.cleared,1)
  assert.equal(game.waves.remaining,0)
  assert.equal(game.waves.score,500)
  assert.ok(game.waves.quiet)
 }
 step(300)
 for(const {game} of [host,guest])assert.equal(game.waves.breakLeft,5)
 step(300)
 for(const {game} of [host,guest]){
  assert.equal(game.waves.breakLeft,0)
  assert.equal(game.waves.number,2)
  assert.equal(game.waves.score,500)
  assert.ok(game.waves.calm>3)
 }
 g.kills=4
 g.t=20*ZGame.WAVE_CYCLE-.2
 step(24)
 for(const {game} of [host,guest]){
  assert.ok(game.t>600)
  assert.equal(game.result,'')
  assert.equal(game.waves.number,21)
  assert.equal(game.waves.cleared,20)
  assert.equal(game.waves.score,10400)
  assert.equal(game.waves.remaining,30)
  assert.ok(game.waves.calm>3)
 }
 assert.ok(Math.abs(g.t-guest.game.t)<.06)
 for(const m of g.squad)Object.assign(m,{hp:0,down:1})
 step(2)
 for(const peer of [host,guest]){
  assert.equal(peer.game.result,'lose')
  peer.engine.finish()
  assert.deepEqual(peer.result,{win:false,kills:4,waves:20})
  assert.equal(peer.record.waves,20)
  assert.equal(peer.record.score,10400)
  assert.equal(peer.submit,peer===host)
 }
})

test('guest keeps a full four-person crowd plus turned survivors in sync',async()=>{
 const {host,guest,step}=await pair()
 step(30)
 combat(host.game)
 for(let i=0;i<60;i++)host.game.spawn('walker',i%10*3-14,Math.floor(i/10)*3-18).stun=20
 Object.assign(host.game.squad[1],{hp:0,down:1,turn:.02})
 step(18)
 assert.equal(guest.game.enemies.length,61)
 assert.equal(guest.game.enemies.filter(e=>e.feralSlot===1).length,1)
 assert.ok(!guest.sync)
})

test('first wave has finite warning and hit radii on the guest, and enemies advance',async()=>{
 const {host,guest,step}=await pair()
 // Measure on the approach. Later in the wave a walker can be stationary
 // for an entire hit-and-recovery cycle while attacking cover.
 step(ZGame.WAVE_CALM*60+15)
 assert.ok(guest.game.enemies.length)
 const enemy=guest.game.enemies[0],other=host.game.enemies.find(m=>m.id===enemy.id)
 const {x,z}=enemy
 const gate=guest.game.gates.find(o=>ZGame.dist(o,enemy)<3)
 assert.ok(gate)
 for(const key of ['r','reach','wind']){
  assert.ok(Number.isFinite(enemy[key])&&enemy[key]>0)
  assert.ok(Math.abs(enemy[key]-other[key])<.001)
 }
 step(45)
 assert.ok(Math.hypot(enemy.x-x,enemy.z-z)>.1)
 assert.ok(ZGame.dist(gate,enemy)<ZGame.dist(gate,{x,z}))
})

test('an invitation survives 20 seconds in the background during the start handshake',async()=>{
 const {host,guest,step}=await pair()
 guest.hide(true)
 step(1200,null,false,true)
 assert.ok(host.sync&&host.seconds>=24&&host.seconds<=26)
 assert.equal(host.game.t,0)
 guest.hide(false)
 step(40)
 assert.ok(host.game.t>0&&guest.game.t>0&&!host.sync&&!guest.sync)
})

test('alternating phone apps keeps the invite paused until both return',async()=>{
 const {host,guest,step}=await pair()
 step(60)
 const t=host.game.t,fire=host.game.fire
 guest.hide(true)
 step(900,null,false,true)
 assert.equal(host.game.t,t)
 assert.equal(host.game.fire,fire)
 assert.ok(host.seconds>=29&&host.seconds<=31)
 host.hide(true)
 guest.hide(false)
 step(900,{},true)
 assert.equal(host.game.t,t)
 assert.ok(guest.sync&&guest.seconds>0)
 host.hide(false)
 step(45)
 assert.ok(host.game.t>t&&!host.sync&&!guest.sync)
 const z=host.game.squad[1].z
 step(18,{z:1})
 assert.ok(host.game.squad[1].z>z&&guest.game.p.z>z)
})

test('a backgrounded host can resume without a stale movement burst',async()=>{
 const {host,guest,step}=await pair()
 step(45)
 const z=host.game.squad[1].z,t=host.game.t
 host.hide(true)
 step(1200,{z:1},true)
 assert.equal(host.game.t,t)
 assert.ok(guest.sync&&guest.seconds>=24&&guest.seconds<=26)
 host.hide(false)
 step(30)
 assert.equal(host.game.squad[1].z,z)
 assert.ok(!guest.sync&&!host.sync)
})

test('a guest switching apps cannot pause a public team',async()=>{
 const {host,guest,step}=await pair({publicMatch:true})
 step(30)
 guest.hide(true)
 step(240,null)
 assert.ok(host.game.t>4)
 assert.equal(host.seconds,0)
})

test('the host credits consenting human participants only, including on mixed teams',async()=>{
 for(const cpu of [false,true])for(const [ranked,expected] of [
  [undefined,[]],[[true,false],['北']],[[false,true],['Café']],[[true,true],['北','Café']]
 ]){
  const {host,guest,step}=await pair({cpu,ranked,names:['北','Cafe\u0301']})
  step(5)
  for(const peer of [host,guest])peer.engine.finish()
  assert.deepEqual(Array.from(host.record.players||[]),expected)
  assert.equal('players' in host.record,expected.length>0)
  assert.equal('players' in guest.record,false)
  assert.equal(guest.submit,false)
 }
})
test('departures retain credit but do not grant consent to reuse the seat',async()=>{
 for(const replaced of [true,false]){
  const drop=ZGame.start()
  drop.tick(1/60)
  const {host,step}=await pair({drop,names:['North','East'],ranked:[true,true]})
  step(5);host.dropGuest()
  if(replaced){
   host.join()
   host.receive({type:'nickname',name:'West',ranked:'true'})
  }
  host.engine.finish()
  assert.deepEqual(Array.from(host.record.players),replaced?['North']:['North','East'])
 }
})
test('a CPU game played while waiting credits its local player only',async()=>{
 const {host,guest,step}=await pair({train:true,names:['One','Two'],ranked:[false,true]})
 for(const p of [host,guest]){p.api.train();p.game.kills=1}
 step(3)
 for(const p of [host,guest])p.api.stopTraining()
 assert.equal(host.practice[0].players,undefined)
 assert.deepEqual(Array.from(guest.practice[0].players),['Two'])
})

test('a new drop-in on a different seat takes precedence within the peak team size',async()=>{
 const drop=ZGame.start()
 drop.tick(1/60)
 const {host,step}=await pair({drop,names:['North','East'],ranked:[true,true]})
 step(5)
 host.dropGuest()
 host.otherSeats=[]
 host.join([0,3])
 host.receive({type:'nickname',name:'South',ranked:true},3)
 host.engine.finish()
 assert.equal(host.record.size,2)
 assert.deepEqual(Array.from(host.record.players),['North','South'])
})
