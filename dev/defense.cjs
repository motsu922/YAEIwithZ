// node dev/defense.cjs
'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { start, DAY, score, dist } = require('../simulation.js')
const dt = 1 / 60

test('the last shot follows exactly the lethal bite, including a simultaneous swarm',()=>{
  for(const vaccine of [0,1]){
    const g=start([],502),p=g.p
    Object.assign(p,{x:-10,z:-10,vaccine,inv:0})
    const pack=[g.spawn('runner',-10,-9),g.spawn('walker',-9,-10),g.spawn('brute',-11,-10)]
    for(const e of pack)e.windup=.001
    g.tick(dt)
    assert.equal(g.result,'lose')
    assert.equal(g.reason,'bite')
    assert.equal(g.biter,pack[vaccine])
    const time=g.t
    g.tick(dt,{attack:true})
    assert.equal(g.t,time)
    assert.equal(g.biter,pack[vaccine])
  }
})
test('a vaccine saves the player without triggering the final shot',()=>{
  const g=start([],502),p=g.p
  Object.assign(p,{x:-10,z:-10,vaccine:1,inv:0})
  g.spawn('runner',-10,-9).windup=.001
  g.tick(dt)
  assert.ok(p.hp>0&&p.hp<100)
  assert.equal(g.biter,undefined)
  assert.equal(g.result,'')
})

// Synthetic YAEI layout. Keep the fire, tent and player away from random drops.
function camp({ sections = [], obstacles = [], fire, prior } = {}) {
  const barriers = sections.map((s, i) => ({
    barrierId: i + 1, x: 0, z: 0, a: 0, w: 6, d: .28, height: 1.7, kind: 'wall', ...s
  }))
  const plan = {
    barriers, spawn: {x: 0, z: -.72}, fire: fire || {x: 10, z: 6, r: .56},
    tent: {x: 14, z: 6, r: 1.57},
    obstacles: [...obstacles, ...barriers.map(({x,z,barrierId}) => ({x,z,barrierId,r:.18}))]
  }
  const events = []
  const g = start([], 502, e => events.push(e), plan, undefined, prior)
  return {g, p: g.p, events, plan}
}
function frames(g, n, input) {
  for (let i = 0; i < n; i++) g.tick(dt, input)
}
test('campfire doubles normal and hungry recovery only inside the lit, unblocked ring',()=>{
  for(const food of [100,50,0]){
    const base=18*(.5+food/100)
    const {g,p}=camp({fire:{x:0,z:1,r:.56},sections:[{}]})
    const recover=(distance,lit=true)=>{
      Object.assign(p,{x:0,z:g.fireplace.z-distance,stamina:10,food})
      g.fire=lit?30:0
      frames(g,60)
      return p.stamina-10
    }
    const normal=recover(2)
    // Satiety falls by at most 0.58 during this second.
    assert.ok(Math.abs(normal-base)<.1,'the wall blocks warmth')
    g.barriers[0].hp=0
    assert.ok(Math.abs(recover(2)-normal*2)<1e-7)
    assert.ok(Math.abs(recover(3.89)-normal*2)<1e-7)
    assert.equal(recover(3.91),normal)
    assert.equal(recover(2,false),normal)
    g.fire=30
    Object.assign(p,{stamina:90,rest:.55})
    frames(g,30)
    assert.equal(p.stamina,90,'no recovery during the cooldown')
    frames(g,42)
    assert.equal(p.stamina,100)
  }
})
function until(g, condition, n = 900) {
  for (let i = 0; i < n && !condition() && !g.result; i++) g.tick(dt)
  assert.ok(condition(), 'Expected transition after ' + g.t + ' seconds, result=' + g.result)
}
function pickup(g, item) {
  assert.ok(item, 'Expected a generated item')
  Object.assign(g.p, {x: item.x, z: item.z, y: item.y})
  g.action('use')
  assert.ok(!g.items.includes(item))
  frames(g, 16)
}
function arm(g, name) {
  if (!g.p.arsenal.includes(name)) pickup(g, g.items.find(i => i.weapon === name))
  g.action('swap', name)
  assert.equal(g.p.weapon, name)
}
// Jump to the last simulation frame, then let the real victory code decide.
function dawn(g) {
  Object.assign(g.p, {x: g.fireplace.x, z: g.fireplace.z + 1.5})
  g.t = DAY - dt / 2
  g.tick(dt)
  assert.equal(g.result, 'win')
}

