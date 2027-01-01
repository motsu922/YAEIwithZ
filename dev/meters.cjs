// node dev/local.cjs meters [--webkit]
'use strict'
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')

async function inspect(page,stage,fireVisible=true){
 const data=await page.evaluate(()=>{
  function read(id){
   const el=document.getElementById(id)
   const {left,right,top,bottom,width,height}=el.getBoundingClientRect()
   const css=getComputedStyle(el)
   const x=left+width/2,y=top+height/2
   return {left,right,top,bottom,x,y,
    visible:width>0&&height>0&&css.visibility!=='hidden'&&Number(css.opacity)>0,
    fits:left>=0&&top>=0&&right<=innerWidth&&bottom<=innerHeight,
    role:el.getAttribute('role'),now:el.getAttribute('aria-valuenow'),max:el.getAttribute('aria-valuemax'),
    icon:el.querySelector('[data-icon]')?.dataset.icon,
    svg:!!el.querySelector('svg'),
    pass:css.pointerEvents==='none'&&!el.contains(document.elementFromPoint(x,y))}
  }
  return {lamp:read('lampMeter'),button:read('lamp'),fire:read('fireMeter'),oil:Math.ceil(live.p.oil),fuel:Math.ceil(live.fire),
   player:read('staminaMeter'),raw:live.p.stamina,stamina:Math.ceil(live.p.stamina),lit:live.p.lantern,width:innerWidth}
 })
 const {lamp,button,fire,player,stamina,oil,fuel,lit,width}=data
 const check=(meter,now,max,label,icon='fire')=>{
  const msg=stage+' '+label+' '+JSON.stringify(meter)
  assert(meter.visible&&meter.fits&&meter.svg&&meter.pass,msg)
  assert.equal(meter.icon,icon,msg)
  assert.equal(meter.role,'meter',msg)
  assert.equal(meter.now,String(now),msg)
  assert.equal(meter.max,String(max),msg)
 }
 const separate=(a,b)=>a.right<=b.left+.5||b.right<=a.left+.5||a.bottom<=b.top+.5||b.bottom<=a.top+.5
 check(lamp,oil,72,'lantern')
 assert(button.visible&&button.fits&&Math.abs(lamp.x-button.x)<=2&&lamp.top>=button.bottom-.5&&lamp.top-button.bottom<=12,
  stage+' fuel must sit below the lantern button '+JSON.stringify({lamp,button}))
 assert.equal(player.visible,data.raw<100,stage+' overhead stamina visibility at '+data.raw)
 if(player.visible){
  check(player,stamina,100,'stamina','bolt')
  assert(Math.abs(player.x-width/2)<Math.max(50,width*.16),stage+' stamina must stay near player')
  assert(separate(player,lamp)&&separate(player,button),stage+' lantern obscures stamina '+JSON.stringify(data))
 }
 if(fireVisible){
  check(fire,fuel,100,'campfire')
  assert(separate(lamp,fire)&&(!player.visible||separate(player,fire)),stage+' overlapping meters '+JSON.stringify(data))
 }else assert(!fire.visible,'Campfire meter must disappear when the fire leaves the view')
 console.log(stage,{oil,fuel,lit,stamina,playerX:player.visible?Math.round(player.x):'hidden',fireX:fireVisible?Math.round(fire.x):'hidden'})
 return data
}

