// node dev/defense-benchmark.cjs [seeds] [rules-directory] [--forest] [--idle | --crew]
// Compare paired input policies. Use a second checkout to measure a baseline.
// All stock, movement, enemies, construction and time come from the normal
// simulation. The simplified field omits tree collisions unless --forest.
'use strict'
const path=require('node:path')
const args=process.argv.slice(2).filter(a=>!a.startsWith('--'))
const seeds=Number(args[0]||12), base=args[1]?path.resolve(args[1]):path.resolve(__dirname,'..')
if(!Number.isSafeInteger(seeds)||seeds<1)throw Error('Use a positive seed count')
const rules=require(path.join(base,'simulation.js')),bots=require(path.join(base,'teammates.js'))
const {dist,start,WAVE_CYCLE,WAVE_SECONDS}=rules,dt=1/60
const cap=5*WAVE_CYCLE+WAVE_SECONDS
const land=require('../terrain.js').make()
function forest(){
 global.THREE=require('../assets/three.min.js')
 global.ForestTrees=require('../trees.js')
 global.window={}
 const pen=new Proxy({},{get:()=>()=>{}})
 global.document={createElement:()=>({getContext:()=>pen})}
 require('../landscape.js')
 return window.ZLandscape.create(new THREE.Scene(),()=>new THREE.Texture(),land.zones).obstacles
}
const trees=process.argv.includes('--forest')?forest():[]
const angle=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
const toward=(p,i)=>({x:i.x-p.x,z:i.z-p.z})
// Four coordinated player scripts guard separate arcs around the fire.
// Re-evaluate every 150 ms. Claim supplies in parallel during breaks, then
// return home, build and fight. Aim only at visible, unobstructed enemies.
function crew(g,build){
 const fire=g.fireplace,posts=g.squad.map(p=>{
  const a=[1.28,.16,-1.54,-2.93][p.slot]
  return {x:fire.x+1.55*Math.sin(a),z:fire.z+1.55*Math.cos(a),a}
 })
 const controls={},claims=new Set()
 function decide(p,post){
  if(!p.hp||p.roll||p.reviving!=null||p.work)return {}
  g.select(p)
  let enemy,d=10,crowd=0,threat,guard
  if(!g.waves.quiet)for(const e of g.enemies){
   const r=dist(e,p)
   if(e.dead||!e.hp||r>=10||g.sight(e)<.2||g.limit(angle(p,e),r)<r)continue
   if(r<6&&!e.blind)crowd++
   if(r<7&&!e.blind&&e.elite==='guard')guard=e
   if(e.victim===p.slot&&!e.wallTarget&&e.windup>0&&e.windup<.27)threat=e
   if(r<d){enemy=e;d=r}
  }
  if(p.holding){
   if(!p.holding.reinforcing&&d>3.5)return {}
   g.cancelHold()
  }
  if(p.oil&&g.night>.5&&!!p.lantern===g.waves.quiet)g.action('lantern')
  const near=g.nearby()
  if(enemy){
   const a=angle(p,enemy)
   if(p.flashbang&&(guard||enemy.howl||crowd>=6))g.action('flashbang')
   else if(p.grenade&&crowd>=5&&g.waves.number>3){g.action('grenade');return {}}
   if(threat&&!threat.blind&&!p.rollCd&&p.stamina>=rules.staminaCost(p,'dodge')){
    g.action('dodge',angle(threat,p))
    return {}
   }
   if(!p.cool&&!p.swing&&!enemy.dead){
    // Conserve rounds for wave three and grenades for the harder rushes.
    const gun=p.ammo&&(enemy.elite||d>2.4&&(g.waves.number>=3||p.stamina<30))
    const weapon=gun?'pistol':'axe'
    if(p.weapon!==weapon)g.action('swap',weapon)
    if(gun&&!g.risk(a)||!gun&&d<2.44)g.action('attack',a)
   }
   if(d<1.4&&!enemy.blind)return {...toward(enemy,p),look:a}
   return dist(p,post)>.5?{...toward(p,post),look:a}:{look:a}
  }
  if(near&&near!==fire){g.action('use');return {}}
  if(p.wood&&near===fire&&g.fire<18){g.action('use');return {}}
  if(p.kit&&p.hp<80){g.action('heal');return {}}
  if(near===fire&&p.meal&&p.food<52){g.action('cook');return {}}
  if(g.waves.breakLeft>=6){
   let best=Infinity,item
   for(const i of g.items){
    if(claims.has(i)||dist(post,i)>15||!['log','food','ammo','cache'].includes(i.kind))continue
    const cost=dist(i,p)+(i.kind==='log'&&!p.wood?-5:i.kind==='ammo'&&p.ammo<5?-4:0)
    if(cost<best){best=cost;item=i}
   }
   if(item){claims.add(item);return {...toward(p,item),sprint:p.stamina>62}}
  }
  if(dist(p,post)>.53)return toward(p,post)
  if(build&&g.waves.quiet&&g.waves.cleared>=1&&p.wood){
   if(Math.cos(p.a-post.a)<.95)return {look:post.a}
   g.action('trap')
   if(!p.holding)g.action('barricade')
  }
  return {}
 }
 return frame=>{
  if(frame%9===0){
   claims.clear()
   for(const p of g.squad)controls[p.slot]=decide(p,posts[p.slot])
   g.select(g.squad[0])
  }
  return controls
 }
}
function run(seed,policy){
 const g=start(trees,seed,()=>{},null,land)
 g.joinSquad([0,1,2,3])
 const p=g.squad[0],home={x:p.x,z:p.z}
 const team=policy.startsWith('crew')?crew(g,policy==='crew-build'):null
 if(!team)for(const bot of g.squad.slice(1))Object.assign(bot,{cpu:true,order:'auto',commander:null})
 const update=bots.create(seed,rules)
 const build=policy==='build',panels=new Set()
 let down=cap,keys={},frame=0
 const camper=[]
 // Human approximation: five decisions a second. No enemy coordinates
 // through walls or darkness, no instant reactions to incoming attacks.
 function play(){
  if(policy==='idle'||!p.hp||p.roll||p.reviving!=null||p.work)return {}
  if(g.p!==p)g.select(p)
  let enemy,d=9,count=0
  if(!g.waves.quiet)for(const e of g.enemies){
   if(e.dead||!e.hp||g.sight(e)<.2)continue
   const r=dist(p,e)
   if(r>=9||g.limit(angle(p,e),r)<r)continue
   if(r<5.5)count++
   if(r<d){enemy=e;d=r}
  }
  if(p.holding){
   if(d>3.1&&!p.holding.reinforcing)return {}
   g.cancelHold()
  }
  if(p.oil&&g.night>.5&&!!p.lantern===g.waves.quiet)g.action('lantern')
  if(enemy){
   const a=angle(p,enemy)
   if(p.flashbang&&(enemy.elite==='guard'&&!enemy.blind||enemy.howl||count>=5))g.action('flashbang')
   else if(p.grenade&&count>=4)g.action('grenade')
   if(!p.cool&&!p.swing&&!enemy.dead){
    const gun=p.ammo&&(d>2.36||enemy.elite)
    const equip=gun?'pistol':'axe'
    if(p.weapon!==equip)g.action('swap',equip)
    if(gun&&!g.risk(a)||!gun&&d<=2.4)g.action('attack',a)
   }
   if(d<1.65&&!enemy.blind)return {x:-Math.sin(a),z:-Math.cos(a),look:a}
   if(dist(p,home)>1.3)return {...toward(p,home),look:a}
   return {look:a}
  }
  const near=g.nearby()
  if(near&&near!==g.fireplace){g.action('use');return {}}
  if(near===g.fireplace&&p.wood&&g.fire<12){g.action('use');return {}}
  if(p.kit&&p.hp<70){g.action('heal');return {}}
  if(near===g.fireplace&&p.meal&&p.food<40){g.action('cook');return {}}
  // The same short supply trips in both runs. Keep the last seconds
  // for getting home and placing defenses before the next wave begins.
  if(g.waves.breakLeft>=6){
   const item=g.items.filter(i=>['cache','log','ammo','food'].includes(i.kind)&&dist(home,i)<16)
    .sort((a,b)=>dist(p,a)-dist(p,b))[0]
   if(item)return toward(p,item)
  }
  if(dist(p,home)>.6)return toward(p,home)
  if(build&&p.wood&&g.waves.quiet&&g.waves.cleared>=1){
   const job=g.made>panels.size&&g.waves.number>1?'barricade':'trap'
   g.action(job)
   if(!p.holding)g.action(job==='barricade'?'trap':'barricade')
  }
  return {}
 }
 while(!g.result&&g.t<cap-1e-7){
  if(team){
   const controls=team(frame++)
   g.tick(dt,controls[0],controls)
  }else{
   if(frame++%12===0)keys=play()
   const controls={0:keys}
   update(g,dt,controls)
   g.tick(dt,keys,controls)
  }
  if(g.waves.cleared>camper.length)camper.push(p.hp>0)
  if(down===cap&&g.squad.some(m=>!m.hp))down=g.t
  for(const t of g.traps)if(t.kind==='barricade')panels.add(t.id)
 }
 return {down,end:g.t,waves:g.waves.cleared,camper,kills:g.kills,traps:g.made,panels:panels.size}
}
console.log({base,seeds,cap,trees:trees.length})
const modes=process.argv.includes('--crew')?['crew-fight','crew-build']:process.argv.includes('--idle')?['idle','fight','build']:['fight','build']
for(const policy of modes){
 const rows=Array.from({length:seeds},(_,n)=>run(502+n*71837,policy))
 const mean=k=>+(rows.reduce((a,b)=>a+b[k],0)/seeds).toFixed(1)
 const rounds=[1,2,3,4,5,6]
 console.log({policy,firstDown:mean('down'),survival:mean('end'),kills:mean('kills'),traps:mean('traps'),
  panels:mean('panels'),team:rounds.map(w=>rows.filter(r=>r.waves>=w).length),
  human:rounds.map(w=>rows.filter(r=>r.camper[w-1]).length)})
}