for (const [kind, cap, hits] of [['wall',120,6], ['fence',60,3]]) {
  test(kind + ' stops movement, absorbs hits, breaks once and admits the attacker', () => {
    const {g, p, events, plan} = camp({sections: [{kind}]})
    const b = g.barriers[0]
    assert.deepEqual([b.hp, b.max], [cap, cap])
    frames(g, 10, {z: 1, sprint: true})
    assert.ok(p.z <= -(p.r + b.hz))
    const e = g.spawn('walker', 0, .6)
    for (let i = 1; i <= hits; i++) {
      until(g, () => b.hp < cap - 20 * (i - 1))
      assert.equal(b.hp, cap - 20 * i)
      assert.ok(b.flash > 0 && e.z >= e.r + b.hz)
      assert.equal(p.hp, 100)
    }
    assert.ok(b.broken > 0)
    assert.equal(g.solids.some(o => o.barrierId === 1), false)
    assert.equal(events.filter(e => e.type === 'wallHit').length, hits - 1)
    assert.equal(events.filter(e => e.type === 'breach' && e.barrierId === 1).length, 1)
    assert.equal(plan.barriers[0].hp, undefined, 'The source camp stays intact')
    frames(g, 40, {z: -1})
    until(g, () => e.z < -.5)
    assert.equal(camp({sections:[{kind}]}).g.barriers[0].hp, cap)
  })
}

test('A wall blocks melee, bullets, trap damage and interaction from either side', () => {
  for (const weapon of ['axe', 'pistol', 'shotgun', 'rifle']) {
    const {g,p} = camp({sections:[{}]})
    arm(g, weapon)
    Object.assign(p, {x:0, z:-.72})
    const target = g.spawn('walker',0,.72)
    g.action('attack', 0)
    assert.equal(target.hp, target.max, weapon)
    assert.ok(p.swing > 0)
  }
  const {g,p} = camp({sections:[{}], fire:{x:1, z:.72, r:.56}})
  const kit = g.items.find(i => i.kind === 'kit') || g.items[0]
  Object.assign(kit, {x:0, z:.72})
  g.action('use')
  assert.ok(g.items.includes(kit))
  p.meal = 1
  g.action('cook')
  assert.equal(g.holding, null, 'A fire across the wall cannot start cooking')
  assert.equal(g.meals, 0)
  const stake = {kind:'stake', x:0, z:-.54, hp:3, cd:0}
  g.traps.push(stake)
  const behind = g.spawn('runner',0,.53)
  assert.ok(dist(stake,behind)<1.12)
  g.tick(dt)
  assert.equal(behind.hp, behind.max)
  assert.equal(stake.hp,3,'A blocked target consumes no trap charge')
  const exposed = g.spawn('walker',.9,-.54)
  g.tick(dt)
  assert.ok(exposed.dead)
  assert.equal(stake.hp,2)
  assert.equal(behind.hp, behind.max)
  g.t = DAY
  g.tick(dt)
  assert.equal(g.result, '', 'A fire behind a wall cannot end the night')
})

test('Dodge vaults nearby walls and rotated fences only with a clear approach and landing', () => {
  for (const side of [false, true]) {
    const {g,p} = camp({sections: [side ? {kind:'fence', a:Math.PI/2} : {}]})
    if (side) Object.assign(p,{x:-.72, z:0})
    p.food=50
    g.action('dodge', side ? Math.PI/2 : 0)
    assert.ok(p.vault && p.vault.lift > 0)
    assert.equal(p.stamina, 79)
    const axis = side ? 'x' : 'z'
    frames(g,11)
    assert.ok(Math.abs(p[axis]) < .15)
    frames(g,14)
    assert.ok(!p.vault && p[axis] > .5)
  }
  for (const fixture of [
    {sections:[{}], obstacles:[{x:0,z:.78,r:.3}]},
    {sections:[{}, {z:.83}]},
    {sections:[{}, {z:.28,d:.07}]},
    {sections:[{}], spawnZ:-1.6}
  ]) {
    const {g,p} = camp(fixture)
    if (fixture.spawnZ) p.z = fixture.spawnZ
    g.action('dodge',0)
    assert.ok(!p.vault)
    frames(g,24)
    assert.ok(p.z <= -.5, 'A rejected vault cannot turn into a roll through the wall')
  }
})

