const {chromium,webkit}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url')
;(async()=>{
 const mobile=process.argv.includes('--touch'),wk=process.argv.includes('--webkit')
 const browser=await (wk?webkit.launch():chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']}))
 try{
 const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1365,height:768},locale:'ja-JP',isMobile:mobile,hasTouch:mobile})
 const err=[]
 p.on('console',m=>{if(m.type()==='error'){console.log('ERROR',m.text().slice(0,700));err.push(m.text())}})
 p.on('pageerror',e=>{console.log(e.message,e.stack.slice(0,420));err.push(e.message)})
 const shot=async name=>p.screenshot({path:path.join(__dirname,(wk?'wk-':mobile?'touch-':'wide-')+name+'.jpg'),quality:90,timeout:25000})
 const touch=async q=>mobile?p.tap(q):p.click(q)
 await p.addInitScript(require('./returning-player.cjs'))
 await p.goto(pathToFileURL(path.resolve(__dirname,'../YAEIwithZ.html')).href)
 await p.waitForSelector('#start:enabled',{timeout:32000})
 await p.waitForTimeout(500);await shot('intro');console.log('Ready')
 if(process.argv.includes('--craft')){
  await p.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.testSession=start(...args)
  })
  await touch('#start')
  await p.evaluate(()=>{
   const g=window.testSession
   Object.assign(g.p,{wood:3,vine:3,a:1.4,inv:60})
   g.spawn('walker',1.5,14.2)
  })
  await touch('[data-act=trap]')
  assert(await p.evaluate(()=>!testSession.holding&&!testSession.crafting&&!testSession.made&&!document.querySelector('#craftMenu')))
  const button=await p.locator('[data-act=trap]').boundingBox()
  await p.mouse.move(button.x+button.width/2,button.y+button.height/2)
  await p.mouse.down()
  await p.waitForSelector('#building')
  await p.waitForFunction(()=>window.testSession.crafting?.progress>.28)
  await shot('building')
  assert.notEqual(await p.locator('#radar').evaluate(e=>e.style.boxShadow),'none')
  await p.waitForFunction(()=>window.testSession.made===1)
  await p.mouse.up()
  await p.waitForSelector('#building',{state:'hidden'})
  await shot('completed')
  const state=await p.evaluate(()=>[testSession.made,testSession.p.wood,testSession.traps[0]?.kind])
  console.log('Construction',state);assert.deepEqual(state,[1,2,'stake'])
  assert.deepEqual(err,[]);return
 }
 if(process.argv.includes('--scenarios')){
  await p.evaluate(()=>{
    const start=ZGame.start
    ZGame.start=(...args)=>window.testSession=start(...args)
  })
  await touch('#start')
  await p.evaluate(()=>{
    const g=window.testSession
    g.t=117;g.fire=39;g.rush=1;g.big=1;g.p.wood=3;g.p.meal=2
    g.spawn('brute',-4,4.7);g.spawn('runner',1.5,7.1);g.spawn('walker',4.8,-1.1)
  })
  await p.waitForTimeout(350);await shot('night')
  await p.evaluate(()=>{
    const g=window.testSession
    g.p.hp=1;g.p.inv=0;g.spawn('walker',g.p.x+.8,g.p.z)
  })
  await p.waitForSelector('[data-mode=lose]');await shot('lose')
  await touch('#go')
  await p.evaluate(()=>{window.testSession.t=179.95})
  await p.waitForSelector('[data-mode=win]');await p.waitForTimeout(4300);await shot('win')
  await touch('#home');await p.waitForSelector('[data-mode=intro]')
  assert.equal(await p.evaluate(()=>localStorage.getItem('yaeiwithz.v1.wins')),'0')
  assert.equal(await p.evaluate(()=>localStorage.getItem('yaeiwithz.v1.nights')),'1')
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('yaeiwithz.v2.best')).cleared),1)
  assert.deepEqual(err,[]);console.log('OK night combat, death, retry, dawn, saved record');return
 }
 await touch('#help');await p.waitForSelector('dialog[open]');await touch('#go')
 await p.evaluate(()=>{
   const start=ZGame.start
   ZGame.start=(...args)=>window.testSession=start(...args)
 })
 await touch('#start')
 await p.waitForSelector('[data-mode=play]')
 await p.waitForTimeout(300);await shot('play')
 const before=await p.locator('#wood').textContent()
 await touch('#interact')
 await p.waitForFunction(v=>document.getElementById('wood').textContent!==v,before,{timeout:8000})
 await touch('[data-act=swap]');await p.waitForSelector('#weapon[data-icon=pistol]')
 await touch('[data-act=dodge]')
 await p.waitForTimeout(800)
 if(mobile){
  if(!wk){
   const c=await p.context().newCDPSession(p)
   const x=await p.evaluate(()=>window.testSession.p.x)
   const send=(type,touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints})
   await send('touchStart',[{x:64,y:763,id:0}])
   await send('touchMove',[{x:150,y:763,id:0}])
   await p.waitForFunction(x=>window.testSession.p.x>x+.35,x,{timeout:8000})
   await send('touchEnd',[])
  }
  await p.setViewportSize({width:844,height:390});await p.waitForTimeout(350);await shot('side')
 }else{
  const x=await p.evaluate(()=>window.testSession.p.x)
  await p.keyboard.down('KeyD');await p.waitForFunction(x=>window.testSession.p.x>x+.35,x,{timeout:8000});await p.keyboard.up('KeyD')
 }
 await touch('[data-act=attack]');await p.waitForTimeout(450)
 await touch('#pause');await p.waitForSelector('dialog[open]');await shot('pause')
 const a=await p.locator('#clock').textContent()
 await p.waitForTimeout(500);assert.equal(await p.locator('#clock').textContent(),a)
 await touch('#go');await p.waitForSelector('[data-mode=play]')
 await p.waitForTimeout(2000);await shot('fight')
 await touch('#pause');await touch('#back');await p.waitForSelector('[data-mode=intro]')
 assert.deepEqual(err,[])
 console.log('OK title, help, play, fuel, weapon, roll, attack, pause, resume and title')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