async function main(){
 const url=new URL(process.argv[2]),phone=process.argv.includes('--webkit')
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
  url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=phone?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const viewport=phone?{width:390,height:844}:{width:1240,height:720}
  const page=await browser.newPage({viewport,locale:'ja-JP',isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  const shot=(suffix='',prefix=phone?'phone':'desk')=>page.screenshot({
   path:path.join(__dirname,prefix+'-meters'+suffix+'.jpg'),quality:92
  })
  const advance=async frames=>{for(let i=0;i<frames;i++)await page.clock.fastForward(125)}
  const use=(selector,key)=>phone?page.locator(selector).tap({timeout:4000}):page.keyboard.press(key)
  async function checkGlow(glowing,empty=false,motion=true){
   const state=await page.locator('#lamp').evaluate(el=>{
    const css=getComputedStyle(el,'::after')
    return [css.content!=='none'&&css.boxShadow!=='none',css.animationName,el.disabled,el.classList.contains('empty')]
   })
   assert.deepEqual(state,[glowing,glowing&&motion?'lampGlow':'none',empty,empty])
  }
  await page.clock.install()
  await page.addInitScript(require('./returning-player.cjs'))
  await page.goto(url.href,{timeout:60000})
  await page.waitForSelector('#start:enabled')
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+10000))
  for(const selector of ['#lampMeter','#fireMeter','#staminaMeter'])assert(await page.locator(selector).isHidden(),selector+' on title screen')
  await page.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.live=start(...args)
   document.querySelector('#start').click()
   live.p.inv=90
  })
  await advance(2)
  const initial=await inspect(page,'spawn')
  const boost=page.locator('#fireBoost')
  assert(await boost.isVisible()&&await boost.textContent()==='×2')
  assert.deepEqual([initial.oil,initial.fuel,initial.lit],[20,54,false])
  await checkGlow(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await checkGlow(true,false,false)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await shot()
  assert.equal(initial.raw,100)
  await use('[data-act=attack]','KeyJ')
  await advance(1)
  const swing=await inspect(page,'axe swing')
  assert(swing.stamina<initial.stamina&&swing.oil===initial.oil,'A swing must drain stamina, not oil')
  await use('#lamp','KeyL')
  await advance(10)
  const lit=await inspect(page,'burning')
  assert(lit.lit&&lit.oil<initial.oil&&lit.fuel<initial.fuel)
  assert(lit.stamina>swing.stamina,'Resting near the fire must replenish the overhead meter')
  assert.equal(lit.raw,100,'Recovery should hide the overhead gauge while the lantern is lit')
  // The HUD rounds 99.99 up to 100, but the gauge must stay until truly full.
  await page.evaluate(()=>Object.assign(live.p,{stamina:99.99,rest:.5}))
  await advance(1)
  const almost=await inspect(page,'almost full')
  assert.equal(almost.raw,99.99)
  assert.equal(almost.stamina,100)
  await page.evaluate(()=>{live.p.rest=0})
  await advance(1)
  assert.equal((await inspect(page,'fully recovered')).raw,100)
  await checkGlow(false)
  await use('#lamp','KeyL')
  await advance(2)
  await checkGlow(true)
  await use('#lamp','KeyL')
  await advance(2)
  await checkGlow(false)
  // Approach the fire head-on to put the meters on the same vertical axis.
  await page.evaluate(()=>Object.assign(live.p,{x:live.fireplace.x,z:live.fireplace.z+1.03,stamina:64,rest:6}))
  await advance(6)
  const close=await inspect(page,'near fire')
  assert.equal(close.raw,64)
  assert(close.fire.x>initial.fire.x+25,'Fire meter must track the hearth as the camera moves')
  await shot('-close')
  if(phone){
   await page.setViewportSize({width:844,height:390})
   await advance(3)
   await inspect(page,'landscape near fire')
   await shot('','wide')
   for(const [width,height] of [[568,320],[320,480],[320,568],[375,560]]){
    await page.setViewportSize({width,height})
    await advance(3)
    assert.equal((await inspect(page,width+'x'+height)).raw,64)
    if(width===320&&height===480)await shot('-compact')
   }
   await page.setViewportSize(viewport)
   await advance(3)
   assert.equal((await inspect(page,'portrait again')).raw,64)
  }
  await page.evaluate(()=>{live.p.oil=.06;live.fire=.06})
  await advance(2)
  const out=await inspect(page,'empty')
  assert(await boost.isHidden())
  assert.deepEqual([out.oil,out.fuel,out.lit],[0,0,false])
  await checkGlow(false,true)
  await shot('-empty')
  assert(await page.evaluate(()=>live.near===live.fireplace))
  await use('#interact','KeyE')
  await advance(4)
  assert.equal((await inspect(page,'relit')).fuel,48)
  assert(await boost.isVisible())
  // Use an actual fuel can, without depending on map generation.
  await page.evaluate(()=>{
   const can=live.items.find(item=>item.kind==='oil')
   const {x,y,z}=live.p
   Object.assign(can,{x,y,z})
  })
  await advance(1)
  await use('#interact','KeyE')
  await advance(3)
  const refill=await inspect(page,'oil refill')
  assert(refill.oil>0&&!refill.lit)
  await checkGlow(true)
  await shot('-refill')
  // Same stamina, different meals. The color follows real dodge costs.
  const colors=new Set()
  for(const [food,level] of [[100,'ready'],[50,'one'],[0,'low']]){
   await page.evaluate(food=>Object.assign(live.p,{food,stamina:36,rest:.75}),food)
   await advance(1)
   const meter=page.locator('#staminaMeter')
   assert.equal(await meter.getAttribute('data-level'),level)
   colors.add(await meter.evaluate(el=>getComputedStyle(el).color))
   assert.equal(await page.locator('[data-act=dodge]').evaluate(el=>el.classList.contains('idle')),level==='low')
   if(level==='one')await shot('-one')
  }
  assert.equal(colors.size,3)
  await page.evaluate(()=>Object.assign(live.p,{food:75,stamina:12.25,rest:.75}))
  await advance(1)
  assert.equal((await inspect(page,'low stamina')).stamina,13)
  await shot('-tired')
  await page.evaluate(()=>Object.assign(live.p,{x:24,z:4}))
  await advance(7)
  await inspect(page,'distant fire',false)
  assert(await boost.isHidden())
  await page.evaluate(()=>Object.assign(live.p,{x:.3,z:3.1}))
  await advance(7)
  await inspect(page,'return to camp')
  assert(await boost.isVisible())
  assert.deepEqual(errors,[])
  console.log(phone?'WebKit':'Edge','OK: meters, placement, consumption and refill')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