test('Next day keeps breaches, damaged sections, completed traps, weapons and remaining supplies', () => {
  const sections = [{kind:'fence'}, {x:9}]
  const {g,p} = camp({sections})
  arm(g, 'rifle')
  Object.assign(p, {x:0, z:-.72})
  const brute = g.spawn('brute',0,.72)
  until(g, () => !g.barriers[0].hp)
  assert.equal(brute.hp, brute.max)
  Object.assign(p, {x:9, z:-.72})
  g.spawn('walker',9,.72)
  until(g, () => g.barriers[1].hp < 120)
  assert.equal(g.barriers[1].hp,100)
  Object.assign(p,{x:-10,z:-8})
  const wood = p.wood
  g.action('trap')
  frames(g,192)
  assert.equal(g.traps.length,1)
  assert.equal(p.wood,wood-1)
  g.action('trap')
  assert.ok(g.crafting)
  frames(g,60)
  dawn(g)
  assert.equal(g.holding,null)
  const next = camp({sections, prior:g}).g
  assert.equal(next.day, 2)
  // The walker may have kept attacking the wall while traps were assembled.
  assert.ok(g.barriers[1].hp > 0 && g.barriers[1].hp < g.barriers[1].max)
  assert.deepEqual(next.barriers.map(b => b.hp),g.barriers.map(b => b.hp))
  assert.deepEqual(next.solids.filter(o => o.barrierId).map(o => o.barrierId), [2])
  assert.equal(next.traps.length,1)
  assert.notEqual(next.traps[0],g.traps[0])
  assert.equal(next.traps[0].kind,'stake')
  assert.equal(next.p.wood,wood-1,'Only the completed trap costs timber')
  for (const key of ['kit','meal','oil','vaccine','weapon','rounds','ammo','arsenal']) {
    assert.deepEqual(next.p[key],p[key],key)
  }
  assert.notEqual(next.p.arsenal, p.arsenal)
})

test('A quieter first night delays runners and phases out the extra preparation time by day 50', () => {
  function night(day) {
    const prior = day === 1 ? null : Object.assign(start(), {day:day-1, result:'win'})
    const {g} = camp({prior})
    let first, runner, count = 0
    for (let i = 0; i < DAY * 60; i++) {
      g.tick(dt)
      for (const e of g.enemies) {
        first ??= g.t
        if (e.kind === 'runner') runner ??= g.t
        count++
      }
      g.enemies.length = 0 // Count scripted and regular arrivals without the crowd cap.
    }
    return {first, runner, count}
  }
  const early = night(1), mid = night(25), last = night(50)
  assert.ok(Math.abs(early.first - 9) <= dt && Math.abs(last.first - 5) <= dt)
  assert.ok(early.runner >= 62 && early.runner <= 62 + dt)
  assert.equal(early.count, 42)
  assert.ok(early.first > mid.first && mid.first > last.first)
  assert.ok(early.count < mid.count && mid.count < last.count)
})

test('The first runner warns for 0.57 seconds and a late dodge still prevents a lethal bite', () => {
  for (const dodge of [false, true]) {
    const {g,p} = camp()
    const e = g.spawn('runner',p.x+1,p.z)
    g.tick(dt)
    assert.ok(Math.abs(e.windup - .57) < 1e-8)
    frames(g, 30)
    assert.ok(p.hp === 100 && e.windup > 0)
    if (dodge) g.action('dodge', -Math.PI/2)
    frames(g, 5)
    if (dodge) assert.ok(p.hp === 100 && p.counter > 0 && !g.result)
    else assert.ok(p.hp === 0 && g.reason === 'bite' && g.biter === e)
  }
})

test('Each dawn raises difficulty up to day 50. Loss and final rescue reset the run', () => {
  let prior, prev, total = 0
  for (let day = 1; day <= 50; day++) {
    const {g} = camp({prior})
    assert.equal(g.day, day)
    const e = g.spawn('brute', 3, 8)
    if (prev) {
      assert.ok(e.pace > prev.pace && e.wind < prev.wind && e.hp > prev.hp, 'Day ' + day)
    }
    g.kills = day % 3
    total += g.kills
    g.t = 15.9
    assert.deepEqual(score(g), {
      seconds:(day-1)*DAY + 15, kills:total, cleared:day-1,
      score:((day-1)*DAY + 15)*10 + total*100 + (day-1)*2500
    })
    dawn(g)
    assert.deepEqual(score(g), {
      seconds:day*DAY, kills:total, cleared:day, score:day*DAY*10 + total*100 + day*2500
    })
    prev = e
    prior = g
  }
  const reset = camp({prior}).g
  assert.equal(reset.day,1)
  assert.equal(score(reset).score,0)
  reset.p.hp=0
  reset.tick(dt)
  assert.equal(reset.result,'lose')
  assert.equal(camp({prior:reset}).g.day,1)
})

