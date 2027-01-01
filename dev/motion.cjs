// node dev/local.cjs motion [--webkit]
'use strict'
const {chromium,webkit} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')

async function main() {
  const url = new URL(process.argv[2])
  assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||
    url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
  const phone = process.argv.includes('--webkit')
  const browser = phone ? await webkit.launch() :
    await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
  try {
    const viewport = phone ? {width:390,height:844} : {width:1240,height:720}
    const page = await browser.newPage({viewport,locale:'ja-JP',isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
    const errors = []
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin ? r.continue() : r.abort())
    const shot = name=>page.screenshot({
      path:path.join(__dirname,(phone?'phone':'desk')+'-blood-'+name+'.jpg'),quality:93
    })
    await page.clock.install()
    await page.addInitScript(require('./returning-player.cjs'))
    await page.goto(url.href,{timeout:60000})
    await page.waitForSelector('#start:enabled')
    const now = await page.evaluate(()=>Date.now())
    await page.clock.pauseAt(new Date(now+10000))
    await page.evaluate(()=>{
      // Observe the live simulation and the actual Three.js rendering pass.
      const start = ZGame.start
      ZGame.start = (...args)=>window.live=start(...args)
      const render = THREE.Scene.prototype.onBeforeRender
      THREE.Scene.prototype.onBeforeRender = function(renderer,scene,camera,...rest) {
        if (camera.isPerspectiveCamera) {
          window.field = scene
          window.eye = camera
        }
        return render.call(this,renderer,scene,camera,...rest)
      }
      document.querySelector('#start').click()
      Object.assign(live.p,{x:0,z:3.1,a:Math.PI/2})
      window.particles = (name='infected-blood')=>{
        const mesh = field.getObjectByName(name)
        const stats = {count:0,green:0,red:0,air:0,ground:0,inView:0}
        if (!mesh) return stats
        if (!mesh.isInstancedMesh) throw Error('Expected an instanced blood effect')
        stats.count = mesh.count
        for(let i=0;i<mesh.count;i++) {
          const m = new THREE.Matrix4(), color = new THREE.Color(1,1,1)
          mesh.getMatrixAt(i,m)
          const pos = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld)
          if (mesh.instanceColor) mesh.getColorAt(i,color)
          if (mesh.material.color) color.multiply(mesh.material.color)
          if (color.g>color.r && color.g>color.b) stats.green++
          if (color.r>color.g && color.r>color.b) stats.red++
          if (pos.y>.42) stats.air++
          if (Math.abs(pos.y)<.18) stats.ground++
          pos.project(eye)
          if (mesh.visible && Math.max(Math.abs(pos.x),Math.abs(pos.y),Math.abs(pos.z))<1) stats.inView++
        }
        return stats
      }
    })
    await page.clock.runFor(100)
    const buttons = await page.evaluate(()=>['heal','trap','cook'].map(action=>{
      const button = document.querySelector('#tools [data-act='+action+']')
      const {left,top,width,height} = button.getBoundingClientRect()
      const x=left+width/2,y=top+height/2
      return {action,x,y,tappable:button.contains(document.elementFromPoint(x,y)),
        fits:width>0 && height>0 && left>=0 && top>=0 && left+width<=innerWidth && top+height<=innerHeight}
    }))
    console.log('Tools',buttons)
    for (const b of buttons) {
      assert.ok(b.fits && b.tappable,b.action+' must be visible and tappable')
      assert.ok(b.y>viewport.height/2,b.action+' must be in the lower half')
    }
    assert.equal(await page.evaluate(()=>particles().count),0)
    const trap=buttons.find(b=>b.action==='trap')
    await page.mouse.move(trap.x,trap.y)
    await page.mouse.down()
    await page.clock.fastForward(130)
    assert(await page.evaluate(()=>live.holding?.key==='trap'&&live.crafting?.kind==='stake'))
    await page.mouse.move(trap.x,trap.y-75)
    await page.mouse.up()
    assert(await page.evaluate(()=>!live.holding&&!live.crafting&&!live.made),'Dragging off a tool cancels the press')
    await page.mouse.click(trap.x,trap.y)
    assert(await page.evaluate(()=>!live.holding&&!live.crafting&&!live.made&&!document.querySelector('#craftMenu')),
      'A tap must not build or open the old recipe menu')
    const hit = await page.evaluate(()=>{
      const p=live.p
      const target=live.spawn('walker',p.x+1.65,p.z)
      live.action('attack',Math.PI/2)
      // Keep this one attacker from biting during the lifetime measurement.
      target.stun=30
      return target.hp<target.max && live.night===0
    })
    assert.ok(hit,'Expected a daytime axe hit')
    await page.clock.runFor(130)
    const spray = await page.evaluate(()=>particles())
    await shot('hit')
    console.log('Spray',spray)
    assert.ok(spray.count && spray.air && spray.green && spray.inView,'Expected green airborne droplets in view')
    // Advance one rendered frame at a time, below the renderer's dt cap.
    for(let i=0;i<7;i++) await page.clock.fastForward(120)
    const landed = await page.evaluate(()=>particles())
    await shot('landed')
    console.log('Landed',landed)
    assert.ok(landed.ground && landed.green && landed.inView,'Expected green drops on the ground')
    for(let i=0;i<34 && await page.evaluate(()=>particles().count);i++) await page.clock.fastForward(120)
    assert.equal(await page.evaluate(()=>particles().count),0,'Blood must expire')
    const fromX = await page.evaluate(()=>{
      live.enemies.length=0
      live.p.hp=50
      return live.p.x
    })
    await page.keyboard.down('KeyD')
    for(let i=0;i<10;i++) await page.clock.fastForward(100)
    await page.keyboard.up('KeyD')
    const trail = await page.evaluate(()=>({x:live.p.x,...particles('survivor-blood')}))
    await shot('trail')
    console.log('Survivor trail',trail)
    assert.ok(trail.x>fromX && trail.count && trail.red && trail.inView,'Expected a red trail from the injured survivor')
    await page.keyboard.down('KeyD')
    for(let i=0;i<7;i++)await page.clock.fastForward(100)
    await page.keyboard.up('KeyD')
    const marks=await page.evaluate(()=>{
      live.enemies.length=0
      window.hunter=live.spawn('walker',live.p.x-2.65,live.p.z+5.1)
      hunter.pace*=.35 // Keep scent pursuit outside direct sight during the full dressing.
      return live.trail.length
    })
    await page.clock.runFor(180)
    assert(await page.evaluate(()=>hunter.tracking&&hunter.mark&&
      field.getObjectsByProperty('name','scent-tracking').some(o=>o.visible&&o.parent.visible)))
    assert(await page.locator('[data-act=heal].bleeding').isVisible())
    await shot('scent')
    const hand=buttons.find(b=>b.action==='heal')
    await page.mouse.move(hand.x,hand.y)
    await page.mouse.down()
    for(let i=0;i<4;i++)await page.clock.fastForward(150)
    assert(await page.evaluate(()=>live.holding?.key==='heal'&&live.p.bleeding&&live.p.kit===1))
    await shot('dressing')
    for(let i=0;i<4;i++)await page.clock.fastForward(160)
    await page.mouse.up()
    await page.clock.runFor(260)
    const stopped=await page.evaluate(()=>({bleeding:live.p.bleeding,hp:live.p.hp,kit:live.p.kit,
      tracks:live.trail.length,tracking:hunter.tracking,msg:document.querySelector('#guide').textContent}))
    assert.deepEqual(stopped,{bleeding:false,hp:96,kit:0,tracks:marks,tracking:true,msg:'止血した · HP +46'})
    assert(!(await page.locator('[data-act=heal].bleeding').isVisible()))
    await shot('bandaged')
    await page.keyboard.down('KeyD')
    for(let i=0;i<12;i++)await page.clock.fastForward(100)
    await page.keyboard.up('KeyD')
    assert.equal(await page.evaluate(()=>live.trail.length),marks)
    console.log('Bandaged, existing scent still followed',stopped)
    assert.deepEqual(errors,[])
    console.log(phone?'WebKit':'Edge','OK: tools, airborne and landed blood, cleanup, survivor trail')
  } finally { await browser.close() }
}
main().catch(e=>{console.error(e);process.exitCode=1})
