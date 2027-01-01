// node dev/local.cjs break-play [--webkit]
// Only a throwaway YAEI layout is imported. No account or network writes.
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const save=JSON.stringify({map:0,turn:30,layout:[
 {type:'shelter',x:0,z:0,r:0,folding:true},
 {type:'fire',x:0,z:-4.7,r:0},
 {type:'table',x:4,z:0,r:0}
]})

function observe(){
 const start=ZGame.start,render=THREE.Scene.prototype.onBeforeRender
 ZGame.start=(...args)=>window.live=start(...args)
 THREE.Scene.prototype.onBeforeRender=function(renderer,scene,...args){
  const tent=scene.getObjectByName('camp-tent')
  if(tent)window.tentModel=tent
  return render.call(this,renderer,scene,...args)
 }
 document.querySelector('#start').click()
 // Put one brute opposite a stationary camper. Only advance the actual
 // simulation, never write obstacle HP, broken flags or collision state.
 window.faceObject=kind=>{
  const g=live
  // Pick a tree on a flat, unobstructed approach to this layout's fire.
  const behind=kind==='tent'?2.24:kind==='tree'?1.85:2.65,front=kind==='tent'?2.14:1.28
  const obj=g.breakables.find(o=>{
   if(o.kind!==kind)return false
   if(kind!=='tree')return true
   if(Math.hypot(o.x,o.z)>11)return false
   const range=ZGame.dist(o,g.fireplace)
   const dx=(o.x-g.fireplace.x)/range,dz=(o.z-g.fireplace.z)/range
   return g.solids.every(s=>{
    if(s.objectId===o.objectId)return true
    const d=Math.max(-behind,Math.min(front,(s.x-o.x)*dx+(s.z-o.z)*dz))
    return Math.hypot(s.x-o.x-d*dx,s.z-o.z-d*dz)>s.r+.55
   })
  })
  if(!obj)throw Error('No suitable '+kind+' in the field')
  const parts=()=>g.solids.filter(s=>s.objectId===obj.objectId).length
  const angle=kind==='tree'?Math.atan2(obj.x-g.fireplace.x,obj.z-g.fireplace.z):0
  const x=Math.sin(angle),z=Math.cos(angle)
  Object.assign(g.p,{x:obj.x-x*behind,z:obj.z-z*behind,a:angle})
  g.enemies.length=0
  const brute=g.spawn('brute',obj.x+x*front,obj.z+z*front)
  const hits=[]
  const side=()=>(brute.z-obj.z)*z+(brute.x-obj.x)*x
  const snapshot=()=>({kind,hp:obj.hp,max:obj.max,broken:obj.broken,flash:obj.flash,
   parts:parts(),hits:[...hits],side:side(),offset:Math.abs(brute.x-obj.x),
   health:g.p.hp,result:g.result,reason:g.reason})
  window.runUntil=phase=>{
   for(let i=0;i<60*30&&!g.result;i++){
    const was=obj.hp
    g.tick(1/60)
    g.enemies=g.enemies.filter(e=>e===brute)
    if(obj.hp<was)hits.push(obj.hp)
    if(obj.hp>0&&(side()<=0||g.p.hp!==100||!parts()))
     throw Error(kind+' failed to block the attack while intact')
    if(phase==='hit'&&hits.length||phase==='break'&&!obj.hp||phase==='cross'&&side()<-.05)break
   }
   return snapshot()
  }
  return snapshot()
 }
}

async function main(){
 const url=new URL(process.argv[2]),wk=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({locale:'ja-JP',isMobile:wk,hasTouch:wk,serviceWorkers:'block',
   viewport:wk?{width:390,height:844}:{width:1240,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await page.addInitScript(data=>localStorage.setItem('hideout-3d-2',data),save)
  const frame=async(n=1)=>{for(let i=0;i<n;i++)await page.clock.fastForward(120)}
  const shot=name=>page.screenshot({path:path.join(__dirname,(wk?'phone':'desk')+'-break-'+name+'.jpg'),quality:92})
  const until=phase=>page.evaluate(phase=>runUntil(phase),phase)
  const facing=kind=>page.evaluate(kind=>faceObject(kind),kind)
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  await page.evaluate(observe)
  const initial=await facing('tent')
  assert(initial.hp===60&&initial.max===60&&!initial.broken&&initial.parts>0)
  await frame(3)
  assert(await page.evaluate(()=>tentModel.visible))
  await shot('before')
  const first=await until('hit')
  assert(first.hp===20&&first.flash>0&&first.parts===initial.parts&&first.side>0,JSON.stringify(first))
  await frame()
  await shot('hit')
  const broken=await until('break')
  assert.deepEqual(broken.hits,[20,0])
  assert(broken.broken>0&&!broken.parts&&broken.health===100)
  await frame(8)
  assert(await page.evaluate(()=>!tentModel.visible),'Tent still rendered after collapse')
  await shot('down')
  const crossed=await until('cross')
  assert(crossed.side<-.05&&crossed.offset<.5&&!crossed.result,JSON.stringify(crossed))
  await frame()
  await shot('crossed')
  const lost=await until('bite')
  assert.deepEqual([lost.result,lost.reason],['lose','bite'])
  await frame()
  assert(await page.locator('body[data-mode=dying]').count())
  await frame(19)
  assert(await page.locator('body[data-mode=lose] #go').isVisible())
  await page.locator('#go').click()
  const reset=await facing('tent')
  assert.deepEqual(reset,initial,'Retry must restore the tent and all its colliders')
  await frame(3)
  assert(await page.evaluate(()=>tentModel.visible))
  await shot('restored')
  // The imported table has more than one collision circle. Breaking a
  // single object must remove the entire assembly and leave the tent intact.
  const table=await facing('furniture')
  assert(table.parts>1&&table.hp===table.max)
  await frame(4)
  await shot('table')
  const down=await until('break')
  assert(down.broken>0&&!down.parts&&down.hits.length>0,JSON.stringify(down))
  await frame(8)
  await shot('table-down')
  assert(await page.evaluate(()=>live.breakables.find(o=>o.kind==='tent').hp===60&&tentModel.visible))
  const tree=await facing('tree')
  assert(tree.parts>0&&tree.hp===tree.max)
  await frame(4)
  await shot('tree-before')
  const felled=await until('break')
  assert(felled.broken>0&&!felled.parts&&felled.hits.length>0,JSON.stringify(felled))
  await frame(8)
  await shot('tree')
  assert.equal(await page.evaluate(()=>localStorage.getItem('hideout-3d-2')),save)
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','OK: tent 60 → 20 → 0, breach, bite, retry, imported table, tree, original save')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
