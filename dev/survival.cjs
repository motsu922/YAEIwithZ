// node dev/survival.cjs [--forest] [--balance [seed count]]
'use strict'
const assert = require('node:assert/strict')
const {start, DAY, fire, dist,speedFactor} = require('../simulation.js')
const land=require('../terrain.js').make()
const dt = 1 / 60
function frames(game, n, input) {
  for (let i = 0; i < n; i++) game.tick(dt, input)
}

// Unit tests isolate the tent and fireplace from randomly placed trees.
assert.deepEqual(start([], 502).items, start([], 502).items)
assert.notDeepEqual(start([], 502).items, start([], 503).items)
{
 const g=start()
 g.spawn('walker',g.p.x,g.p.z+1)
 frames(g,64)
 assert.equal(g.result,'lose')
 assert.equal(g.reason,'bite')
 assert.equal(g.p.hp,0)
 const protectedGame=start()
 const p=protectedGame.p
 const box=protectedGame.items.find(i=>i.kind==='cache')
 box.vaccine=true;p.x=box.x;p.z=box.z;protectedGame.action('use')
 assert.equal(p.vaccine,1)
 protectedGame.spawn('runner',p.x,p.z+1)
 frames(protectedGame,40)
 assert.equal(p.vaccine,0);assert.equal(p.hp,65);assert.equal(protectedGame.result,'')
 frames(protectedGame,160)
 assert.equal(protectedGame.reason,'bite')
 const finds=Array.from({length:200},(_,n)=>start([],n).items.filter(i=>i.vaccine).length).reduce((x,y)=>x+y,0)
 assert(finds>50&&finds<145)
}
{
 for(const sprint of [false,true]){
  const g=start([],502,()=>{},null,land)
  const {x,z,dx,dz}=land.roots[0]
  Object.assign(g.p,{x:x-dz,z:z+dx})
  frames(g,22,{x:dz,z:-dx,sprint})
  assert.equal(g.p.hp,sprint?86:100)
 }
 const g=start([],502,()=>{},null,land),c=land.cliffs[0]
 Object.assign(g.p,{x:c.x,z:c.z+1,y:c.h})
 frames(g,70,{z:1})
 assert.equal(g.p.hp,100-Math.round(c.h*10));assert.equal(g.p.y,0)
 frames(g,45);g.action('heal');frames(g,72);assert.equal(g.p.hp,100)
 assert(speedFactor({hp:5,stamina:10})<speedFactor({hp:5,stamina:100}))
 assert(speedFactor({hp:5,stamina:100})<speedFactor({hp:100,stamina:100}))
}
{
  const speed = seconds=>{
    const g=start()
    g.t=seconds
    const e=g.spawn('walker',g.p.x,g.p.z+8)
    g.tick(dt)
    return e.speed
  }
  assert(speed(10)<speed(70)&&speed(70)<speed(160),'Pursuit accelerates through the night')
  const radar=start()
  const e=radar.spawn('walker',radar.p.x,radar.p.z+14.5)
  const levels=[14.5,12,7,2].map(d=>{
    e.z=radar.p.z+d
    radar.tick(dt)
    return radar.bpm
  })
  assert.equal(levels[0],0)
  assert(levels[1]>0&&levels[2]>levels[1]&&levels[3]>levels[2])
}
{
  const g = start(), p=g.p
  const e=g.spawn('walker',p.x,p.z+1)
  frames(g,1+Math.ceil((e.wind-.15)/dt))
  assert(e.windup>0&&e.windup<.19)
  g.action('dodge',0)
  frames(g,24)
  assert.equal(p.hp,100)
  assert(p.counter>0)
  g.action('attack')
  assert.equal(g.kills,1)
  assert.equal(p.counter,0)
}
{
  const g=start()
  g.p.stamina=1
  frames(g,130,{x:1,sprint:true})
  assert(g.p.stamina>10,'Recover from exhaustion while sprint is held')
  g.p.wood=g.fire=0
  g.items=[]
  g.tick(dt)
  assert.equal(g.items[0].kind,'log','The player can always relight an exhausted fire')
}
{
  const g = start(), {p} = g
  frames(g, 60, {x: 1, z: 1, sprint: true})
  assert(dist(p, start().p) <= 6.36, 'Diagonal sprint must not multiply speed')
  assert(p.stamina < 100)
  const before = p.stamina
  g.action('dodge', 0)
  g.action('dodge', 0)
  assert(Math.abs((before-p.stamina)*(.5+p.food/100)-21)<1e-8,'One dodge at current satiety')
  assert(p.inv > 0)
  frames(g, 180, {x: 1})
  assert(p.stamina > before)
}
{
  const g = start(), {p} = g
  const targets = [g.spawn('walker', p.x - .6, p.z + 1.65),g.spawn('runner', p.x + .6, p.z + 1.65)]
  g.action('attack', 0)
  assert(targets.every(e => !e.dead && e.hp > 0 && e.hp < e.max))
  assert.equal(g.kills, 0)
  const hp = targets.map(e => e.hp)
  g.action('attack', 0)
  assert.deepEqual(targets.map(e => e.hp), hp, 'No damage during axe cooldown')
  frames(g, 31)
  g.action('attack', 0)
  assert.equal(g.kills, 2)
  frames(g, 90)
  assert.equal(g.enemies.length, 0)
}
{
  const g = start(), {p} = g
  const targets = [.012, .62, .93].map((a, i) =>
    g.spawn('walker', p.x + (10 - 2*i)*Math.sin(a), p.z + (10 - 2*i)*Math.cos(a)))
  g.action('swap')
  const ammo = p.ammo
  g.action('attack', 0)
  assert.equal(p.ammo, ammo - 1)
  assert.deepEqual(targets.map(t => !!t.dead), [true, false, false],
    'Aim assist must not chain from one target to another outside the original cone')
  assert(g.noise > 0, 'Gunfire attracts enemies')
  frames(g, 25)
  p.ammo = 0
  g.action('attack', 0)
  assert.equal(p.gun, false, 'Switch back to the axe on an empty magazine')
}
{
  const g = start([{x: 4, z: 5, r: .32}])
  Object.assign(g.p, {x: 4, z: 4.31})
  const walker = g.spawn('walker', 4, 5.70)
  g.action('swap')
  g.action('attack', 0)
  assert.equal(walker.hp, walker.max, 'A trunk blocks player shots')
  frames(g, 52)
  assert.equal(g.p.hp, 100, 'A trunk must also block enemy bites')
}
{
  const g = start(), {p} = g
  g.action('trap')
  assert.equal(g.traps.length,0)
  assert.equal(g.crafting.kind,'stake')
  const {x,z,a}=p
  g.action('swap');g.action('dodge');g.action('heal')
  frames(g,191,{x:1,z:1,sprint:true,attack:true})
  assert.deepEqual([p.x,p.z,p.a,p.gun,p.roll,p.swing],[x,z,a,false,0,0])
  assert.equal(g.traps.length,0)
  assert.equal(p.wood,1)
  g.tick(dt)
  assert.equal(g.traps.length, 1)
  assert.equal(p.wood,0)
  const stake=g.traps[0]
  for (let i = 1; i <= 3; i++) {
    g.spawn('walker', stake.x, stake.z+.12)
    frames(g, 41)
    assert.equal(g.kills, i)
  }
  assert.equal(g.traps.length, 0)
}
{
  const g=start(),p=g.p
  const e=g.spawn('walker',p.x,p.z+1)
  p.vaccine=1
  g.action('trap')
  frames(g,50)
  assert(p.hp<100 && !g.holding && !g.traps.length && p.wood===1,'Hit cancels the job before spending timber')
  const close=g.bpm
  e.z=p.z+11;frames(g,1)
  assert(g.bpm<close&&g.bpm>0&&g.pulse>0)
  e.dead=.1;frames(g,1)
  assert.equal(g.bpm+g.pulse+g.danger,0)
}
{
  const g=start(),p=g.p
  assert(!g.items.some(i=>i.kind==='vine'))
  p.wood=0
  g.action('trap')
  assert.equal(g.holding,null)
  const log=g.items.find(i=>i.kind==='log')
  Object.assign(p,{x:log.x,z:log.z})
  g.action('use');frames(g,16)
  assert.equal(p.wood,1)
  g.action('trap');frames(g,60)
  assert.equal(g.holding.kind,'stake')
  g.cancelHold()
  assert.equal(g.holding,null)
  assert.equal(p.wood,1)
  g.action('trap');frames(g,192)
  assert.equal(p.wood,0)
  const stake=g.traps[0]
  const brute=g.spawn('brute',stake.x,stake.z),runner=g.spawn('runner',stake.x+2,stake.z)
  frames(g,1)
  assert.equal(brute.hp,brute.max-70)
  assert.equal(runner.hp,runner.max,'The stake only strikes one nearby target')
  assert.equal(stake.hp,2)
}
{
  const notes = [], g = start([], 502, e => { if (e.type === 'note') notes.push(e.text) })
  const {p} = g
  g.fire = 74
  g.action('use')
  assert.equal(g.fire, 100)
  assert.match(notes.at(-1), /26秒/, 'Display the actual capped burn time')
  frames(g, 30)
  Object.assign(p, {hp: 28, food: 10, meal: 1})
  g.fire = 0
  g.action('cook')
  assert.equal(g.holding,null)
  assert.equal(p.meal, 1, 'Cold fire must preserve ingredients')
  p.wood = 2
  g.action('use')
  assert(g.fire > 0)
  frames(g, 60)
  g.action('cook')
  frames(g,120)
  assert.equal(g.meals, 1)
  assert.equal(p.meal,0)
  assert(p.food > 60 && p.hp > 28)
  const hp = p.hp
  frames(g, 90)
  g.action('heal')
  frames(g,72)
  assert(p.hp > hp && !p.kit)
}
{
  const events = [], g = start([], 502, e => events.push(e.type))
  g.t = DAY - dt / 2
  g.p.x = fire.x
  g.p.z = fire.z + 3.89
  g.tick(dt, {z: 1})
  assert.equal(g.result, '', 'Victory uses position after movement')
  g.fire = 0
  frames(g, 12, {z: -1})
  assert.equal(g.result, '', 'An unlit camp cannot end the run')
  g.p.wood = 2
  frames(g, 12, {z: -1})
  g.action('use')
  g.tick(dt)
  assert.equal(g.result, 'win')
  const end = g.t
  frames(g, 120, {attack: true})
  assert.equal(g.t, end)
  assert.equal(events.filter(e => e === 'win').length, 1)
  const dead = start()
  dead.p.hp = 0
  dead.t = DAY
  dead.tick(dt)
  assert.equal(dead.result, 'lose', 'Death takes precedence at dawn')
}

