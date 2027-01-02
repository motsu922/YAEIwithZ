// node --test dev/wave-supply.cjs
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {start,supplyWave,supplyPacks,supplyAmmo,WAVE_CALM,WAVE_SECONDS,WAVE_CYCLE,PREP_SECONDS}=require('../simulation.js')
const dt=1/60
function team(){
 const g=start()
 g.joinSquad([0,1,2,3])
 return g
}
function at(g,seconds){
 g.t=g.waves.origin+seconds-dt
 g.tick(dt)
}
const pick=(g,kind,wave=supplyWave(g))=>g.action('supply',{wave,kind})
const stock=p=>[p.wood,p.ammo,p.shells,p.rounds,p.grenade,p.flashbang,[...p.arsenal]]

test('each human gets one pack across preparation and the first calm',()=>{
 const g=team(),[host,guest,third,other]=g.squad
 g.prepare()
 assert.equal(supplyWave(g),1)
 assert.deepEqual(supplyPacks,{shotgun:6,rifle:4,grenade:1,flashbang:2,wood:3,ammo:12})
 assert.deepEqual(supplyAmmo,{ammo:12,shells:3,rounds:2})
 assert.ok(pick(g,'grenade'))
 assert.equal(host.grenade,2)
 assert.equal(pick(g,'grenade'),false)
 assert.deepEqual(host.supplyPicks,['grenade'])
 g.select(guest)
 assert.ok(pick(g,'grenade'))
 assert.equal(pick(g,'flashbang'),false)
 assert.deepEqual([guest.grenade,guest.flashbang],[2,0])
 assert.deepEqual(guest.supplyPicks,['grenade'])
 assert.deepEqual(host.supplyPicks,['grenade'])
 g.select(host)
 for(let i=0;i<60*PREP_SECONDS;i++)g.tick(dt)
 assert.equal(g.prepLeft,0)
 assert.equal(supplyWave(g),1)
 assert.equal(pick(g,'grenade'),false)
 assert.equal(pick(g,'wood'),false)
 assert.equal(pick(g,'rifle'),false)
 assert.deepEqual([host.wood,host.grenade,host.rounds],[1,2,0])
 assert.deepEqual(host.supplyPicks,['grenade'])
 g.select(third)
 assert.ok(pick(g,'flashbang'))
 assert.deepEqual([third.flashbang,third.supplyPicks],[2,['flashbang']])
 assert.deepEqual([other.supplyWave,other.supplyPicks],[0,[]])
})

test('ammo covers all three guns even when unowned and never grants or equips one',()=>{
 const g=team(),p=g.p
 assert.ok(pick(g,'ammo'))
 assert.deepEqual(stock(p),[1,19,3,2,1,0,['axe','pistol']])
 assert.equal(pick(g,'ammo'),false)
 assert.equal(pick(g,'rifle'),false)
 at(g,WAVE_SECONDS)
 assert.ok(pick(g,'rifle'))
 assert.deepEqual(stock(p),[1,19,3,6,1,0,['axe','pistol','rifle']])
 assert.equal(p.weapon,'axe')
 g.action('swap','rifle')
 g.action('attack',0)
 assert.equal(p.rounds,5)
 assert.equal(p.burst.remaining,2)
})

test('supplies do not switch weapons, interrupt a held build or duplicate a gun on reissue',()=>{
 const g=team(),p=g.p
 g.prepare()
 g.action('swap','pistol')
 g.action('trap')
 const job=g.holding
 assert.ok(job)
 assert.ok(pick(g,'shotgun'))
 assert.equal(pick(g,'rifle'),false)
 assert.equal(g.holding,job)
 assert.equal(p.weapon,'pistol')
 assert.deepEqual([p.shells,p.rounds],[6,0])
 g.cancelHold()
 g.prepLeft=0
 at(g,WAVE_SECONDS)
 assert.ok(pick(g,'rifle'))
 at(g,WAVE_CYCLE+WAVE_SECONDS)
 assert.ok(pick(g,'shotgun'))
 at(g,2*WAVE_CYCLE+WAVE_SECONDS)
 assert.ok(pick(g,'rifle'))
 assert.deepEqual([p.shells,p.rounds],[12,8])
 assert.deepEqual(p.arsenal,['axe','pistol','shotgun','rifle'])
 assert.equal(p.weapon,'pistol')
})