test('Crates unlock weapons, repeated finds add ammunition, and ammo follows the active gun', () => {
  const {g,p} = camp()
  g.action('swap','rifle')
  assert.equal(p.weapon,'axe')
  g.action('swap')
  assert.equal(p.weapon,'pistol')
  for (const weapon of ['shotgun','rifle']) {
    const crates = g.items.filter(i => i.weapon === weapon)
    assert.equal(crates.length,2)
    for (const crate of crates) pickup(g,crate)
  }
  assert.deepEqual(p.arsenal,['axe','pistol','shotgun','rifle'])
  assert.deepEqual([p.shells,p.rounds],[10,12])
  for (const name of ['shotgun','rifle','axe','pistol']) {
    g.action('swap')
    assert.equal(p.weapon,name)
  }
  arm(g,'rifle')
  pickup(g,g.items.find(i => i.kind === 'ammo'))
  assert.equal(p.rounds,15)
  p.rounds = 0
  g.action('attack',0)
  assert.equal(p.weapon,'axe')
  assert.equal(p.rounds,0)
})

test('Aiming respects facing, manual aim, cover, range, first target and shotgun spread', () => {
  for (const [weapon, distance, offset, hit] of [
    ['pistol', 10, 0, true], ['pistol', 15, 0, false],
    ['rifle', 18, 0, true], ['rifle', 24.9, 0, true], ['rifle', 25.1, 0, false], ['rifle', 18, 2, false],
    ['shotgun', 5, 1, true], ['shotgun', 9, 0, false]
  ]) {
    const {g,p,events} = camp()
    arm(g, weapon)
    Object.assign(p, {x:0,z:0,a:0})
    const front = g.spawn('walker',offset,distance)
    const back = g.spawn('walker',0,-2)
    const far = g.spawn('walker',offset,distance + 1)
    g.action('attack')
    assert.equal(front.hp<front.max,hit,weapon + ' at ' + distance)
    assert.equal(back.hp,back.max)
    assert.equal(far.hp,far.max)
    const shots = events.filter(e => e.type === 'shot')
    assert.equal(shots.length,weapon === 'shotgun' ? 7 : 1)
    assert.equal(shots.filter(e => !e.silent).length, 1)
  }
  const {g,p} = camp()
  arm(g,'pistol')
  p.a=0
  const target = g.spawn('walker',5,p.z)
  g.action('attack',Math.PI/2)
  assert.ok(target.dead)
})

test('An exhausted fire leaves only a glimmer until refuelled, including at dawn',()=>{
  const {g,p}=camp({fire:{x:0,z:1,r:.56}})
  Object.assign(p,{wood:1,lantern:true})
  g.t=180
  g.fire=.01
  g.tick(1/60)
  assert.ok(g.blackout&&!g.result)
  const point=d=>({x:p.x+d,z:p.z})
  assert.equal(g.sight(point(.2)),1)
  assert.ok(g.sight(point(1.2))>0)
  assert.equal(g.sight(point(1.6)),0)
  p.lantern=false
  assert.equal(g.sight(point(1)),0)
  g.action('use')
  assert.equal(g.fire,48)
  assert.equal(g.sight(point(8)),1)
  g.tick(1/60)
  assert.equal(g.result,'win')
})

test('Lantern changes night sight, burns only while lit, refuels and shuts off when dry', () => {
  const {g,p,events} = camp()
  const target = {x:0,z:8}
  assert.equal(g.sight(target),1)
  g.t = 50
  g.tick(dt)
  assert.equal(g.sight(target),0)
  assert.equal(g.sight(g.fireplace),1)
  const initial = p.oil
  assert.equal(initial,20)
  g.action('lantern')
  assert.ok(p.lantern && g.sight(target) === 1)
  frames(g,60)
  assert.ok(Math.abs(initial-p.oil-1)<1e-8)
  g.action('lantern')
  const left = p.oil
  frames(g,10)
  assert.equal(p.oil,left)
  assert.equal(g.sight(target),0)
  p.oil = .05
  g.action('lantern')
  frames(g,4)
  assert.ok(!p.lantern && p.oil === 0)
  assert.equal(events.filter(e => e.type === 'empty').length,1)
  g.action('lantern')
  assert.ok(!p.lantern)
  pickup(g,g.items.find(i => i.kind === 'oil'))
  assert.equal(p.oil,18)
  pickup(g,g.items.find(i => i.kind === 'cache'))
  assert.equal(p.oil,30)
  p.oil=68
  pickup(g,g.items.find(i => i.kind === 'oil'))
  assert.equal(p.oil,72)
  assert.equal(events.filter(e=>e.type==='oil').at(-1).added,4)
  const spare=g.items.find(i=>i.kind==='oil')
  Object.assign(p,{x:spare.x,z:spare.z,y:spare.y})
  g.action('use')
  assert.ok(g.items.includes(spare),'A full tank must leave the can available for later')
  assert.equal(events.at(-1).added,0)
  p.oil=69
  pickup(g,g.items.find(i=>i.kind==='cache'))
  assert.equal(p.oil,72)
})
