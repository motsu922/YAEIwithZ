// node dev/local.cjs wall-play [--webkit] [--fence]
// Exercise imported obstacles in real gameplay. All saves are synthetic and isolated.
'use strict'
const assert=require('node:assert/strict')
const path=require('node:path')
const { chromium,webkit }=require('playwright')
const type=process.argv.includes('--fence')?'fence':'wall'
const save={
  'hideout-3d-2':JSON.stringify({
    playerName:'山猫',map:0,turn:40,eventSeed:123,calendar:2,base50:true,
    site:{x:397,z:130,seed:123,dist:[8,22,12]},bare:true,spotId:0,
    hp:83,full:71,stress:16,heat:true,pit:[1,2],food:[0,1],bag:[11,5,12,13],
    log:['テント設営完了。'],meals:[],built:[],end:'',layout:[
      {type:'shelter',x:-3.5,z:-2.5,r:0,folding:true},
      {type:'fire',x:-3.5,z:2.75,r:0},
      {type,x:0,z:0,r:1}
    ]
  }),
  campOutfitV1:JSON.stringify({gender:'female',hair:'bob',headwear:'bucket',style:'shell',jacket:'#315280'})
}

async function main(){
  const url=new URL(process.argv[2])
  assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&url.protocol==='http:')
  const wk=process.argv.includes('--webkit')
  const browser=await (wk?webkit.launch():chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']}))
  try{
    const page=await browser.newPage({viewport:{width:1120,height:660},locale:'ja-JP',serviceWorkers:'block'})
    // This fixture ends with a bite. Never send a test run to Firebase.
    await page.context().route('**/*',r=>['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.clock.install()
    await page.addInitScript(data=>{
      for(const [key,value] of Object.entries(data))localStorage.setItem(key,value)
    },save)
    await page.addInitScript(require('./returning-player.cjs'))
    await page.goto(url.href,{timeout:60000})
    await page.waitForSelector('#start:enabled')
    // Only observe returned instances. Movement, collisions, damage and restart
    // all use the unmodified game methods and normal UI handlers.
    await page.evaluate(()=>{
      const start=ZGame.start
      window.wallSessions=[]
      ZGame.start=function(...args){
        const game=start.apply(this,args)
        wallSessions.push({game,plan:args[3]})
        return game
      }
    })
    await page.click('#start')
    await page.waitForSelector('[data-mode=play]')
    const now=await page.evaluate(()=>Date.now())
    await page.clock.pauseAt(new Date(now+10000))
    const initial=await page.evaluate(()=>{
      const {game:g,plan}=wallSessions[0]
      const original=plan.barriers[0],wall=g.barriers.find(o=>o.barrierId===original.barrierId)
      Object.assign(g.p,{x:3.1,z:0,a:-Math.PI/2})
      g.enemies.length=0
      const enemy=g.spawn('brute',-2.45,0)
      const hits=[]
      // Advance at 60 Hz. Keep only this attacker so the source of each hit
      // is unambiguous even when a normal spawn wave falls inside the test.
      window.untilWall=phase=>{
        for(let frame=0;frame<60*35&&!g.result;frame++){
          const before=wall.hp
          g.tick(1/60)
          g.enemies=g.enemies.filter(e=>e===enemy)
          if(wall.hp<before)hits.push(wall.hp)
          if(wall.hp>0&&(enemy.x>=0||g.p.hp!==100))throw Error('Attacker got through an intact wall')
          if(phase==='hit'&&wall.hp<wall.max || phase==='break'&&!wall.hp ||
            phase==='cross'&&enemy.x>.32 || phase==='bite'&&g.result)break
        }
        return {hp:wall.hp,broken:wall.broken,hits:[...hits],x:enemy.x,z:enemy.z,result:g.result,reason:g.reason}
      }
      return {id:wall.barrierId,hp:wall.hp,max:wall.max,kind:original.kind}
    })
    assert.equal(initial.id,1)
    assert.equal(initial.kind,type)
    assert(initial.hp>0&&initial.hp===initial.max)
    const advance=phase=>page.evaluate(name=>window.untilWall(name),phase)
    const shot=async name=>{
      await page.clock.runFor(50)
      await page.screenshot({path:path.join(__dirname,type+'-'+name+'.jpg'),quality:90})
    }
    await page.clock.runFor(350) // let the follow camera settle
    const hit=await advance('hit')
    assert(hit.x<0&&hit.hp>0&&hit.hp<initial.hp,'First impact must damage, but not destroy, the wall')
    await shot('hit')
    const broken=await advance('break')
    assert(broken.hits.length>=2&&broken.hp===0&&broken.broken>0,'Repeated attacks should break the wall')
    const crossed=await advance('cross')
    assert(crossed.x>.32&&Math.abs(crossed.z)<1,'Attacker must enter through the breach')
    await shot('broken')
    assert.equal((await advance('bite')).result,'lose')
    await page.clock.runFor(65)
    await page.clock.resume()
    await page.waitForSelector('[data-mode=lose] #go')
    await page.click('#go')
    await page.waitForSelector('[data-mode=play]')
    const restored=await page.evaluate(keys=>{
      const {game,plan}=wallSessions[1]
      const wall=game.barriers.find(o=>o.barrierId===1)
      return {hp:wall.hp,max:wall.max,broken:wall.broken,original:plan.barriers[0].barrierId,
        data:Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)]))}
    },Object.keys(save))
    assert.equal(restored.original,initial.id)
    assert.equal(restored.hp,initial.max)
    assert.equal(restored.hp,restored.max)
    assert(!restored.broken,'The new session must restore the wall')
    assert.deepEqual(restored.data,save,'YAEI storage changed')
    assert.deepEqual(errors,[])
    console.log(type,'HP',initial.hp,'→',broken.hits.join(' → '),'→ retry',restored.hp,'; crossing and original save OK')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