test('break and next calm share a budget and delayed requests cannot consume new picks',()=>{
 const g=team(),p=g.p
 assert.ok(pick(g,'wood',1))
 at(g,WAVE_CALM)
 assert.equal(supplyWave(g),0)
 assert.equal(pick(g,'grenade',1),false)
 at(g,WAVE_SECONDS)
 assert.equal(supplyWave(g),0)
 assert.equal(pick(g,'wood',2),false)
 g.enemies.length=0;g.tick(dt)
 assert.equal(supplyWave(g),2)
 assert.equal(pick(g,'flashbang',1),false)
 assert.equal(pick(g,'ammo',3),false)
 assert.equal(pick(g,'invalid',2),false)
 assert.deepEqual([p.supplyWave,p.supplyPicks],[1,['wood']])
 assert.ok(pick(g,'wood',2))
 assert.deepEqual([p.supplyWave,p.supplyPicks],[2,['wood']])
 at(g,WAVE_CYCLE)
 assert.equal(supplyWave(g),2)
 assert.equal(pick(g,'wood',2),false)
 assert.equal(pick(g,'ammo',2),false)
 assert.equal(pick(g,'shotgun',2),false)
 at(g,WAVE_CYCLE+WAVE_CALM)
 assert.equal(supplyWave(g),0)
 g.enemies.length=0
 at(g,WAVE_CYCLE+WAVE_SECONDS)
 assert.ok(pick(g,'wood',3))
 assert.deepEqual([p.supplyWave,p.supplyPicks],[3,['wood']])
 assert.equal(p.wood,10)
})

test('malformed claims never grant a pack and letting a window expire grants nothing',()=>{
 const g=team(),p=g.p,before=stock(p)
 for(const arg of [null,{},'wood',{wave:1},...['__proto__','constructor','pistol','rounds',null,['wood'],{}].map(kind=>({wave:1,kind})),
  ...[undefined,'1',0,2,-1,1.1,NaN,Infinity].map(wave=>({wave,kind:'wood'}))]){
  assert.equal(g.action('supply',arg),false)
 }
 at(g,WAVE_CALM)
 assert.equal(pick(g,'wood',0),false)
 assert.deepEqual(stock(p),before)
 assert.deepEqual(p.supplyPicks,[])
})

test('CPU picks use a separate one-pack budget with the same deadlines and inventory',()=>{
 const g=team(),[host,bot]=g.squad
 bot.cpu=true
 const before=stock(host)
 g.select(bot)
 assert.ok(pick(g,'rifle'))
 assert.equal(pick(g,'rifle'),false)
 assert.equal(pick(g,'ammo'),false)
 assert.equal(pick(g,'wood'),false)
 assert.deepEqual([bot.supplyPicks,bot.rounds,bot.ammo],[['rifle'],4,7])
 assert.deepEqual(stock(host),before)
 g.select(host)
 at(g,WAVE_SECONDS)
 g.select(bot)
 assert.equal(pick(g,'ammo',1),false)
 bot.down=1
 assert.equal(pick(g,'ammo'),false)
 bot.down=0
 assert.ok(pick(g,'wood'))
 assert.deepEqual(bot.supplyPicks,['wood'])
})

test('closed games, downed survivors and former occupants cannot claim',()=>{
 for(const state of [{hp:0},{down:1},{feral:1},{eliminated:1}]){
  const g=team(),p=g.p
  Object.assign(p,state)
  assert.equal(pick(g,'ammo',1),false)
  assert.deepEqual(p.supplyPicks,[])
 }
 const g=team(),old=g.squad.pop()
 g.select(old)
 assert.equal(pick(g,'wood'),false)
 const replacement=g.addMember(old.slot)
 g.select(replacement)
 assert.ok(pick(g,'ammo'))
 g.result='lose'
 assert.equal(supplyWave(g),0)
 assert.equal(pick(g,'wood',1),false)
})

test('solo preparation has no packs, conversion to co-op starts a fresh window for each survivor',()=>{
 const g=start()
 g.prepare()
 assert.equal(supplyWave(g),0)
 assert.equal(pick(g,'grenade',1),false)
 g.prepLeft=0;g.tick(dt)
 g.joinSquad([0,1],true)
 assert.equal(supplyWave(g),1)
 assert.ok(pick(g,'grenade'))
 const late=g.addMember(2)
 g.select(late)
 assert.deepEqual(late.supplyPicks,[])
 assert.ok(pick(g,'wood'))
 at(g,WAVE_CALM)
 g.select(g.addMember(3))
 assert.equal(pick(g,'rifle',1),false)
})