// Optional full-map run. Generate real Three.js geometry and collision circles
// while skipping texture painting. This standalone CLI does not need a GPU.
function forest() {
  global.THREE = require('../assets/three.min.js')
  global.window = {}
  global.ForestTrees = require('../trees.js')
  const pen = new Proxy({}, {get: () => () => {}})
  global.document = {createElement: () => ({getContext: () => pen})}
  require('../landscape.js')
  const {obstacles} = window.ZLandscape.create(new THREE.Scene(), () => new THREE.Texture(),land.zones)
  assert(obstacles.length > 0)
  const g = start(obstacles)
  for (const item of g.items) {
    assert(g.solids.every(o => dist(item, o) > o.r + g.p.r), 'Blocked loot ' + item.id)
  }
  console.log('Forest collision objects:', obstacles.length)
  return obstacles
}
const obstacles = process.argv.includes('--forest') ? forest() : []

// No teleportation, inventory changes, or enemy edits in these end-to-end runs.
// "escape" circles the outer forest until late, then attempts to relight and defend.
function run(strategy, seed, emit) {
  const g = start(obstacles, seed,emit,null,land), {p} = g
  g.prepare()
  const defend = strategy === 'cook'
  const route = g.items.slice(0, 3)
  let next = 0
  while (!g.result && g.t < DAY + 20) {
    let x = 0, z = 0, attack = false
    if (strategy !== 'idle') {
      if (strategy === 'escape' && g.t < DAY - 16) {
        const a = g.t * 3.53 / 22
        x = 22 * Math.sin(a) - p.x
        z = 22 * Math.cos(a) - p.z
      } else if (strategy !== 'escape' && route[next]) {
        const point = route[next]
        if (dist(point, p) < 1.4 && !p.work) {
          g.action('use')
          if (!g.items.includes(point)) next++
        } else {
          x = point.x - p.x
          z = point.z - p.z
        }
      } else {
        // Guard the near rim so an axe can reach a walker winding up
        // against the opposite side of the fire. Keep a log's worth
        // of headroom and refuel before a 20-second fire strike.
        x = (defend ? fire.x : -1.9) - p.x
        z = (defend ? fire.z + .95 : 3.55) - p.z
        // Cover whichever side the visible group is approaching. Standing
        // on the south rim all night can cost the fire a hit from the north.
        if (defend && g.nearest < 5 && !g.holding) {
          const threat = g.enemies.filter(e => !e.dead && g.sight(e) > .2)
            .sort((a,b) => dist(a,fire) - dist(b,fire))[0]
          if (threat) {
            const d = Math.max(.1, dist(threat, fire))
            x = fire.x + (threat.x - fire.x) * 1.2 / d - p.x
            z = fire.z + (threat.z - fire.z) * 1.2 / d - p.z
          }
        }
        // Only commit to a hold with room to work. Release early if a
        // runner closes in so the player can swing the axe in time.
        if (g.holding && g.nearest < 2.65) g.cancelHold()
        const safeToWork = defend && !g.holding && g.nearest > 6
        if (dist(p, fire) < 2.9 && p.wood && g.fire < (defend ? 25 : 5)) g.action('use')
        else if (safeToWork && dist(p, fire) < 2.9 && p.food < 45 && p.meal) g.action('cook')
        else if (safeToWork && p.hp < 54 && p.kit) g.action('heal')
        // Axe reach plus the narrowest infected's collision radius.
        attack = (strategy === 'hold' && Math.hypot(x,z) < .5) || g.nearest < (defend ? 2.16 + .32 : 2.295)
      }
    }
    // Steer the test player's axe toward the nearest threat as a player
    // would with a direct click. The attack button no longer turns for us.
    let aim
    if (attack && strategy !== 'hold') {
      const target = g.enemies.filter(e => !e.dead)
        .sort((a, b) => dist(p, a) - dist(p, b))[0]
      if (target) aim = Math.atan2(target.x - p.x, target.z - p.z)
    }
    g.tick(dt, {x, z, attack, aim})
    assert(Number.isFinite(p.x+p.z+p.hp+p.food+p.stamina))
    assert(p.hp >= 0 && p.hp <= 100 && p.stamina >= 0 && p.stamina <= 100)
  }
  return g
}

