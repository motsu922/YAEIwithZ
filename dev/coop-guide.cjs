// node dev/local.cjs coop-guide [--webkit]
const {chromium,webkit}=require('playwright')
const path=require('node:path'),assert=require('node:assert/strict')
async function main(){
 const wk=process.argv.includes('--webkit'),url=new URL(process.argv[2])
 assert(url.protocol==='http:'&&url.hostname==='127.0.0.1'||url.protocol==='https:'&&['motsu922.github.io','yaei-wild-camp-922.web.app'].includes(url.hostname))
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 const errors=[]
 try{
  const p=await browser.newPage({locale:'ja-JP',hasTouch:true,isMobile:wk,viewport:{width:390,height:844},serviceWorkers:'block'})
  p.setDefaultTimeout(12000)
  p.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
  await p.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await p.goto(url.href,{timeout:60000})
  await p.waitForSelector('#start:enabled')
  const shot=label=>p.screenshot({path:path.join(__dirname,(wk?'phone':'desk')+'-coop-guide-'+label+'.jpg'),quality:94})
  const open=async()=>{
   await p.tap('#squadOpen')
   await p.waitForSelector('#squadIntro .bossPicker')
  }
  const [asset]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/assets/boss-guide.jpg')),open()])
  assert.ok(asset.ok())
  await p.evaluate(()=>document.fonts.ready.then(()=>true))
  await shot('first')
  const intro=p.locator('#squadIntro'),buttons=intro.locator('.bossPicker button')
  const readyChoices=async primary=>{
   const report=await p.evaluate(()=>{
    const box=document.querySelector('#squadLobby').getBoundingClientRect()
    const close=document.querySelector('#squadCancel').getBoundingClientRect()
    const visible=Array.from(document.querySelectorAll('#squadIntro .squadChoices button,#squadCpuOptions .cpuAction')).filter(b=>b.getClientRects().length)
    return {primary:visible.filter(el=>el.classList.contains('primary')).map(el=>el.id),
     clipped:visible.filter(el=>{
      const r=el.getBoundingClientRect()
      return r.top<close.bottom||r.bottom>box.bottom||r.left<box.left||r.right>box.right||r.height<44||r.width<44
     }).map(el=>el.id)}
   })
   assert.deepEqual(report,{primary:primary?[primary]:[],clipped:[]},JSON.stringify([p.viewportSize(),report]))
  }
  assert.equal(await buttons.count(),5)
  const first=await intro.innerText()
  assert.match(first,/WAVE制/)
  assert.match(first,/30秒.*10秒/)
  assert.match(first,/ワクチンで復活/)
  assert.doesNotMatch(first,/匿名|ランキング|誤射|ホストの退出/)
  const initial=await p.locator('#squadHost').boundingBox()
  for(const [i,name] of ['ハウラー','チャージャー','スピッター','ガード','ヘルハウンド'].entries()){
   await buttons.nth(i).tap()
   const pane=intro.locator('.bossReadout>div:visible')
   assert.equal(await pane.count(),1)
   assert.equal(await pane.locator('b').innerText(),name)
   assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true')
   assert.deepEqual(await p.locator('#squadHost').boundingBox(),initial)
  }
  for(const [w,h] of [[844,390],[320,568],[390,844],[568,320],[667,375],[1280,800]]){
   await p.setViewportSize({width:w,height:h})
   await p.waitForTimeout(130)
   await shot(w)
   await p.tap('#squadCancel')
   for(const lang of ['ja','en','ko','zh','th','pt','es']){
    await p.selectOption('#language',lang)
    await open()
    await readyChoices('squadPublic')
    const [over,extra,bad]=await p.evaluate(()=>{
     const box=document.querySelector('#squadLobby')
     const bad=[...document.querySelectorAll('#squadIntro [data-squad]')].filter(el=>!el.textContent.trim()||el.textContent===el.dataset.squad).map(el=>el.dataset.squad)
     return [box.scrollWidth-box.clientWidth,box.scrollHeight-box.clientHeight,bad]
    })
    assert.equal(over,0,[lang,w,over].join(' '))
    assert.deepEqual(bad,[])
    if(lang==='ja')console.log(w,h,'vertical scroll',extra)
    await p.tap('#squadCancel')
   }
   await p.selectOption('#language','ja')
   await open()
   await p.tap('#squadCpu')
   await p.waitForSelector('#squadCpuLocal')
   await readyChoices()
   if(w===390||w===568)await shot('cpu-'+w)
   await p.tap('#squadCpuBack')
   await readyChoices('squadPublic')
  }
  await p.tap('#squadIntro summary')
  await p.waitForSelector('#squadNotice')
  await p.tap('#squadIntro summary')
  await p.tap('#squadCpu')
  await p.waitForSelector('#squadCpuLocal')
  await p.tap('#squadCpuBack')
  await p.tap('#squadCancel')
  await p.evaluate(()=>{location.hash='squad='+'a'.repeat(32)})
  await p.waitForSelector('#squadJoin')
  for(const [width,height] of [[320,568],[568,320]]){
   await p.setViewportSize({width,height})
   await p.waitForTimeout(130)
   await readyChoices('squadJoin')
   await shot('invite-'+width)
  }
  const mockOnline=()=>p.evaluate(()=>{
   window.requests=[]
   ZCoopNet.open=async ({mode})=>{requests.push(mode);throw Error('network')}
  })
  await mockOnline()
  await p.tap('#squadJoin')
  for(const invalid of [' ','😺','abcdefghijklmnopq']){
   await p.fill('#squadNameInput',invalid)
   await p.tap('#squadNameSave')
   assert.ok(await p.isVisible('#squadNameError'))
  }
  await shot('name-error')
  await p.tap('#squadNameBack')
  await readyChoices('squadJoin')
  await p.tap('#squadPublic')
  await p.tap('#squadNameBack')
  await p.tap('#squadCpu')
  if(await p.isEnabled('#squadCpuWait')){
   await p.tap('#squadCpuWait')
   await p.tap('#squadNameBack')
  }
  await p.tap('#squadCpuBack')
  await p.tap('#squadCancel')
  await p.evaluate(()=>{document.querySelector('#squadAllow').click();ZSquadUI.offer('a'.repeat(32))})
  for(const btn of ['#squadDropJoin','#squadSolo']){
   await p.tap(btn)
   await p.tap('#squadNameBack')
  }
  await p.tap('#squadCancel')
  await open()
  await p.tap('#squadHost')
  assert.ok(await p.isChecked('#squadNameRank'))
  await p.uncheck('#squadNameRank')
  await p.fill('#squadNameInput','  山の仲間・1  ')
  assert.deepEqual(await p.evaluate(()=>[requests,ZSquadUI.playerName()]),[[],''])
  await p.tap('#squadNameSave')
  await p.waitForSelector('#squadRetry')
  assert.deepEqual(await p.evaluate(()=>[requests,ZSquadUI.playerName()]),[['private'],'山の仲間・1'])
  await p.reload({timeout:60000})
  await p.waitForSelector('#squadJoin')
  await mockOnline()
  assert.equal(await p.innerText('#squadNameEdit span'),'山の仲間・1')
  assert.equal(await p.evaluate(()=>ZSquadUI.rankName()),false)
  for(const [width,height] of [[320,568],[390,844]]){
   await p.setViewportSize({width,height})
   await p.waitForTimeout(130)
   await shot('named-'+width)
   assert.ok(await p.evaluate(()=>{
    const [title,edit,info,close]=['#squadLobby header b','#squadNameEdit','#squadIntro summary','#squadCancel']
     .map(selector=>document.querySelector(selector).getBoundingClientRect())
    return title.right<=edit.left&&edit.right<=info.left&&info.right<=close.left&&close.width>=44&&edit.width>=44
   }))
   await p.tap('#squadNameEdit')
   assert.equal(await p.inputValue('#squadNameInput'),'山の仲間・1')
   await p.tap('#squadNameBack')
  }
  await p.tap('#squadNameEdit')
  assert.equal(await p.isChecked('#squadNameRank'),false)
  await p.check('#squadNameRank')
  await p.fill('#squadNameInput','新しい名前')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#squadJoin')
  assert.deepEqual(await p.evaluate(()=>[requests,ZSquadUI.playerName()]),[[],'新しい名前'])
  await p.tap('#squadJoin')
  await p.waitForSelector('#squadRetry')
  assert.deepEqual(await p.evaluate(()=>requests),['join'])
  assert.equal(await p.evaluate(()=>ZSquadUI.rankName()),true)
  // A cached name predating public ranking names must not publish silently.
  await p.evaluate(()=>localStorage.removeItem('yaeiwithz.v1.player-name.ranked'))
  await p.reload({timeout:60000})
  await p.waitForSelector('#squadJoin')
  await mockOnline()
  await p.tap('#squadJoin')
  assert.equal(await p.inputValue('#squadNameInput'),'新しい名前')
  assert.deepEqual(await p.evaluate(()=>[ZSquadUI.rankName(),requests]),[false,[]])
  await p.tap('#squadNameSave')
  await p.waitForSelector('#squadRetry')
  assert.deepEqual(await p.evaluate(()=>[ZSquadUI.rankName(),requests]),[true,['join']])
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Edge','five portraits and tactics, 7 languages, 6 layouts, connection info, CPU, invite priority, name gates and persistence OK')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
