// node dev/share.cjs http://127.0.0.1:8080/YAEIwithZ/ [--webkit]
// Only synthetic saves in disposable browser contexts. No persistent browser profile.
'use strict'
const assert = require('node:assert/strict')
const {chromium, webkit} = require('playwright')
const keys = ['hideout-3d-2', 'campOutfitV1']

function fixture(playerName, x, jacket) {
  const camp = {
    playerName, map:0, turn:40, calendar:2, base50:true, eventSeed:123,
    site:{x:397,z:130,seed:123,dist:[8,22,12]}, bare:true, spotId:0,
    hp:83, full:71, stress:16, heat:true, pit:[1,2], food:[0,1], bag:[11,5,12,13],
    log:['テント設営完了。'], meals:[], built:[], end:'', layout:[
      {type:'shelter',x:0,z:-.75,r:0,folding:true},
      {type:'fire',x:-1.5,z:2.25,r:0},
      {type:'table',x,z:0,r:0},
      {type:'campChair',x,z:1.5,r:2}
    ]
  }
  const look = {gender:'female',hair:'bob',headwear:'bucket',style:'shell',hairColor:'#78432b',
    cap:'#cc9134',jacket,pants:'#424b50',boots:'#875737'}
  return {playerName,x,look,raw:[JSON.stringify(camp),JSON.stringify(look)]}
}

// Observe the real start parameters and actual skinned mesh, leaving all inputs intact.
function observe() {
  const create=ZActors.create, start=ZGame.start
  const seen=window.shareTest={players:0,starts:0}
  ZActors.create=function(...args) {
    const obj=create.apply(this,args)
    if(args[0]==='player'){
      seen.players++
      const look=args[2]?.look ?? args[2]
      seen.look=look
      const counts=[0,0]
      const dyes=['#315280','#a04243'].map(hex=>new THREE.Color(hex))
      obj.traverse(m=>{
        if(!m.isSkinnedMesh)return
        const c=m.geometry.getAttribute('color')
        // Each cloth vertex is shaded by a scalar, so compare colour ratios.
        for(let i=0;i<c.count;i++)dyes.forEach(({r,g,b},j)=>{
          const f=c.getX(i)/r
          if(f>.35 && Math.abs(c.getY(i)-g*f)<.00001 && Math.abs(c.getZ(i)-b*f)<.00001)counts[j]++
        })
      })
      seen.dyes=counts
    }
    return obj
  }
  ZGame.start=function(...args) {
    const game=start.apply(this,args)
    seen.starts++
    seen.plan=args[3]
    seen.game=game
    return game
  }
}

async function run(browser,url,touch,test){
  const context=await browser.newContext({locale:'ja-JP',serviceWorkers:'block',
    viewport:touch?{width:390,height:844}:{width:1120,height:680},hasTouch:touch,isMobile:touch})
  try {
    const page=await context.newPage()
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,220))})
    await page.addInitScript(({keys,raw})=>{
      keys.forEach((key,i)=>{if(raw[i]!==null)localStorage.setItem(key,raw[i])})
    },{keys,raw:test.raw})
    await context.route('**/*',async route=>{
      const request=route.request()
      if(!['GET','HEAD'].includes(request.method()))return route.abort()
      if(!new URL(request.url()).pathname.endsWith('/controls.js'))return route.continue()
      const response=await route.fetch()
      await route.fulfill({response,body:'('+observe.toString()+')();\n'+await response.text()})
    })
    await page.addInitScript(require('./returning-player.cjs'))
    await page.goto(url.href,{timeout:60000})
    await page.waitForSelector('#start:enabled')
    const badge=await page.locator('#inherit').evaluate(e=>e.hidden?'':e.textContent.trim())
    if(test.look)assert(badge.includes(test.playerName+'の基地'),badge)
    else assert.doesNotMatch(badge,/山猫の基地|小鳥の基地/)
    const count=await page.evaluate(()=>window.shareTest.starts)
    const click=q=>touch?page.tap(q):page.click(q)
    await click('#start')
    await page.waitForSelector('[data-mode=play]')
    await page.waitForFunction(n=>shareTest.starts>n&&shareTest.game.t>0,count)
    const state=await page.evaluate(()=>{
      const {look,players,dyes,plan,game}=shareTest
      return {look,players,dyes,items:plan?.items??[],tent:plan?.tent,fire:plan?.fire,
        obstacles:plan?.obstacles?.length,spawn:plan?.spawn,p:{x:game.p.x,z:game.p.z}}
    })
    assert(state.players>0)
    if(test.look){
      for(const key of ['gender','headwear','style','jacket'])assert.equal(state.look?.[key],test.look[key],key)
      assert(state.dyes[test.dye]>15,'Missing jacket colour on player mesh')
      for(const point of [state.tent,state.fire,state.spawn,state.p])assert(Number.isFinite(point?.x)&&Number.isFinite(point?.z))
      assert(Math.hypot(state.p.x-state.spawn.x,state.p.z-state.spawn.z)<.1,'Incorrect spawn')
      assert(state.obstacles>0,'No camp collisions')
      for(const type of ['table','campChair']){
        const item=state.items.find(o=>o.type===type)
        assert(item&&Number.isFinite(item.z)&&Number.isFinite(item.x)&&item.x*test.x>0,type+' on wrong side')
      }
    }
    await click('#pause')
    await click('#back')
    await page.waitForSelector('[data-mode=intro]')
    const saved=await page.evaluate(keys=>keys.map(key=>localStorage.getItem(key)),keys)
    assert.deepEqual(saved,test.raw,'YAEI save or outfit was modified')
    assert.deepEqual(errors,[])
    console.log(test.name,'OK',state.items.length,'items, jacket matches',state.dyes)
    return state
  }finally{await context.close()}
}

async function main(){
  const args=process.argv.slice(2)
  const url=new URL(args.find(a=>!a.startsWith('--')))
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  assert(local?/^https?:$/.test(url.protocol):url.protocol==='https:'&&/\.(web\.app|github\.io)$/.test(url.hostname))
  const touch=args.includes('--webkit')
  const browser=await (touch?webkit.launch():chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']}))
  try{
    const check=test=>run(browser,url,touch,test)
    const empty=await check({name:'No save',raw:[null,null]})
    const broken=await check({name:'Damaged JSON',raw:['{"layout":','{"jacket":']})
    assert.deepEqual(broken.items,empty.items)
    assert.deepEqual(broken.dyes,empty.dyes)
    const left=await check({name:'West / indigo',dye:0,...fixture('山猫',-3.5,'#315280')})
    const right=await check({name:'East / berry',dye:1,...fixture('小鳥',3.5,'#a04243')})
    assert.notDeepEqual(left.dyes,right.dyes)
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