assert.equal(run('idle', 502).result, 'lose')
const arrivals = []
const survivor = run('cook', 502, e => {
  if (/^(howler|charger|spitter|guard|hound)Arrive$/.test(e.type)) arrivals.push(e.type)
})
assert.equal(arrivals.length, 1)
assert.equal(survivor.result, 'win')
assert(survivor.kills > 0 && survivor.meals > 0 && survivor.logs > 0)
console.log('Survival OK: movement, combat, cover, camping, death, dawn and a complete night.')
const opt = process.argv.indexOf('--balance')
if (opt >= 0) {
  const seeds = Number(process.argv[opt+1]?.startsWith('--') ? 12 : process.argv[opt+1] || 12)
  assert(Number.isInteger(seeds) && seeds > 0 && seeds <= 1000)
  console.table(['idle','hold','react','cook','escape'].map(strategy => {
    let wins = 0, waiting = 0, time = 0, kills = 0, hp = 0, meals = 0, logs = 0
    for (let i=0; i<seeds; i++) {
      const g = run(strategy, 502 + i)
      wins += Number(g.result === 'win')
      waiting += Number(!g.result)
      time += g.t
      kills += g.kills
      hp += g.p.hp
      meals += g.meals
      logs += g.logs
    }
    const avg = n => Math.round(n * 10 / seeds) / 10
    return {strategy,seeds,wins,waiting,seconds:avg(time),kills:avg(kills),hp:avg(hp),meals:avg(meals),logs:avg(logs)}
  }))
}
