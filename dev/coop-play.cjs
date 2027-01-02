// node dev/local.cjs coop-play [--two] [--rtc] [--dropin] [--background] [--relay] [--switch] [--webkit] [--cpu] [--waves]
// Default transport is BroadcastChannel. --rtc uses real data channels,
// anonymous emulator identities and local Firestore rules on port 18533.
// --relay requires TURN from the first offer and uses a loopback TURN server.
// All public network requests are blocked in both modes.
'use strict'
const wk=process.argv.includes('--webkit')
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict'),path=require('node:path')
const url=new URL(process.argv[2]),size=process.argv.includes('--two')?2:4
assert.equal(url.origin,'http://127.0.0.1:'+url.port)
const privateCode='1'.repeat(32)
const scouts=count=>Array.from({length:count},(_,i)=>'Scout'+(i+1))
const rtc=process.argv.includes('--rtc')
assert(!wk||!rtc,'Windows WebKit supports the local message transport only')
const relayTest=process.argv.includes('--relay')
assert(!relayTest||rtc,'Relay test requires --rtc')
const background=process.argv.includes('--background')
assert(!background||rtc,'Background test needs a local RTC server')
const dropin=process.argv.includes('--dropin')
assert(!dropin||rtc,'Drop-in requires --rtc and a fresh demo-yaei-z emulator')
const cpu=process.argv.includes('--cpu')
const waves=process.argv.includes('--waves')
assert(!waves||!cpu&&!dropin&&!background&&!process.argv.includes('--switch'),'Run wave checks separately')
assert(!cpu||!dropin&&!background&&!process.argv.includes('--switch'),'Run CPU checks separately')
const app='https://firestore.googleapis.com/v1/projects/yaei-wild-camp-922/databases/(default)/documents'
const emulator='http://127.0.0.1:18533/v1/projects/demo-yaei-z/databases/(default)/documents'
function fakeSession(){
 const uid=crypto.randomUUID().replaceAll('-','')
 const part=json=>Buffer.from(JSON.stringify(json)).toString('base64url')
 const claims={sub:uid,user_id:uid,aud:'demo-yaei-z',iss:'https://securetoken.google.com/demo-yaei-z',
  iat:1,exp:3000000000,firebase:{sign_in_provider:'anonymous'}}
 return {uid,token:part({alg:'none',typ:'JWT'})+'.'+part(claims)+'.'}
}

function localConnection(){
 const open=ZCoopNet.open,factory=createZScores
 ZCoopNet.open=options=>{window.opens.push(options.mode);return open(options)}
 window.createZScores=()=>({...factory(),session:async()=>window.fakeSession})
}

async function setupRTC(page,relay){
 const identity=fakeSession()
 let requests=0
 await page.exposeFunction('localSignal',async(url,method,headers,body)=>{
  assert(url.startsWith(app))
  const path=url.slice(app.length)
  if(path===':runQuery'){
   assert.equal(method,'POST')
   const {from}=JSON.parse(body).structuredQuery
   assert.equal(from.length,1)
   assert(['zDropins',waves||cpu?'zCpuWaveScores':'zTeamWaveScores'].includes(from[0].collectionId))
  }else if(/^\/z(?:TeamWave|CpuWave|Wave)Scores\/[a-f0-9]{32}$/.test(path)){
   assert.equal(method,'GET')
  }else{
   assert(path.startsWith('/zRooms/')||path.startsWith('/zDropins/')||path==='/zMatch/queue'||path===':commit'||path===':batchGet'||
    /^\/z(?:TeamWave|CpuWave|Wave)Owners\/[a-f0-9]{32}$/.test(path)&&method==='GET')
   assert.equal(headers.Authorization,'Bearer '+identity.token)
  }
  requests++
  const r=await fetch(emulator+path,{method,headers,redirect:'error',
   body:body?.replaceAll('yaei-wild-camp-922','demo-yaei-z')})
  // Map returned document names back just as we map the request paths.
  // The app validates both collection and Firebase project on leaderboard reads.
  const text=await r.text()
  return {status:r.status,body:path===':runQuery'||/^\/z(?:TeamWave|CpuWave|Wave)Scores\//.test(path)
   ?text.replaceAll('projects/demo-yaei-z/databases/', 'projects/yaei-wild-camp-922/databases/'):text}
 })
 await page.addInitScript(({app,identity,localServers})=>{
  window.fakeSession=identity
  const RTC=window.RTCPeerConnection,original=window.fetch
  window.RTCPeerConnection=class extends RTC{
   constructor(config){
    const relay=config?.iceTransportPolicy==='relay'
    if(relay!==!!localServers||relay&&config.iceServers?.[0]?.urls?.[0]!=='turn:turn.cloudflare.com:3478?transport=udp'){
     // Keep a record even if the app catches the constructor failure and retries.
     window.invalidRtc++
     throw Error('Unexpected RTC transport')
    }
    super(relay?{iceServers:localServers,iceTransportPolicy:'relay'}:{iceServers:[]})
    window.rtcCount++
   }
  }
  // Reproduce a path on which control messages arrive but a single
  // oversized world message would leave the guest clock stuck at zero.
  window.rtcChunks=0
  if(localServers){
   const send=RTCDataChannel.prototype.send
   RTCDataChannel.prototype.send=function(data){
    if(typeof data!=='string'||new TextEncoder().encode(data).length>920){
     window.invalidRtc++
     throw Error('Oversized message')
    }
    if(data.startsWith('+'))window.rtcChunks++
    return send.call(this,data)
   }
  }
  window.invalidRtc=0;window.rtcCount=0;window.relayRequests=0
  window.fetch=async(url,options)=>{
   if(localServers&&url==='https://relay.invalid/ice'){
    if(window.rejectRelay){window.rejectRelay=false;return new Response('{}',{status:503})}
    const {room,slot}=JSON.parse(options.body)
    const path=app.slice(app.indexOf('projects/'))+'/zRooms/'+room+'/status/relay'+slot
    const r=await window.localSignal(app+':batchGet','POST',options.headers,JSON.stringify({documents:[path]}))
    if(r.status!==200||JSON.parse(r.body)[0].missing!==path.replace('yaei-wild-camp-922','demo-yaei-z'))throw Error('Not authorized')
    window.relayRequests++
    return Response.json({iceServers:[{urls:['turn:turn.cloudflare.com:3478?transport=udp'],username:'guest',credential:'temporary'}]})
   }
   if(typeof url!=='string'||!url.startsWith(app))return original(url,options)
   const {method,headers,body}=options
   const r=await window.localSignal(url,method,headers,body)
   return new Response(r.body,{status:r.status})
  }
 },{app,identity,localServers:relay?.iceServers})
 return ()=>requests
}

function mockConnection(){
 window.RTCPeerConnection??=class {}
 const factory=createZScores
 window.createZScores=()=>({...factory(),session:async()=>{throw Error('Offline')}})
 ZCoopNet.waiting=async()=>3
 ZCoopNet.open=async({mode,code,signal,onPeers,onMessage,onClose})=>{
  const slot=window.testSeat
  window.opens.push(mode)
  if(mode==='join'&&code!=='1'.repeat(32))throw Error('expired')
  code=(mode==='public'?'2':'1').repeat(32)
  const channel=new BroadcastChannel('Z-test-'+code),peers=new Set([0])
  let closed=false,locked=false,ready
  const joined=new Promise(resolve=>{ready=resolve})
  const write=packet=>channel.postMessage(JSON.stringify({...packet,from:slot}))
  function announce(){
   const ids=[...peers].sort()
   write({ids})
   onPeers(ids)
  }
  function close(reason){
   if(closed)return
   closed=true
   if(!reason)write({exit:true})
   channel.close()
   if(reason)onClose(reason)
  }
  channel.onmessage=e=>{
   const msg=JSON.parse(e.data)
   if(closed)return
   if(msg.exit){
    if(slot===0){peers.delete(msg.from);announce()}
    else if(!msg.from)close('disconnected')
   }else if(msg.join&&slot===0&&!locked){
    peers.add(msg.from);announce()
   }else if(msg.ids&&msg.ids.includes(slot)){
    ready();setTimeout(()=>{if(!closed)onPeers(msg.ids)},0)
   }else if(msg.to===slot){
    onMessage(msg.from,msg.data)
   }
  }
  signal?.addEventListener('abort',()=>close(),{once:true})
  if(slot){write({join:true});await joined}
  else setTimeout(()=>{if(!closed)announce()},0)
  return {slot,code,lock(){locked=true},close:()=>close(),send(to,data){
   if(closed||to===slot||!!to&&!!slot)return false
   write({to,data})
   return true
  }}
 }
}
async function main(){
 const browser=wk?await webkit.launch():await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
 const errors=[],pages=[],traffic=[]
 const relay=relayTest?await require('./turn-loopback.cjs').startRelay():null
 let stage=''
 const shot=(page,id)=>page.screenshot({path:path.join(__dirname,'phone-coop-'+id+'.jpg'),quality:90})
 try{
  async function localOnly(route){
   const request=route.request(),dest=new URL(request.url())
   if(dest.origin!==url.origin||request.method()!=='GET'||!dest.pathname.startsWith(url.pathname)){
    errors.push('Unexpected '+request.method()+' to '+dest.host)
    return route.abort()
   }
   if(dest.pathname.endsWith('/team-rank.js')){
    if(rtc||cpu||waves){
     const response=await route.fetch()
     return route.fulfill({response,body:await response.text()+'\n;const finishTeam=ZTeamRank.finish;ZTeamRank.finish=(row,host)=>{window.teamResult={row,host};finishTeam(row,host)}'})
    }
    return route.fulfill({contentType:'text/javascript',body:'const ZTeamRank={init(){},finish(row,host){window.teamResult={row,host}}}'})
   }
   if(dest.pathname.endsWith('/coop-net.js')){
    const response=await route.fetch()
    const setup=rtc?localConnection:mockConnection
    let code=await response.text()
    // Never send emulator identities or test invites to a live Worker.
    const endpoint=/const relayEndpoint='[^']*'/
    assert.match(code,endpoint)
    code=code.replace(endpoint,relayTest?"const relayEndpoint='https://relay.invalid/ice'":"const relayEndpoint=''")
    return route.fulfill({response,body:code+'\n;('+setup.toString()+')()\n'})
   }
   return route.continue()
  }
  async function createContext(){
   const ctx=await browser.newContext({hasTouch:true,isMobile:true,locale:'ja-JP',serviceWorkers:'block',viewport:{width:390,height:844}})
   ctx.setDefaultTimeout(rtc?40000:20000)
   await ctx.route('**/*',localOnly)
   await ctx.addInitScript(require('./returning-player.cjs'))
   return ctx
  }
  const context=await createContext()
  async function open(slot,href=url.href){
   // Opt-in preferences and previous solo runs must never leak between devices.
   const ctx=(rtc||dropin||background||process.argv.includes('--switch'))&&slot?await createContext():context
   const page=await ctx.newPage()
   if(rtc)traffic.push(await setupRTC(page,relay))
   pages.push(page)
   page.on('pageerror',err=>errors.push('Seat '+slot+' '+err.message))
   await page.addInitScript(id=>{
    localStorage.setItem('yaeiwithz.v1.player-name','Scout'+(id+1))
    localStorage.setItem('yaeiwithz.v1.player-name.ranked','1')
    window.testSeat=id;window.opens=[];window.endCount=0;window.rankCalls=0
    // Exercise the copy fallback without touching a system clipboard.
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('No clipboard')}}})
   },slot)
   await page.goto(href,{timeout:60000})
   await page.waitForSelector('#squadOpen',{state:'attached',timeout:50000})
   await page.evaluate(()=>{
    const begin=ZGame.start,end=ZSquadUI.finish,rank=ZRank.finish
    ZGame.start=(...args)=>{
     const g=window.live=begin(...args),join=g.joinSquad
     // Capture the initial stock before a bot can open a supply crate.
     g.joinSquad=(...roster)=>{
      const result=join(...roster)
      window.entryDoses=g.squad.map(m=>m.vaccine)
      return result
     }
     return g
    }
    ZSquadUI.finish=(...args)=>{window.endCount++;return end(...args)}
    ZRank.finish=(...args)=>{window.rankCalls++;return rank(...args)}
   })
   if(waves)await page.evaluate(()=>{
    const save=ZTeamRank.recordCpu,openRoom=ZCoopNet.open
    window.waveRecords=[]
    ZTeamRank.recordCpu=row=>{waveRecords.push(row);save(row)}
    window.signalPackets=[]
    ZCoopNet.open=async options=>{
     const connection=await openRoom(options),send=connection.send
     connection.send=(to,data)=>{
      if(data.type==='signal'||data.type==='signalReply')signalPackets.push(data.kind)
      return send(to,data)
     }
     return connection
    }
   })
   return page
  }
  async function verifyResult(host,guest){
   if(!rtc)return
   stage=cpu?'real CPU score and read-only guest':'real team score and read-only guest'
   await host.waitForFunction(prefix=>JSON.parse(localStorage.getItem(prefix+teamResult.row.id))?.pending===false,
    cpu?'yaeiwithz.v1.cpuwave.':'yaeiwithz.v1.teamwave.')
   const row=await host.evaluate(()=>teamResult.row)
   const target=cpu?'zCpuWaveScores':'zTeamWaveScores'
   const response=await fetch(emulator+'/'+target+'/'+row.id)
   assert.equal(response.status,200)
   const {fields}=await response.json()
   for(const key of ['score','size','kills','waves',...(cpu?['cpu']:[])])assert.equal(Number(fields[key].integerValue),row[key])
   assert.deepEqual(fields.players?.arrayValue?.values?.map(v=>v.stringValue),row.players)
   for(const collection of ['zWaveScores','zCpuWaveScores','zTeamWaveScores'].filter(c=>c!==target))
    assert.equal((await fetch(emulator+'/'+collection+'/'+row.id)).status,404)
   for(const p of [host,guest].filter(Boolean)){
    await p.tap('#squadRanking')
    await p.waitForFunction(()=>document.querySelector('#teamList').textContent.includes(teamResult.row.id.slice(0,6).toUpperCase()))
    assert.equal(await p.isVisible('#teamEditor'),p===host)
    assert.equal(await p.innerText('.teamRow.mine span:nth-child(5)'),String(row.waves))
    assert.deepEqual(await p.locator('.teamRow.mine .teamPlayers bdi').allTextContents(),row.players)
    if(cpu){
     assert.equal(await p.getAttribute('#teamCpuTab','aria-pressed'),'true')
     assert((await p.innerText('#teamList')).includes(pages.length+'+'+(4-pages.length)))
     if(p===host)await shot(host,'cpu-ranking')
    }
    await p.tap('#teamClose')
   }
  }
  async function start(host,n){
   await Promise.all(pages.map(p=>p.waitForFunction(count=>document.querySelectorAll('#squadRoster .occupied').length===count,n)))
   await host.tap('#squadStart:enabled')
   await inGame(n)
  }
  async function inGame(n){
   await Promise.all(pages.slice(0,n).map((p,id)=>p.waitForFunction(([id,n])=>
    document.body.dataset.mode==='play'&&window.live?.waves&&live.squad?.length===n&&live.p.slot===id&&
    document.querySelector('#squadStrip .own')?.firstChild.textContent===String(id+1),[id,n])))
   await Promise.all(pages.slice(0,n).map(starterVaccine))
  }
  async function starterVaccine(page){
   const [initial,current]=await page.evaluate(()=>[entryDoses,live.squad.map(m=>m.vaccine)])
   assert.deepEqual(initial,initial.map(()=>1),'Every fresh seat must receive one dose')
   // A late arrival uses addMember on the existing peers. Their entry
   // snapshots predate the new seat, but their live world must include it.
   if(dropin)assert.deepEqual(current,current.map(()=>1))
   await page.waitForSelector('#vaccine:not([hidden])')
   assert.equal(await page.textContent('#vaccine b'),'×1')
  }
  const marker=id=>'#squadCasualties > .casualty[data-slot="'+id+'"]'
  const vaccineFor=id=>marker(id)+' button.casualtyRevive'
  async function cpuSupplies(screens,wave){
   stage='WAVE '+wave+' CPU supply picks on '+screens.length+' screen(s)'
   const selections=await Promise.all(screens.map(async page=>{
    await page.waitForFunction(([n,w])=>{
     if(document.body.dataset.mode!=='play'||!window.live?.squad||ZGame.supplyWave(live)!==w)return false
     const bots=live.squad.filter(m=>m.cpu)
     return bots.length===4-n&&bots.every(m=>m.supplyWave===w&&m.supplyPicks.length===1&&
      document.querySelectorAll('#supplyRoster [data-picker="'+m.slot+'"] i[data-kind]').length===1)
    },[screens.length,wave],{timeout:9000})
    const rows=await page.evaluate(()=>live.squad.map(m=>{
     const row=document.querySelector('#supplyRoster [data-picker="'+m.slot+'"]')
     const icons=[...row.querySelectorAll('i[data-kind]')].filter(el=>el.getClientRects().length)
     return {slot:m.slot,cpu:!!m.cpu,name:row.innerText,kinds:icons.map(el=>el.dataset.kind),picks:m.supplyPicks}
    }).sort((a,b)=>a.slot-b.slot))
    assert.deepEqual(rows.map(r=>r.slot),[0,1,2,3])
    for(const row of rows){
     assert.equal(row.cpu,row.slot>=screens.length)
     assert.deepEqual(row.kinds,row.picks,'Visible supplies must match the inventory record for that seat')
     if(row.cpu){
      assert.match(row.name,/CPU/i)
      assert.equal(row.picks.length,1,'Each CPU must receive one supply')
     }else assert.deepEqual(row.picks,[],'CPU picks must not use a human choice')
    }
    return rows.map(r=>r.picks)
   }))
   for(const choices of selections)assert.deepEqual(choices,selections[0],'Host and guest must see the same CPU choices')
  }
  async function cpuAmmo(page){
   stage='CPU-only quick request for pistol ammo'
   await page.tap('#squadSignal:enabled')
   await page.waitForSelector('#squadSignals')
   const badges=await page.locator('#squadSignals [data-signal] small:visible')
    .evaluateAll(nodes=>nodes.map(el=>el.parentElement.dataset.signal).sort())
   assert.deepEqual(badges,['ammo','fire','help','rally'])
   await shot(page,'cpu-signals')
   await page.evaluate(()=>{
    // Non-empty reserves exclude the ordinary emergency donation. Only
    // CPU2 has spare rounds, and already has an unrelated standing order.
    const [me,donor,...rest]=live.squad
    Object.assign(me,{x:.3,z:3.1,ammo:5,weapon:'pistol',gun:true})
    Object.assign(donor,{x:-.9,z:4.1,ammo:9,order:'follow',commander:0})
    for(const bot of rest)bot.ammo=0
    const give=live.give
    window.transfers=[]
    live.give=(to,key)=>{
     const sent=give(to,key)
     if(sent)transfers.push([live.p.slot,to,key])
     return sent
    }
   })
   await page.tap('#squadSignals [data-signal=ammo]')
   const answer='#squadMessages [data-slot="1"][data-signal=ok]'
   await page.waitForSelector(answer,{timeout:4500})
   assert.match(await page.textContent(answer),/CPU2.*了解/)
   await page.locator('#hud .signalPin',{hasText:'CPU2'}).waitFor({state:'visible',timeout:3000})
   await page.waitForFunction(()=>transfers.length>0,null,{timeout:7000})
   assert.deepEqual(await page.evaluate(()=>{
    const [me,donor]=live.squad
    return [transfers,me.ammo,donor.ammo,donor.order,donor.commander]
   }),[[[1,0,'ammo']],6,8,'follow',0])
   await page.waitForFunction(selector=>{
    const line=document.querySelector(selector)
    return line&&Number(getComputedStyle(line).opacity)>.95
   },answer,{timeout:3000})
   await shot(page,'cpu-ammo')
  }
  async function waveSupply(host,guest){
   const pick=(page,kind)=>page.tap('#waveSupply [data-pick="'+kind+'"]:enabled')
   const seen=(page,slot,kind)=>page.waitForSelector('#waveSupply [data-picker="'+slot+'"] [data-kind="'+kind+'"]')
   stage='per-player WAVE 1 supplies on both phones'
   for(const p of [host,guest]){
    await p.waitForSelector('#waveSupply [data-pick="shotgun"]:enabled')
    assert.deepEqual(await p.locator('#waveSupply [data-pick]:visible').evaluateAll(
     rows=>rows.map(el=>el.dataset.pick).sort()),['ammo','flashbang','grenade','rifle','shotgun','wood'])
   }
   stage='the host closes their own tray with one choice while the guest can still choose'
   await pick(host,'shotgun')
   await host.waitForSelector('#waveSupply',{state:'hidden'})
   await seen(guest,0,'shotgun')
   assert.ok(await guest.isVisible('#waveSupply [data-pick="rifle"]:enabled'))
   if(rtc)assert.deepEqual(await guest.locator('#supplyRoster [data-picker] span').allTextContents(),['P1 Scout1','P2 Scout2'])
   await shot(guest,'supply')
   stage='one guest pick closes their tray and confirms both inventories'
   await pick(guest,'rifle')
   await guest.waitForSelector('#waveSupply',{state:'hidden'})
   for(const p of [host,guest]){
    await p.waitForFunction(()=>live.squad.every(m=>m.supplyWave===1&&m.supplyPicks.length===1))
    assert.equal(await p.isVisible('#waveSupply'),false)
    assert.deepEqual(await p.evaluate(()=>live.squad.map(m=>[
     m.supplyWave,m.supplyPicks,m.weapon,m.shells,m.rounds,m.ammo,m.flashbang
    ])),[[1,['shotgun'],'axe',6,0,7,0],[1,['rifle'],'axe',0,4,7,0]])
   }
   stage='supply sheets stay closed when combat begins'
   await Promise.all([host,guest].map(async p=>{
    await p.waitForFunction(()=>live.t>ZGame.WAVE_CALM)
    await p.waitForSelector('#waveSupply',{state:'hidden'})
    assert.equal(await p.locator('#waveSupply [data-pick]:visible').count(),0)
   }))
  }
  async function waveOvertime(host,guest){
   stage='WAVE 1 stays live after 30 seconds with one infected remaining'
   const finish=await host.evaluate(()=>{
    const [self,friend]=live.squad
    Object.assign(self,{x:.3,z:3.1,y:0,inv:60})
    Object.assign(friend,{x:.3,z:4.1,y:0,inv:60})
    live.fire=50
    live.enemies.length=0
    const last=live.spawn('walker',self.x+1.1,self.z)
    last.stun=60
    const end=live.waves.origin+ZGame.WAVE_SECONDS
    live.t=Math.max(live.t,end-1/60)
    return end
   })
   const overtime=async status=>Promise.all([host,guest].map(async page=>{
    await page.waitForFunction(([end,status])=>{
     const w=live.waves,patient=live.squad[1]
     if(live.t<end+1||w.remaining!==0)return false
     if(status==='enemy')return live.enemies.some(e=>!e.dead)
     return !live.enemies.some(e=>!e.dead)&&patient.down&&
      (status==='injecting'?patient.rescue>0:!patient.rescue)
    },[finish,status])
    assert.ok(await page.evaluate(()=>{
     const w=live.waves
     return w.number===1&&!w.quiet&&w.breakLeft===0&&w.cleared===0&&w.score===100*w.kills&&
      !ZGame.supplyWave(live)&&!document.querySelector('#objective.intermission')
    }),status+' must keep both screens in combat without a clear bonus')
    assert(await page.isHidden('#waveSupply'))
   }))
   await overtime('enemy')
   await shot(host,'wave-overtime')
   stage='a downed teammate still prevents the break after the last kill'
   await host.evaluate(()=>{
    Object.assign(live.squad[1],{hp:0,down:1,turn:ZGame.TURN_SECONDS,inv:0,lantern:false})
    live.action('grenade')
   })
   await overtime('down')
   await host.tap(vaccineFor(1)+':enabled')
   await overtime('injecting')
   stage='revival starts a full ten-second break and opens both WAVE 2 trays'
   await Promise.all([host,guest].map(async page=>{
    await page.waitForFunction(()=>live.squad[1].hp===35&&live.waves.breakLeft>0)
    await page.waitForSelector('#waveSupply [data-pick="wood"]:enabled')
    assert.ok(await page.evaluate(end=>{
     const w=live.waves
     return w.number===1&&w.cleared===1&&w.kills===1&&w.score===600&&w.quiet&&
      w.origin+ZGame.WAVE_SECONDS>=end+1+ZGame.REVIVE_SECONDS-1e-6&&
      ZGame.supplyWave(live)===2&&!!document.querySelector('#objective.intermission')
    },finish))
   }))
   const began=await host.evaluate(()=>live.waves.origin+ZGame.WAVE_SECONDS)
   await Promise.all([host,guest].map(async page=>{
    await page.waitForFunction(()=>live.waves.number===2,null,{timeout:45000})
    assert.ok(await page.evaluate(t=>live.t>=t+10-1e-6&&live.waves.cleared===1&&
     !live.waves.breakLeft&&live.waves.calm>0, began),'The next wave must wait ten seconds from the actual clear')
   }))
  }
  async function quickSignals(host,guest){
   stage='localized quick signals between two teammates'
   const button='#squadSignal',panel='#squadSignals',feed='#squadMessages'
   const inventory=()=>host.evaluate(()=>live.squad.map(m=>[m.weapon,m.ammo,m.grenade,m.kit,m.wood,m.lantern]))
   await host.evaluate(()=>{for(const m of live.squad)m.inv=90})
   const before=await inventory()
   // Both mock seats share a storage origin but render independently.
   await guest.selectOption('#language','en',{force:true})
   assert.deepEqual(await Promise.all(pages.map(p=>p.evaluate(()=>ZLang.code))),['ja','en'])
   await Promise.all(pages.map(p=>p.waitForSelector(button+':enabled')))
   await host.tap(button)
   await host.waitForSelector(panel)
   const choices=await host.locator(panel+' [data-signal]:visible').evaluateAll(nodes=>nodes.map(b=>b.dataset.signal).sort())
   assert.deepEqual(choices,['ammo','fire','help','ok','rally','thanks'])
   assert.equal(await host.locator(panel+' [data-signal] small:visible').count(),0)
   assert.equal(await host.locator(panel+' :is(input,textarea,[contenteditable])').count(),0)
   await shot(host,'signals')
   await host.tap('#squadSignalsClose')
   await host.waitForSelector(panel,{state:'hidden'})
   for(const p of pages)assert.equal(await p.locator(feed+' [data-signal]').count(),0)
   async function send(page,slot,kind,translations){
    stage='quick signal P'+(slot+1)+' '+kind
    if(page===guest)await page.keyboard.press('t')
    else await page.tap(button)
    await page.waitForSelector(panel)
    const t=await page.evaluate(()=>live.t)
    await page.waitForFunction(start=>live.t>start+.05,t)
    await page.tap(panel+' [data-signal="'+kind+'"]')
    await page.waitForSelector(panel,{state:'hidden'})
    assert(await page.isDisabled(button),'The sender must observe the cooldown')
    const message=feed+' [data-slot="'+slot+'"][data-signal="'+kind+'"]'
    await Promise.all(pages.map(async(p,i)=>{
     await p.waitForSelector(message,{timeout:6000})
     const results=await p.locator(message).evaluateAll(nodes=>nodes.map(el=>({
      text:el.textContent,passthrough:getComputedStyle(el).pointerEvents==='none',
      active:document.body.dataset.mode==='play'&&!document.querySelector('dialog[open]')
     })))
     assert.equal(results.length,1,'Only one echo per player')
     assert(results[0].text.includes('P'+(slot+1))&&results[0].text.includes(translations[i]),results[0].text)
     assert(results[0].active&&results[0].passthrough,'Feedback must not intercept gameplay')
     const pin=p.locator('#hud .signalPin',{hasText:'P'+(slot+1)})
     if(i===slot)assert.equal(await pin.count(),0,'Do not mark the sender on their own screen')
     else{
      await pin.waitFor({state:'visible',timeout:3500})
      assert.equal(await pin.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
     }
    }))
   }
   await send(host,0,'help',['助けて','Help!'])
   await send(guest,1,'thanks',['ありがとう','Thanks!'])
   await shot(host,'signals-echo')
   for(const p of pages)assert((await p.evaluate(()=>signalPackets.length))>0)
   stage='quick signals fade and controls unlock'
   await Promise.all(pages.map(async p=>{
    await p.waitForSelector(feed+' [data-signal],#hud .signalPin',{state:'detached',timeout:6500})
    await p.waitForSelector(button+':enabled')
   }))
   assert.deepEqual(await inventory(),before,'A signal tap must not use supplies or weapons')
  }
  async function cpuOrders(host){
   const guest=pages[1],panel='#squadOrders'
   const tile=i=>'#squadStrip > span.cpu[data-slot="'+i+'"]'
   const gates=await host.evaluate(()=>live.gates.length)
   assert.ok(gates===2||gates===3)
   // Record player actions only. CPU decisions go through the host simulation.
   await Promise.all(pages.map(p=>p.evaluate(()=>{
    const act=live.action
    window.leakedActions=[]
    live.action=(key,...args)=>{
     if(key!=='order')leakedActions.push(key)
     return act(key,...args)
    }
   })))
   async function open(page,slot,gate=null){
    await page.tap(tile(slot))
    await page.waitForSelector(panel)
    assert.equal(await page.getAttribute(panel+' [data-target="'+slot+'"]','aria-pressed'),'true')
    assert.equal(await page.locator(panel+' [data-order]:visible').count(),4)
    assert.deepEqual(await page.locator(panel+' button[data-gate]:visible').allTextContents(),[...'ABC'].slice(0,gates))
    assert.equal(await page.isVisible('#squadDuties'),gate==null)
    assert.equal(await page.isVisible('#squadGateDuty'),gate!=null)
    if(gate==null){
     assert.equal(await page.locator(panel+' [data-duty]:visible').count(),3)
     assert.equal(await page.locator(panel+' [data-duty][aria-pressed=true]').count(),1)
     assert.equal(await page.locator(panel+' button[data-gate][aria-pressed=true]').count(),0)
    }else{
     assert.equal(await page.getAttribute(panel+' button[data-gate="'+gate+'"]','aria-pressed'),'true')
     assert.equal(await page.getAttribute(panel+' [data-order="guard"]','aria-pressed'),'false')
     assert.match(await page.innerText('#squadGateDuty'),/補強/)
    }
    assert(await page.evaluate(()=>{
     const el=document.querySelector('#squadOrders'),r=el.getBoundingClientRect()
     const clear=[...el.querySelectorAll('button:not([hidden])')].every(b=>{
      const {x,y,width,height}=b.getBoundingClientRect()
      return height>=44&&b.scrollWidth<=b.clientWidth+1&&b.scrollHeight<=b.clientHeight+1&&
       b.contains(document.elementFromPoint(x+width/2,y+height/2))
     })
     return clear&&r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&
      el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1
    }),'The CPU menu should fit the phone viewport')
   }
   async function post(page,gate,target){
    stage='CPU entrance '+('ABC'[gate])+' from '+(page===host?'host':'guest')
    await page.tap(panel+' button[data-gate="'+gate+'"]')
    await page.waitForSelector(panel,{state:'hidden'})
    await Promise.all(pages.map(p=>p.waitForFunction(([gate,target,issuer])=>live.squad.every(m=>{
     if(!m.cpu)return m.gate==null
     const el=document.querySelector('#squadStrip > span.cpu[data-slot="'+m.slot+'"]')
     if(target!==-1&&m.slot!==target)return m.gate==null&&el&&!el.hasAttribute('data-gate')
     return m.gate===gate&&m.order==='guard'&&m.duty==='barricade'&&m.commander===issuer&&
      el?.dataset.gate===String(gate)&&el.dataset.duty==='barricade'&&
      el.querySelector('.squadGateBadge')?.dataset.letter==='ABC'[gate]
    }),[gate,target,pages.indexOf(page)])))
   }
   const selected=(p,key)=>p.getAttribute(panel+' [data-duty="'+key+'"]','aria-pressed')
   async function duty(page,key,expected){
    stage='CPU break task: '+key+' from '+(page===host?'host':'guest')
    const before=await host.evaluate(()=>live.squad.map(m=>[m.order,m.commander]))
    await page.tap(panel+' [data-duty="'+key+'"]')
    await page.waitForSelector(panel,{state:'hidden'})
    await Promise.all(pages.map(p=>p.waitForFunction(assignments=>live.squad.every(m=>{
     if(!m.cpu)return !m.duty||m.duty==='none'
     const el=document.querySelector('#squadStrip > span.cpu[data-slot="'+m.slot+'"]')
     const duty=assignments[m.slot]||'none'
     return m.duty===duty&&el?.dataset.duty===duty&&el.getAttribute('aria-label').includes('休憩中の作業')
    }),expected)))
    for(const p of pages)assert.deepEqual(await p.evaluate(()=>live.squad.map(m=>[m.order,m.commander])),before,
     'A break task must preserve the combat order and its issuer')
   }
   async function issue(page,key,expected){
    stage='CPU order: '+key+' from '+(page===host?'host':'guest')
    await page.tap(panel+' [data-order="'+key+'"]')
    await page.waitForSelector(panel,{state:'hidden'})
    // Check both the authoritative world and the displayed order on every screen.
    await Promise.all(pages.map(p=>p.waitForFunction(([orders,issuer])=>live.squad.every(m=>{
     if(!m.cpu)return !m.order||m.order==='auto'
     const el=document.querySelector('#squadStrip > span.cpu[data-slot="'+m.slot+'"]')
     const order=orders[m.slot]||'auto'
     if(!el||m.gate!=null||el.hasAttribute('data-gate')||(m.order||'auto')!==order||el.dataset.order!==order)return false
     if(order==='auto')return m.commander==null&&el.dataset.commander===''
     return m.commander===issuer&&el.dataset.commander===String(issuer)&&el.getAttribute('aria-label').includes('P'+(issuer+1))
    }),[expected,pages.indexOf(page)])))
   }
   if(!guest){
    stage='CPU order menu, portrait and landscape'
    await open(host,1)
    await host.tap('#squadOrdersClose')
    await host.waitForSelector(panel,{state:'hidden'})
    await open(host,1)
    await shot(host,'cpu-orders')
    await issue(host,'follow',{1:'follow'})
    await open(host,1)
    assert.equal(await selected(host,'dutyOff'),'true')
    await duty(host,'trap',{1:'trap'})
    await open(host,1)
    assert.equal(await selected(host,'trap'),'true')
    await host.tap(panel+' [data-target="-1"]')
    assert.equal(await selected(host,'trap'),'mixed')
    await duty(host,'barricade',{1:'barricade',2:'barricade',3:'barricade'})
    await open(host,3)
    assert.equal(await selected(host,'barricade'),'true')
    await issue(host,'gather',{1:'follow',3:'gather'})
    await host.setViewportSize({width:568,height:320})
    await open(host,3)
    assert.equal(await selected(host,'barricade'),'true','Combat orders preserve the assigned break task')
    await shot(host,'cpu-break-orders')
    await host.tap(panel+' [data-target="-1"]')
    await duty(host,'dutyOff',{})
    await host.setViewportSize({width:844,height:390})
    await open(host,2)
    await host.tap(panel+' [data-target="-1"]')
    await issue(host,'guard',{1:'guard',2:'guard',3:'guard'})
    await host.setViewportSize({width:390,height:844})
    await open(host,3)
    await host.tap(panel+' [data-target="-1"]')
    await issue(host,'auto',{})
    await host.keyboard.press('c')
    await host.waitForSelector(panel)
    await host.keyboard.press('Escape')
    await host.waitForSelector(panel,{state:'hidden'})
   }else{
    await open(guest,2)
    await issue(guest,'follow',{2:'follow'})
    await open(host,2)
    await duty(host,'trap',{2:'trap'})
    await open(guest,2)
    assert.equal(await selected(guest,'trap'),'true')
    await duty(guest,'barricade',{2:'barricade'})
    await open(host,2)
    await issue(host,'guard',{2:'guard'})
    await open(guest,2)
    assert.equal(await selected(guest,'barricade'),'true')
    await duty(guest,'dutyOff',{})
   }
   stage='CPU entrance assignments, automatic upkeep and return to camp'
   const sender=guest||host
   if(!guest)await host.setViewportSize({width:320,height:568})
   await open(sender,2)
   await post(sender,0,2)
   await open(host,2,0)
   await shot(host,guest?'cpu-post-host':'cpu-post')
   await host.tap(panel+' [data-target="-1"]')
   assert.equal(await host.getAttribute(panel+' button[data-gate="0"]','aria-pressed'),'mixed')
   await post(host,gates-1,-1)
   if(!guest)await host.setViewportSize({width:568,height:320})
   await open(sender,2,gates-1)
   await sender.tap(panel+' [data-target="-1"]')
   assert.equal(await sender.getAttribute(panel+' button[data-gate="'+(gates-1)+'"]','aria-pressed'),'true')
   await issue(sender,'guard',guest?{2:'guard',3:'guard'}:{1:'guard',2:'guard',3:'guard'})
   if(!guest)await host.setViewportSize({width:390,height:844})
   for(const p of pages){
    assert.ok(await p.evaluate(()=>live.squad.every(m=>!m.cpu||m.duty==='none')))
    assert.deepEqual(await p.evaluate(()=>leakedActions),[],'Order input must not activate other controls')
   }
  }
  async function cpuMatch(host){
   const humans=pages.length
   stage='CPU squad: '+humans+' human(s)'
   await host.tap(humans===1?'#squadCpu':'#squadFill')
   if(humans===1)await host.tap('#squadCpuLocal')
   await inGame(4)
   await cpuSupplies(pages,1)
   if(humans===2)await shot(pages[1],'cpu-supplies-guest')
   await Promise.all(pages.map(p=>p.waitForSelector('#squadSignal:enabled')))
   await Promise.all(pages.map(p=>p.waitForFunction(n=>live.t>0&&
    live.squad.every(m=>m.slot<n?!m.cpu:m.cpu===true)&&
    document.querySelectorAll('#squadStrip > span.cpu[aria-label*="CPU"]').length===4-n,humans)))
   stage='CPU movement and combat'
   await host.waitForFunction(()=>!live.waves.quiet)
   // Only the host places the target. Leave all players idle and verify that
   // the simulated teammates move and score on every connected screen.
   const positions=await host.evaluate(()=>{
    live.enemies.length=0
    for(const m of live.squad)m.inv=120
    const bots=live.squad.filter(m=>m.cpu),m=bots[0]
    Object.assign(live.spawn('walker',m.x,m.z+2.2),{hp:1,cool:15})
    return bots.map(({slot,x,z})=>({slot,x,z}))
   })
   await Promise.all(pages.map(p=>p.waitForFunction(spots=>
    live.squad.some(m=>m.cpu&&m.kills>0)&&spots.some(o=>ZGame.dist(o,live.squad.find(m=>m.slot===o.slot))>.4),positions)))
   await shot(pages.at(-1),humans===1?'cpu':'cpu-guest')
   await cpuOrders(host)
   stage='dedicated CPU ranking'
   const completed=humans+1
   await wipe(host,completed)
   const results=await Promise.all(pages.map(async p=>{
    await p.waitForSelector('body[data-mode=squadEnd] #squadRanking')
    assert.equal(await p.locator('#squadTallies > li.cpu').count(),4-humans)
    assert.match(await p.innerText('#squadRanking'),/CPU/)
    const {row,host:owner}=await p.evaluate(()=>teamResult)
    assert.equal(owner,p===host)
    assert.deepEqual(await p.evaluate(()=>[live.result,endCount,rankCalls,live.kills]),
     ['lose',p===host?humans:1,0,row.kills])
    assert.equal(row.size,4)
    assert.equal(row.cpu,4-humans)
    // Only the uploader retains the roster. Both sides read it from the board.
    assert.deepEqual(row.players,owner?scouts(humans):undefined)
    assert.equal(row.waves,completed)
    assert.equal(row.score,500*row.waves+100*row.kills)
    return row
   }))
   for(const row of results)assert.deepEqual({...row,players:undefined},{...results[0],players:undefined})
   if(!rtc)assert.deepEqual(await host.evaluate(()=>{
    const {id}=teamResult.row
    return [JSON.parse(localStorage.getItem('yaeiwithz.v1.cpuwave.'+id))?.pending,localStorage.getItem('yaeiwithz.v1.teamwave.'+id)]
   }),[true,null])
   await shot(host,'cpu-result')
   await verifyResult(host,pages[1])
   for(const p of pages.slice().reverse()){
    await p.tap('#squadHome')
    await p.waitForSelector('body[data-mode=intro] #squadOpen')
   }
  }
  async function wipe(host,completed){
   // Jump only on the host. Observe the boundary on every device before
   // wiping the team so a stale snapshot cannot pass as a fresh result.
   await host.evaluate(n=>{
    live.enemies.length=0
    // The next tick crosses the boundary without spawning a skipped rush.
    live.t=live.waves.origin+(n-1)*ZGame.WAVE_CYCLE+ZGame.WAVE_SECONDS-1/60
   },completed)
   await Promise.all(pages.map(p=>p.waitForFunction(n=>live.waves?.cleared===n&&live.waves.number===n&&live.waves.breakLeft>0&&
    document.querySelector('#objective.intermission:not(.surge)')&&document.querySelector('#waveTitle').hidden&&
    live.waves.score===500*n+100*live.waves.kills&&!live.result&&document.body.dataset.mode==='play',completed)))
   await host.evaluate(()=>{
    live.enemies.length=0
    for(const m of live.squad)Object.assign(m,{hp:0,down:1})
   })
   for(const p of pages){
    await p.waitForSelector('body[data-mode=squadEnd] #squadHome')
    const {row}=await p.evaluate(()=>teamResult)
    assert.equal(row.waves,completed)
    assert.equal(row.score,completed*500+row.kills*100)
    assert.deepEqual(await p.locator('#squadResult > div > b').allTextContents(),
     [row.score.toLocaleString('ja-JP')+' PT',String(completed),String(row.kills)])
   }
  }
  async function endless(host,peak=pages.length){
   stage='still night after the solo rescue time'
   const tallies=await host.evaluate(()=>{
    live.fire=40;live.enemies.length=0;live.t=live.waves.origin+6*ZGame.WAVE_CYCLE+1
    const spots=[[.3,3.1],[-.9,4.1],[-2.4,4.1],[-3.55,3.1]]
    for(const m of live.squad)if(m.hp>0)Object.assign(m,{x:spots[m.slot][0],z:spots[m.slot][1],y:0})
    return live.squad.map(m=>m.kills)
   })
   const kills=tallies.reduce((a,b)=>a+b,0)
   await Promise.all(pages.map(p=>p.waitForFunction(()=>live.t>181&&live.night===1&&live.waves.cleared===6&&
    !live.result&&!endCount&&document.body.dataset.mode==='play')))
   if(!dropin){
    stage='co-op Howler charge, visual tell and flash interrupt'
    await host.waitForFunction(()=>!live.waves.quiet)
    await host.evaluate(()=>{
     live.enemies.length=0
     Object.assign(live.p,{x:2.1,z:5.2,flashbang:1,lantern:true,oil:50,cool:0})
     live.holdForShot=true
     live.spawn('howler',2.45,2.65).fixture=true
    })
    await Promise.all(pages.map(p=>p.waitForFunction(()=>
     live.enemies.some(e=>e.howler&&e.howl>0&&e.howl<2.1)&&document.querySelector('#goal').offsetWidth>0&&
     /咆哮まで [12]秒/.test(document.querySelector('#goal').textContent))))
    await shot(host,'howler')
    await host.evaluate(()=>{live.holdForShot=false;live.action('flashbang')})
    await Promise.all(pages.map(p=>p.waitForFunction(()=>
     live.enemies.some(e=>e.howler&&!e.howl&&e.blind>0)&&!document.querySelector('#goal').textContent.includes('咆哮まで'))))
    // Keep real sync and animations. Freeze only the hostile timer for
    // the screenshot so the same telegraph is visible on software GPUs.
    for(const kind of ['spitter','charger','guard','hound']){
     stage='team encounter: '+kind
     await host.evaluate(kind=>{
      live.enemies.length=0;live.holdForShot=true
      Object.assign(live.p,{x:2.1,z:5.2,a:Math.PI,lantern:true,oil:50,flashCd:0})
      const e=live.spawn(kind,2.45,2.65)
      if(kind==='guard')e.cool=8
      if(kind==='hound'){
       live.spawn(kind,1.22,2.98)
       live.spawn(kind,3.67,3.48)
       for(let i=3;i<live.squad.length+2;i++)live.spawn(kind,1.5*(i-3)+.1,1.2)
       for(const enemy of live.enemies)enemy.cool=8
      }
      for(const enemy of live.enemies)enemy.fixture=true
     },kind)
     await Promise.all(pages.map(p=>p.waitForFunction(kind=>{
      const pack=live.enemies.filter(e=>e.elite===kind)
      if(kind==='hound')return pack.length===live.squad.length+2
      return pack.length===1&&(kind==='guard'||pack[0].cast>0&&pack[0].cast<1.4)
     },kind)))
     await host.waitForTimeout(330)
     await shot(host,kind)
    }
    stage='team barricade'
    await host.evaluate(()=>{
     live.holdForShot=false;live.enemies.length=0
     Object.assign(live.p,{x:1.8,z:5.65,a:Math.PI,wood:4,cool:0,work:0})
    })
    await host.keyboard.down('v')
    try{
     await Promise.all(pages.map(p=>p.waitForFunction(()=>live.traps.some(b=>b.kind==='barricade'&&b.hp===ZGame.BARRICADE_HP),null,{timeout:8500})))
     await shot(host,'barricade')
     stage='hold to reinforce the same barricade'
     await Promise.all(pages.map(p=>p.waitForFunction(()=>live.traps.some(b=>b.kind==='barricade'&&b.reinforcements>=1&&b.max===100+60*b.reinforcements),null,{timeout:10000})))
     await shot(host,'upgrade')
     await Promise.all(pages.map(p=>p.waitForFunction(()=>live.traps.length===1&&live.traps[0].max===280&&
      live.traps[0].hp===280&&live.squad[0].wood===0&&!live.squad[0].holding,null,{timeout:15000})))
     await shot(host,'reinforced')
    }finally{await host.keyboard.up('v')}
   }
   stage='survive ten minutes, then lose as a team'
   await wipe(host,20)
   const results=await Promise.all(pages.map(p=>p.evaluate(()=>teamResult)))
   assert.equal(results.filter(r=>r.host).length,1)
   for(const {row,host:owner} of results){
    assert.deepEqual({...row,players:undefined},{...results[0].row,players:undefined})
    assert.equal(row.size,peak)
    assert.deepEqual(row.players,owner?scouts(peak):undefined)
    assert.equal(row.kills,kills)
   }
   for(const p of pages)assert.deepEqual(await p.locator('#squadTallies .squadKills').allTextContents(),tallies.map(String))
  }
  async function checkPeers(expected){
   if(!rtc)return
   const counts=await Promise.all(pages.map(p=>p.evaluate(()=>[invalidRtc,rtcCount,relayRequests])))
   assert.deepEqual(counts,expected.map(n=>[0,n,relayTest?n:0]),'Unexpected transport, peer count or authorized TURN requests')
   if(relayTest&&expected[0])assert(relay.relayed>0,'No packets reached the local TURN server')
  }
  const member=(id,predicate)=>Promise.all(pages.map(p=>p.waitForFunction(([id,check])=>{
   const m=live.squad.find(m=>m.slot===id)
   if(!m)return false
   if(check==='lit')return m.lantern&&m.oil>0
   if(check==='swing')return m.swing>0
   if(check==='idle')return !m.swing&&!m.cool
  },[id,predicate])))
  async function touchControls(host,guest){
   const cdp=wk?null:await guest.context().newCDPSession(guest)
   const send=(type,...touchPoints)=>cdp?cdp.send('Input.dispatchTouchEvent',{type,touchPoints}):
    guest.evaluate(([type,point])=>{
     // The WebKit port does not expose a CDP touch dispatcher.
     const t=type==='touchStart'?{target:document.elementFromPoint(point.x,point.y),identifier:point.id}:window.contact
     if(point)Object.assign(t,{clientX:point.x,clientY:point.y})
     window.contact=point?t:null
     const touches=point?[t]:[]
     t.target.dispatchEvent(Object.assign(new Event(type.toLowerCase(),{bubbles:true,cancelable:true}),
      {touches,changedTouches:[t],targetTouches:touches}))
    },[type,touchPoints[0]])
   const center=selector=>guest.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect()
    return {x:r.x+r.width/2,y:r.y+r.height/2,id:0}
   })
   try{
    stage='guest touch movement'
    const z=await host.evaluate(()=>live.squad[1].z)
    const stick=await center('#stick')
    await send('touchStart',stick)
    try{
     await send('touchMove',{...stick,y:stick.y+42})
     await Promise.all(pages.map(p=>p.waitForFunction(z=>live.squad[1].z>z+.4,z)))
    }finally{await send('touchEnd')}
    stage='guest touch attack'
    // Hold through a host tick and a guest snapshot, even on software rendering.
    await send('touchStart',await center('#fight [data-act=attack]'))
    try{await member(1,'swing')}finally{await send('touchEnd')}
   }finally{await cdp?.detach()}
  }
  if(dropin){
   stage='default solo'
   const host=await open(0),guest=await open(1),third=size>2?await open(2):null
   for(const page of pages){
    assert.equal(await page.getAttribute('#squadAllow','aria-pressed'),'false')
    assert.deepEqual(await page.evaluate(()=>[opens,rtcCount]),[[],0])
   }
   async function leaveSolo(page){
    await page.waitForFunction(()=>document.body.dataset.mode==='play'&&window.live?.t>0&&!live.squad)
    assert.equal(await page.evaluate(()=>live.p.vaccine),0)
    assert.deepEqual(await page.evaluate(()=>[opens,rtcCount]),[[],0])
    await page.tap('#pause')
    await page.tap('#back')
    await page.waitForSelector('body[data-mode=intro] #start:enabled')
   }
   await guest.tap('#start')
   await leaveSolo(guest)
   stage='host opt-in'
   await host.tap('#squadAllow')
   assert.equal(await host.getAttribute('#squadAllow','aria-pressed'),'true')
   await host.tap('#start')
   await host.waitForSelector('#squadOffer')
   assert.deepEqual(await host.evaluate(()=>[opens,rtcCount]),[[],0])
   await shot(host,'dropin-consent')
   await host.tap('#squadSolo')
   await host.waitForSelector('body[data-mode=play] #squadDrop[data-state=open]')
   assert.deepEqual(await host.evaluate(()=>opens),['dropin'])
   // Leave time, fire and pickups under the real tick. Isolate unexpected
   // bites while other devices are still loading and answering the offer.
   const log=await host.evaluate(()=>{
    const tick=live.tick
    live.tick=(...args)=>{live.enemies=live.enemies.filter(e=>e.fixture||e.feralLeft!=null);return tick(...args)}
    const item=live.items.find(i=>i.kind==='log')
    Object.assign(live.p,{x:item.x,z:item.z,y:item.y})
    live.fire=26
    return {id:item.id,wood:live.p.wood}
   })
   await host.waitForFunction(id=>live.near?.id===id,log.id)
   await host.tap('#interact')
   await host.waitForFunction(log=>live.p.wood===log.wood+1&&!live.items.some(i=>i.id===log.id)&&!live.p.work,log)
   await host.evaluate(()=>Object.assign(live.p,{x:.3,z:3.1,y:0}))
   stage='decline a live game'
   await guest.waitForFunction(()=>document.querySelector('#squadWaiting')?.textContent==='待機中 1人')
   await shot(guest,'waiting')
   await guest.tap('#start')
   await guest.waitForSelector('#squadDropJoin')
   assert.deepEqual(await guest.evaluate(()=>[opens,rtcCount]),[[],0])
   await shot(guest,'dropin-offer')
   await guest.tap('#squadSolo')
   await leaveSolo(guest)
   assert(await host.evaluate(()=>!live.squad||live.squad.length===1))
   stage='join a running solo game'
   const snapshot=()=>host.evaluate(()=>({t:live.t,fire:live.fire,wood:live.p.wood}))
   async function joinRunning(page,n){
    const before=await snapshot()
    if(n===3){
     await page.waitForFunction(()=>document.querySelector('#squadWaiting')?.textContent==='待機中 2人')
     await page.tap('#squadOpen')
     assert.equal(await page.innerText('#squadJoin'),'合流する')
     await page.tap('#squadJoin')
    }else{
     await page.tap('#start')
     await page.waitForSelector('#squadDropJoin')
     assert.deepEqual(await page.evaluate(()=>[opens,rtcCount]),[[],0])
     await page.tap('#squadDropJoin')
    }
    await inGame(n)
    await Promise.all(pages.slice(0,n).map(p=>p.waitForFunction(({before,log})=>
     live.t>before.t&&Math.abs(live.fire-Math.max(0,before.fire+before.t-live.t))<.05&&
     live.squad[0].wood===before.wood&&!live.items.some(i=>i.id===log.id),{before,log})))
    assert(await page.evaluate(()=>rtcCount>0))
   }
   await joinRunning(guest,2)
   stage='shared fire'
   await host.waitForFunction(()=>live.near===live.fireplace)
   const before=await snapshot()
   await host.tap('#interact')
   await Promise.all([host,guest].map(p=>p.waitForFunction(before=>
    live.fire>before.fire+20&&live.squad[0].wood===before.wood-1,before)))
   await shot(guest,'dropin-joined')
   if(third){
    stage='third late arrival'
    await joinRunning(third,3)
    await shot(third,'dropin-third')
   }
   await checkPeers(third?[2,1,1]:[1,1])
   stage='close recruitment without kicking players'
   await host.tap('#squadLeave')
   await host.tap('#squadLock')
   await inGame(pages.length)
   stage='movement after drop-in'
   const z=await host.evaluate(()=>live.squad[1].z)
   await guest.keyboard.down('s')
   try{
    await Promise.all(pages.map(p=>p.waitForFunction(z=>live.squad[1].z>z+.4,z)))
   }finally{await guest.keyboard.up('s')}
   const peak=pages.length
   if(third){
    stage='a lethal bite and personal exit do not stop other players'
    await host.waitForFunction(()=>!live.waves.quiet)
    await host.evaluate(()=>{
     const m=live.squad[2]
     Object.assign(m,{x:0,y:0,z:7,a:0,inv:0,vaccine:0})
     const e=live.spawn('walker',0,7.95)
     Object.assign(e,{fixture:true,windup:.08,victim:2,a:Math.PI})
    })
    await third.waitForSelector('body.squadShot #squadDeadLeave')
    assert(await third.evaluate(()=>live.squad[2].biterId!=null&&live.p.slot!==2))
    await third.waitForFunction(()=>getComputedStyle(document.querySelector('#world')).filter.includes('grayscale(1)'))
    assert(!await guest.evaluate(()=>document.body.classList.contains('squadLoss')))
    await host.evaluate(()=>{live.enemies=live.enemies.filter(e=>!e.fixture);live.squad[2].turn=.08})
    await third.waitForSelector('#squadWatch.feral')
    const id=await host.evaluate(()=>{
     const z=live.enemies.find(e=>e.feralSlot===2)
     z.stun=30
     return z.id
    })
    await third.tap('#squadDeadLeave')
    await third.waitForSelector('#squadExit')
    assert(await third.isHidden('#squadConfirm p'))
    await third.tap('#squadExit')
    await third.waitForSelector('body[data-mode=intro]:not(.squadLoss) #squadOpen')
    pages.pop()
    await Promise.all(pages.map(p=>p.waitForFunction(id=>live.squad.length===2&&live.enemies.some(e=>e.id===id&&e.feralSlot==null),id)))
    const before=await host.evaluate(id=>{
     live.enemies.find(e=>e.id===id).feralLeft=.16
     return live.t
    },id)
    await Promise.all(pages.map(p=>p.waitForFunction(([id,t])=>!live.result&&live.t>t+.2&&!live.enemies.some(e=>e.id===id),[id,before])))
   }
   await endless(host,peak)
   stage='drop-in waves without solo score'
   for(const p of pages){
    assert.equal(await p.innerText('#squadTitle'),'全滅')
    assert.deepEqual(await p.evaluate(()=>[endCount,rankCalls,localStorage.getItem('yaeiwithz.v2.best')]),[1,0,null])
   }
   await verifyResult(host,guest)
   for(const p of pages.slice().reverse())await p.tap('#squadHome')
   assert(traffic.every(count=>count()>0))
   assert.deepEqual(errors,[])
   console.log('Edge OK: local WebRTC, opt-in off by default, solo decline, join in progress ×'+(peak-1)+', personal exit, clock, loot, fire, movement, shared wave score and no solo ranking')
   return
  }
  const host=await open(0)
  if(waves){
   async function cpuWhileWaiting(page,roomCount,publicMatch=false){
    if(publicMatch){
     assert.equal(await page.locator('#squadTrainSolo').count(),0)
     await page.tap('#squadCpu')
     await page.waitForSelector('#squadCpuOptions')
     await page.tap('#squadCpuBack')
     assert.deepEqual(await page.evaluate(()=>opens),[])
     await page.tap('#squadCpu')
     stage='CPU session starts while public matchmaking is pending'
     await page.evaluate(()=>{
      // Hold just the first public connection. The normal room transport,
      // roster and private invitations below still run end to end.
      const open=ZCoopNet.open
      const gate=window.publicGate={roomFrames:0,opened:false}
      const observe=()=>{
       if(document.querySelector('#squadLobby[open] #squadRoom:not([hidden])'))gate.roomFrames++
       gate.frame=requestAnimationFrame(observe)
      }
      observe()
      ZCoopNet.open=async options=>{
       if(options.mode!=='public')return open(options)
       ZCoopNet.open=open
       await new Promise(resolve=>{gate.release=resolve})
       const connection=await open(options)
       gate.opened=true
       return connection
      }
     })
     await page.tap('#squadCpuWait:enabled')
     await page.waitForFunction(()=>publicGate.roomFrames>0||publicGate.release&&window.live?.waves&&
      live.squad.filter(m=>m.cpu).length===3&&document.body.dataset.mode==='play'&&
      (live.prepLeft>0&&live.prepLeft<ZGame.PREP_SECONDS-.2||live.t>0))
     assert.equal(await page.evaluate(()=>publicGate.roomFrames),0,'Public matchmaking replaced CPU play with the waiting room')
     assert.ok(await page.isHidden('#squadLobby'))
     assert.ok(await page.isVisible('#hud'))
     assert.equal(await page.evaluate(()=>publicGate.opened),false)
     await cpuSupplies([page],1)
     await page.evaluate(()=>{publicGate.run=live;publicGate.release()})
     stage='online roster appears without interrupting CPU play'
     await page.waitForFunction(()=>publicGate.opened&&document.querySelector('#waveBack b')?.textContent==='1/4')
     assert.deepEqual(await page.evaluate(()=>{
      cancelAnimationFrame(publicGate.frame)
      return [publicGate.roomFrames,publicGate.run===live,document.body.dataset.mode]
     }),[0,true,'play'])
     assert.ok(await page.isHidden('#squadLobby'))
    }else{
     await page.tap('#squadTrain')
     await cpuSupplies([page],1)
    }
    await page.waitForFunction(()=>window.live?.waves&&live.t>0&&live.p.slot===0&&
     live.squad.filter(m=>m.cpu).length===3&&document.body.dataset.mode==='play')
    await starterVaccine(page)
    await page.waitForSelector('#squadSignal:enabled')
    if(roomCount)assert.equal(await page.innerText('#waveBack b'),roomCount+'/4')
    await page.evaluate(()=>{
     // Cross one real boundary and make inventory carry-over detectable.
     for(const m of live.squad)m.inv=120
     live.p.wood=55
     live.enemies.length=0
     live.t=live.waves.origin+ZGame.WAVE_SECONDS-1/60
    })
    await page.waitForFunction(()=>live.waves.cleared===1&&live.waves.breakLeft>0)
    await cpuSupplies([page],2)
    assert.equal(await page.innerText('#clock'),'休憩')
    assert.equal(await page.isVisible('#waveTitle'),false)
    if(publicMatch){
     assert.deepEqual(await page.evaluate(()=>opens),['public'])
     stage='WAVE 2 break reopens supply choices only for the upcoming wave'
     await page.tap('#waveSupply [data-pick="wood"]:enabled')
     await page.waitForFunction(()=>live.p.supplyWave===2&&live.p.supplyPicks[0]==='wood')
     await page.evaluate(()=>live.t=live.waves.origin+ZGame.WAVE_CYCLE-.05)
     await page.waitForSelector('#waveTitle')
     assert.equal(await page.innerText('#clock'),'WAVE 2')
     assert.equal(await page.isVisible('#waveSupply'),false,'Break and calm share a single pack')
     await page.evaluate(()=>live.t=live.waves.origin+ZGame.WAVE_CYCLE+ZGame.WAVE_CALM)
     await page.waitForSelector('#waveSupply',{state:'hidden'})
     assert.deepEqual(await page.evaluate(()=>{
      live.action('supply',{wave:2,kind:'grenade'})
      return live.p.supplyPicks
     }),['wood'],'A second choice cannot change the selected pack')
    }
   }
   async function checkWave(page,count){
    assert.deepEqual(await page.evaluate(()=>[waveRecords.length,rankCalls,endCount,!!window.teamResult]),[count,0,0,false])
    const row=await page.evaluate(()=>waveRecords.at(-1))
    assert.deepEqual(row.players,['Scout'+(pages.indexOf(page)+1)])
    assert.ok(row.waves>=1)
    assert.equal(row.score,row.waves*500+row.kills*100)
    await page.waitForFunction(([id,online])=>
     JSON.parse(localStorage.getItem('yaeiwithz.v1.cpuwave.'+id))?.pending===!online,[row.id,rtc])
    if(rtc){
     const r=await fetch(emulator+'/zCpuWaveScores/'+row.id)
     assert.equal(r.status,200)
     const {fields}=await r.json()
     for(const k of ['waves','score','kills','size','cpu'])assert.equal(Number(fields[k].integerValue),row[k])
     assert.deepEqual(fields.players?.arrayValue?.values?.map(v=>v.stringValue),row.players)
     for(const collection of ['zTeamWaveScores','zWaveScores'])
      assert.equal((await fetch(emulator+'/'+collection+'/'+row.id)).status,404)
    }
    return row
   }
   stage='CPU play with public matchmaking and a 10s intermission'
   assert.equal(await host.innerText('#squadOpen b'),'co-op')
   await host.tap('#squadOpen')
   await cpuWhileWaiting(host,1,true)
   await host.evaluate(()=>{for(const m of live.squad)Object.assign(m,{hp:0,down:1})})
   await host.waitForSelector('#waveResult')
   const first=await checkWave(host,1)
   assert.equal(await host.innerText('#waveCleared'),String(first.waves))
   assert.equal(await host.innerText('#waveKills'),String(first.kills))
   assert.ok(await host.isVisible('#waveRoom'))
   await shot(host,'wave-result')
   if(rtc){
    await host.tap('#waveRank')
    await host.waitForSelector('#teamCpuTab[aria-pressed=true]')
    await host.waitForSelector('.teamRow.mine')
    await shot(host,'wave-ranking')
    await host.tap('#teamClose')
   }
   await host.tap('#waveRoom')
   await host.waitForSelector('#squadRoster')
   await host.tap('#squadBack')
   await host.waitForSelector('body[data-mode=intro] #squadOpen')
   stage='host training with private room open'
   await host.tap('#squadOpen')
   await host.tap('#squadHost')
   await host.tap('#squadCopy')
   const invite=await host.inputValue('#squadLink')
   await cpuWhileWaiting(host,1)
   await host.tap('#waveBack')
   await host.tap('#waveStay')
   assert.ok(await host.isHidden('#squadLobby'))
   await checkPeers([0])
   stage='guest joins during local training'
   const guest=await open(1,invite)
   await guest.tap('#squadJoin')
   await guest.waitForSelector('#squadTrain')
   await host.waitForFunction(()=>document.querySelector('#waveBack b')?.textContent==='2/4')
   assert.equal(await guest.locator('#squadRoster .occupied').count(),2)
   assert.equal(await host.evaluate(()=>live.squad.filter(m=>m.cpu).length),3)
   stage='local CPU training signals must never reach waiting peers'
   await host.tap('#squadSignal:enabled')
   await host.tap('#squadSignals [data-signal=thanks]')
   await host.waitForSelector('#squadMessages [data-slot="0"][data-signal=thanks]')
   assert.equal(await guest.locator('#squadMessages [data-signal]').count(),0)
   await shot(host,'wave-wait')
   await cpuWhileWaiting(guest,2)
   for(const page of pages)assert.deepEqual(await page.evaluate(()=>signalPackets),[])
   await checkPeers([1,1])
   stage='return without closing room'
   await host.tap('#waveBack')
   await host.tap('#waveStop')
   await host.waitForSelector('#squadStart:enabled')
   assert.ok(await host.isVisible('#waveSummary'))
   assert.equal(await host.locator('#squadRoster .occupied').count(),2)
   const hostWave=await checkWave(host,2)
   assert.notEqual(first.id,hostWave.id)
   await shot(host,'wave-room')
   stage='host starts a fresh wave match while the guest is still training'
   await start(host,2)
   await waveSupply(host,guest)
   const guestWave=await checkWave(guest,1)
   assert.notEqual(hostWave.id,guestWave.id)
   for(const p of pages){
    await p.waitForFunction(()=>live.t>0&&live.waves?.number===1&&live.squad.every(m=>!m.cpu))
    assert.ok(await p.evaluate(()=>live.t<20&&live.squad.every(m=>m.wood===1)&&live.waves.cleared===0&&live.waves.score===0))
    assert.ok(await p.isHidden('#waveBack'))
    assert.ok(await p.isHidden('#squadLobby'))
   }
   await quickSignals(host,guest)
   await waveOvertime(host,guest)
   await checkPeers([1,1])
   assert.deepEqual(errors,[])
   console.log(wk?'WebKit OK:':'Edge OK:','CPU starts before public room, no lobby flash, live 1/4, break, invite, guest joins, lobby return, CPU scores, fresh wave match, one pick per player and independent tray dismissal, bilingual quick signals, overtime through last kill and revival, full break')
   return
  }
  if(cpu){
   stage='local CPU team and voluntary exit'
   await host.tap('#squadOpen')
   assert.match(await host.innerText('#squadCpu'),/CPUと協力/)
   await host.tap('#squadCpu')
   await host.tap('#squadCpuLocal')
   await inGame(4)
   await cpuSupplies([host],1)
   await cpuAmmo(host)
   await host.tap('#squadLeave')
   await host.tap('#squadExit')
   await host.tap('#squadOpen')
   await cpuMatch(host)
   assert.deepEqual(await host.evaluate(()=>opens),[])
   await checkPeers([0])
  }
  stage='private invitation'
  await host.tap('#squadOpen')
  for(const id of ['#squadNotice','#squadDropNotice']){
   const text=await host.textContent(id)
   if(relayTest){
    assert.match(text,/中継サーバー/)
    assert.doesNotMatch(text,/P2P/i)
   }else assert.match(text,/P2P/)
   assert.match(text,/IP/)
   assert.doesNotMatch(text,/Firebase|1人1台|iPhone|iPad/i)
  }
  assert.deepEqual(await host.evaluate(()=>opens),[])
  assert.ok(await host.isHidden('#squadNotice'))
  const connection=host.locator('#squadIntro .squadConnection summary')
  assert.match(await connection.innerText(),relayTest?/TURN/:/P2P/)
  await connection.tap()
  assert.ok(await host.isVisible('#squadNotice'))
  await connection.tap()
  assert.ok(await host.isHidden('#squadNotice'))
  await shot(host,'consent')
  await host.tap('#squadHost')
  await host.tap('#squadCopy')
  assert(await host.isDisabled('#squadStart'))
  assert(await host.isVisible('#squadFill'))
  const invitation=await host.inputValue('#squadLink')
  const code=new URL(invitation).hash.slice(7)
  assert.match(code,/^[0-9a-f]{32}$/)
  assert.equal(invitation,url.href+'#squad='+(rtc?code:privateCode))
  const guest=await open(1,invitation)
  await guest.waitForSelector('#squadJoin')
  assert.deepEqual(await guest.evaluate(()=>opens),[],'Opening a link must not auto-connect')
  if(relayTest){
   stage='temporary failure obtaining a relay credential'
   await guest.evaluate(()=>window.rejectRelay=true)
   await guest.tap('#squadJoin')
   await guest.waitForSelector('#squadRetry')
   const error=await guest.innerText('#squadError')
   assert.match(error,/中継サーバー/)
   assert.doesNotMatch(error,/P2P/i)
   assert.equal(await guest.evaluate(()=>rejectRelay),false)
   await checkPeers([0,0])
   await guest.tap('#squadRetry')
  }else if(background){
   stage='permission rejection is not a full room'
   await guest.evaluate(()=>{
    const normal=window.fetch
    window.fetch=(url,opts)=>url.endsWith(':commit')?Promise.resolve(new Response('{}',{status:403})):normal(url,opts)
    window.resumeRequests=()=>window.fetch=normal
   })
   await guest.tap('#squadJoin')
   await guest.waitForSelector('#squadRetry')
   assert.match(await guest.innerText('#squadError'),/通信状況/)
   assert.doesNotMatch(await guest.innerText('#squadError'),/満員/)
   await guest.evaluate(()=>resumeRequests())
   stage='invite during a suspended browser switch'
   // Edge can keep WebRTC timers running even in a hidden tab. Suspend
   // just the lobby poll, then exercise the real foreground wake-up path.
   await host.evaluate(()=>{
    const original=window.setTimeout
    window.setTimeout=(fn,ms,...args)=>original(fn,ms===1600?90000:ms,...args)
    window.resumeLobby=()=>{
     window.setTimeout=original
     document.dispatchEvent(new Event('visibilitychange'))
    }
    document.dispatchEvent(new Event('visibilitychange'))
   })
   await guest.waitForTimeout(2200)
   try{
    await guest.tap('#squadRetry')
    await guest.waitForFunction(()=>document.querySelector('#squadMessage').textContent.includes('ホストの応答待ち'),null,{timeout:11000})
    assert.equal(await guest.innerText('#squadMessage'),'ホストの応答待ち…')
    await shot(guest,'wait')
    await guest.waitForTimeout(23500)
    assert(await guest.isHidden('#squadError'))
   }finally{
    await host.evaluate(()=>resumeLobby())
   }
  }else await guest.tap('#squadJoin')
  await host.waitForSelector('#squadStart:enabled')
  assert(await guest.isHidden('#squadStart'))
  assert(await guest.isHidden('#squadFill'))
  await checkPeers([1,1])
  await shot(host,'invite')
  if(cpu){
   await cpuMatch(host)
   await checkPeers([1,1])
   assert.deepEqual(errors,[])
   console.log(wk?'WebKit OK:':'Edge OK:','local 1+3, leave, private 2+2, CPU movement, kills, individual and group orders, sync, dedicated CPU wave scores')
   return
  }
  stage='private game'
  await start(host,2)
  if(process.argv.includes('--switch')){
   await guest.waitForFunction(()=>live.t>.4)
   for(const page of [guest,host]){
    stage=page===guest?'guest suspended for 16 seconds':'host suspended for 16 seconds'
    const other=page===host?guest:host
    // Desktop Chromium exempts active WebRTC pages from lifecycle freezing.
    // Simulate the phone visibility transition, then actually suspend the
    // JavaScript thread while the other player keeps running.
    const session=await page.context().newCDPSession(page)
    const hide=hidden=>page.evaluate(hidden=>{
     if(hidden)Object.defineProperty(document,'hidden',{configurable:true,value:true})
     else delete document.hidden
     document.dispatchEvent(new Event('visibilitychange'))
    },hidden)
    try{
     await session.send('Debugger.enable')
     await hide(true)
     await session.send('Debugger.pause')
     await other.waitForFunction(()=>!document.querySelector('#squadSync').hidden&&/残り/.test(document.querySelector('#squadSync').textContent),null,{timeout:5000})
     const before=await other.evaluate(()=>live.t)
     await other.waitForTimeout(16000)
     assert.equal(await other.evaluate(()=>live.t),before,'private clock must pause during an app switch')
     await session.send('Debugger.resume')
     await hide(false)
     await Promise.all([host,guest].map(p=>p.waitForFunction(t=>live.t>t+.2&&document.querySelector('#squadSync').hidden,before,{timeout:6000})))
     console.log('Recovered after',stage)
    }finally{
     await session.send('Debugger.disable').catch(()=>{})
     await session.detach()
    }
   }
  }
  if(relayTest){
   stage='guest rendering resumes after one interrupted update'
   await guest.evaluate(()=>{
    const update=ZSound.update
    ZSound.update=()=>{
     ZSound.update=update
     window.interruptedAt=live.t
     throw Error('Transient device error')
    }
   })
   await guest.waitForFunction(()=>live.t>window.interruptedAt+.2)
  }
  await guest.tap('#lamp')
  await member(1,'lit')
  assert(!(await host.evaluate(()=>live.p.lantern)),'Guest must not toggle the host’s lantern')
  await touchControls(host,guest)
  stage='guest keyboard movement and attack'
  const backFrom=await host.evaluate(()=>live.squad[1].z)
  await guest.keyboard.down('w')
  try{
   await Promise.all(pages.map(p=>p.waitForFunction(z=>live.squad[1].z<z-.4,backFrom)))
  }finally{await guest.keyboard.up('w')}
  await member(1,'idle')
  await guest.keyboard.down('j')
  try{await member(1,'swing')}finally{await guest.keyboard.up('j')}
  if(relayTest){
   assert(await host.evaluate(()=>rtcChunks>0))
   await guest.waitForFunction(()=>live.t>.15&&document.querySelector('#squadSync').hidden)
  }
  await shot(guest,'guest')
  stage='a distant casualty points to the host without blocking the guest'
  await host.evaluate(()=>{
   const [me,friend]=live.squad
   Object.assign(me,{hp:0,down:1,turn:0,x:friend.x+22,z:friend.z})
  })
  await host.waitForSelector('#squadWatch')
  const distant=marker(0)+'.offscreen'
  await guest.waitForSelector(distant+' .casualtyArrow')
  assert.equal(await guest.textContent(distant+' b'),'P1')
  await guest.waitForFunction(sel=>document.querySelector(sel+' .casualtyMeters')?.textContent==='22 m',distant)
  assert(await guest.isHidden(distant+' .casualtyTime'))
  assert(await guest.isHidden(vaccineFor(0)),'An offscreen casualty must not offer a remote injection')
  assert(await guest.locator(distant).evaluate(el=>{
   const r=el.getBoundingClientRect(),box=el.parentElement.getBoundingClientRect()
   const arrow=el.querySelector('.casualtyArrow').getBoundingClientRect()
   return Math.abs(r.right-box.right)<=1&&r.top>=0&&r.bottom<=innerHeight&&arrow.right>r.right&&
    arrow.right<=innerWidth&&getComputedStyle(el).pointerEvents==='none'
  }),'Offscreen marker should stay inside the right edge and pass through taps')
  assert.equal(await host.locator(marker(0)).count(),0)
  await shot(guest,'down-far')
  await guest.tap('#lamp')
  await Promise.all(pages.map(p=>p.waitForFunction(()=>!live.squad[1].lantern)))
  stage='host disconnection'
  await host.tap('#squadLeave')
  await host.tap('#squadExit')
  await guest.waitForSelector('#squadError')
  assert(await guest.innerText('#squadError'))
  await guest.tap('#squadCancel')
  for(const p of pages)await p.waitForSelector('body[data-mode=intro] #squadOpen')
  await guest.waitForSelector(marker(0),{state:'detached'})
  if(background){
   assert.deepEqual(errors,[])
   console.log('OK: permission error → retry, 28s host suspension, guest wait notice, resume, same-machine private play')
   return
  }
  stage='public room'
  for(let id=0;id<size;id++){
   const p=pages[id]||await open(id)
   if(id===2)await p.setViewportSize({width:740,height:360})
   if(id===3)await p.setViewportSize({width:320,height:640})
   if(rtc&&id>0){
    await p.waitForFunction(async count=>await ZCoopNet.waiting()===count,id,{polling:550})
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
    await p.waitForFunction(n=>document.querySelector('#squadWaiting')?.textContent==='待機中 '+n+'人',id)
   }
   if(id===size-1)await shot(p,'public-waiting')
   await p.tap('#squadOpen')
   await p.tap('#squadPublic')
   await host.waitForFunction(n=>document.querySelectorAll('#squadRoster .occupied').length===n,id+1)
   assert(await p.isHidden('#squadCopy'))
  }
  if(rtc&&size===4)await host.waitForFunction(async()=>await ZCoopNet.waiting()===0,null,{polling:500})
  assert.equal(await host.isVisible('#squadFill'),size<4)
  await shot(host,'match')
  if(rtc){
   stage='public roster includes the names saved by all devices'
   await Promise.all(pages.map(p=>p.waitForFunction(n=>{
    const seats=[...document.querySelectorAll('#squadRoster .occupied')]
    return seats.length===n&&seats.every((el,i)=>el.lastChild.textContent==='Scout'+(i+1))
   },size)))
  }
  stage='public game'
  await start(host,size)
  stage='full wave and shared blackout'
  const cap=size*15
  await host.evaluate(n=>{
   live.enemies.length=0
   live.fire=.01
   for(let i=0;i<n;i++){
    const e=live.spawn('walker',i%10*3-14,Math.floor(i/10)*3-18)
    e.stun=60
   }
  },cap)
  await Promise.all(pages.map(p=>p.waitForFunction(n=>live.enemies.length===n&&live.blackout&&
   !live.sight({x:live.p.x+2,z:live.p.z}),cap)))
  await host.evaluate(()=>{live.fire=54;live.enemies.length=0})
  await Promise.all(pages.map(p=>p.waitForFunction(()=>!live.blackout&&live.enemies.length<15)))
  // Preserve the simulation clock and input path while isolating these
  // cooperative actions from random bites on slow software renderers.
  await host.evaluate(()=>{
   const tick=live.tick
   live.tick=(...args)=>{
    live.enemies=live.enemies.filter(e=>e.feralSlot!=null||e.fixture&&(!e.oneBite||e.windup>0))
    for(const e of live.enemies){
     if(e.feralSlot!=null)e.cool=10
     // Allow a screenshot on slow software renderers without losing the tell.
     if(live.holdForShot&&e.cast>0)e.cast=Math.max(e.cast,.89)
     if(live.holdForShot&&e.howler&&e.howl>0)e.howl=Math.max(e.howl,1.4)
    }
    return tick(...args)
   }
  })
  const follower=pages.at(-1)
  stage='individual kills'
  await host.waitForFunction(()=>!live.waves.quiet)
  await host.evaluate(()=>{
   live.enemies.length=0
   const local=live.p
   for(const [i,count] of [[0,1],[1,2]]){
    const p=live.squad[i]
    live.select(p)
    for(let j=0;j<count;j++)live.spawn('walker',p.x+j,p.z+1)
    live.action('grenade')
   }
   live.select(local)
  })
  await Promise.all(pages.map(p=>p.waitForFunction(n=>{
   const kills=[...document.querySelectorAll('#squadStrip .squadKills')].map(el=>el.textContent)
   return document.querySelector('#kills').textContent==='3'&&kills.length===n&&
    kills.every((count,i)=>count===String(i<2?i+1:0))
  },size)))
  stage='teammate ammunition'
  await Promise.all(pages.map(p=>p.waitForFunction(n=>
   document.querySelectorAll('#squadStrip .squadAmmo').length===n-1&&!document.querySelector('#squadStrip .own .squadAmmo'),size)))
  await host.evaluate(()=>{
   Object.assign(live.squad[1],{weapon:'pistol',gun:true,ammo:0,shells:6})
   if(live.squad[2])Object.assign(live.squad[2],{weapon:'rifle',gun:true,rounds:27})
  })
  await host.waitForSelector('#squadStrip .squadAmmo.empty[data-weapon="pistol"][data-total="6"]')
  if(size===4){
   await follower.waitForFunction(()=>document.querySelector('#squadStrip [data-weapon="rifle"]')?.textContent==='27')
   await shot(follower,'ammo')
  }
  await host.evaluate(()=>{live.squad[1].ammo=12})
  await host.waitForFunction(()=>document.querySelector('#squadStrip [data-weapon="pistol"]')?.textContent==='12')
  await follower.tap('#lamp')
  await member(size-1,'lit')
  if(size===4){
   const wide=pages[2]
   await shot(wide,'wide')
   await wide.tap('#squadGive')
   await wide.waitForSelector('#squadSupplies')
   await shot(wide,'give-wide')
   await wide.tap('#squadGive')
  }
  // Position a player beside an existing pickup on the authoritative field.
  // The use action and inventory/loot changes still go through normal inputs.
  stage='shared loot'
  const log=await host.evaluate(id=>{
   const m=live.squad.find(p=>p.slot===id)
   const item=live.items.filter(i=>i.kind==='log').sort((a,b)=>ZGame.dist(a,m)-ZGame.dist(b,m))[0]
   Object.assign(m,{x:item.x,z:item.z,y:item.y})
   return {id:item.id,wood:m.wood}
  },size-1)
  await follower.waitForFunction(id=>live.near?.id===id,log.id)
  await follower.tap('#interact')
  await Promise.all(pages.map(p=>p.waitForFunction(([id,log])=>
   !live.items.some(o=>o.id===log.id)&&live.squad.find(m=>m.slot===id).wood>log.wood,[size-1,log])))
  stage='give ammunition'
  const recipient=size-1
  await host.evaluate(id=>{
   const member=live.squad.find(p=>p.slot===id)
   Object.assign(member,{x:.3,z:4.1,y:0,work:0,stumble:0,dropFrom:null,vy:0})
   Object.assign(live.squad[0],{x:.3,z:3.1,y:0,kit:1,ammo:7,shells:2,rounds:1})
   Object.assign(member,{ammo:0,shells:0,rounds:0})
  },recipient)
  await host.tap('#squadGive[data-slot="'+recipient+'"]')
  await shot(host,'give')
  const gift=(page,key)=>page.locator('#squadSupplies [data-give="'+key+'"]')
  const stocks=(key,a,b)=>Promise.all(pages.map(p=>p.waitForFunction(([key,x,y,id])=>
   live.squad[0][key]===x&&live.squad.find(m=>m.slot===id)[key]===y,[key,a,b,recipient])))
  await gift(host,'ammo').tap()
  await stocks('ammo',6,1)
  await gift(host,'ammo').tap()
  await stocks('ammo',5,2)
  await gift(host,'shells').tap()
  await stocks('shells',1,1)
  await gift(host,'rounds').tap()
  await stocks('rounds',0,1)
  await host.waitForSelector('#squadSupplies [data-give=rounds]:disabled')
  await follower.waitForFunction(()=>document.querySelector('#guide').textContent.includes('ライフル弾'))
  await follower.tap('#squadGive[data-slot="0"]')
  await shot(follower,'give-ammo')
  await gift(follower,'rounds').tap()
  await stocks('rounds',1,0)
  await follower.waitForSelector('#squadSupplies [data-give=rounds]:disabled')
  await host.waitForSelector('#squadSupplies [data-give=rounds]:enabled')
  await host.waitForFunction(()=>document.querySelector('#guide').textContent.includes('ライフル弾'))
  stage='give first aid'
  await host.tap('#squadSupplies [data-give=kit]')
  await Promise.all(pages.map(p=>p.waitForFunction(id=>
   live.squad[0].kit===0&&live.squad.find(m=>m.slot===id).kit===2,recipient)))
  stage='the first bite consumes only the victim’s starting dose'
  const bite=()=>host.evaluate(id=>{
   // One impact per attacker, at a safe point in a combat phase even on
   // devices where the preceding supply interactions took a full wave.
   if(live.waves.quiet||live.waves.remaining<15)live.t=live.waves.origin+ZGame.WAVE_CYCLE+5
   const victim=live.squad.find(p=>p.slot===id)
   Object.assign(live.spawn('walker',victim.x,victim.z+.95),
    {fixture:true,oneBite:true,windup:.1,victim:id,a:Math.PI})
  },recipient)
  await bite()
  await Promise.all(pages.map(p=>p.waitForFunction(id=>{
   const victim=live.squad.find(m=>m.slot===id)
   return victim.hp===65&&!victim.down&&!victim.vaccine&&live.squad[0].vaccine===1
  },recipient)))
  assert.equal(await host.locator(marker(recipient)).count(),0)
  stage='second bite opens the 12 second rescue window'
  await bite()
  await host.waitForFunction(id=>{
   const patient=live.squad.find(m=>m.slot===id)
   return patient.down&&patient.turn>10&&patient.turn<=12
  },recipient)
  await follower.waitForSelector('#squadWatch.down')
  await host.waitForSelector('#squadStrip .down')
  assert.equal(await host.locator('#squadStrip .down .squadAmmo').count(),0)
  const nearby=marker(recipient)
  const injection=vaccineFor(recipient)
  await host.waitForSelector(nearby+' .casualtyTime')
  await host.waitForSelector(injection+':enabled')
  assert.equal(await host.textContent(nearby+' b'),'P'+(recipient+1))
  assert.match(await host.textContent(nearby+' .casualtyTime'),/^(?:[1-9]|1[012])s$/)
  assert.match(await host.getAttribute(injection,'aria-label'),/ワクチンで復活/)
  assert(await host.locator(injection).evaluate(button=>{
   const r=button.getBoundingClientRect()
   const time=button.closest('.casualty').querySelector('.casualtyTime').getBoundingClientRect()
   const apart=r.right<=time.left||r.left>=time.right||r.bottom<=time.top||r.top>=time.bottom
   return apart&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
    button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }),'The patient’s vaccine action must be tappable without covering the countdown')
  assert.equal(await follower.locator(nearby).count(),0,'The victim should not see their own rescue marker')
  assert.equal(await follower.locator('button.casualtyRevive:visible').count(),0)
  await shot(host,'down-near')
  stage='tap the casualty’s vaccine button to revive'
  await follower.tap('#squadDeadLeave')
  await follower.waitForSelector('#squadConfirm')
  await host.evaluate(()=>{live.squad.at(-1).turn=2.6})
  await host.tap(injection)
  await host.waitForSelector(nearby+'.rescuing')
  assert.equal(await host.locator(nearby+'.urgent').count(),0)
  assert(await host.isDisabled(injection))
  assert.match(await host.textContent(injection),/[1-3]s.*\d+%/)
  const pausedAt=await host.evaluate(()=>live.squad.at(-1).turn)
  assert.ok(pausedAt>0&&pausedAt<3)
  assert.equal(await host.innerText(nearby+' .casualtyTime'),Math.ceil(pausedAt)+'s')
  await Promise.all(pages.map(p=>p.waitForFunction(id=>{
   const m=live.squad.find(m=>m.slot===id)
   return !m.hp&&m.rescue>0&&m.rescue<1
  },recipient)))
  await shot(host,'revive')
  await host.waitForFunction(()=>live.squad.at(-1).rescue>=.5)
  assert.equal(await host.evaluate(()=>live.squad.at(-1).turn),pausedAt)
  await Promise.all(pages.map(p=>p.waitForFunction(id=>{
   const m=live.squad.find(m=>m.slot===id)
   return m.hp===35&&!m.down&&!m.rescue&&live.squad[0].vaccine===0
  },recipient)))
  await follower.waitForSelector('#squadWatch',{state:'hidden'})
  await Promise.all(pages.map(p=>p.waitForSelector(nearby,{state:'detached'})))
  assert(await host.isHidden(injection))
  await follower.waitForSelector('body:not(.squadLoss):not(.squadDead) #fight')
  assert(!await follower.isVisible('#squadConfirm'))
  stage='friendly pistol fire at full health'
  await host.evaluate(()=>{
   // Isolate the damage check from the 35 HP and protection after a revive.
   Object.assign(live.squad.at(-1),{hp:100,inv:0,riseLeft:0})
   live.action('swap','pistol')
  })
  for(const hp of [74,48,22,0]){
   stage='friendly fire and conversion: '+hp+' HP'
   await host.waitForFunction(()=>live.p.weapon==='pistol'&&!live.p.cool&&!live.p.swing)
   await host.evaluate(()=>live.action('attack',0))
   await Promise.all(pages.map(p=>p.waitForFunction(expected=>{
    const victim=live.squad.at(-1)
    return victim.hp===expected&&(expected?!victim.down&&!victim.turn:victim.down&&victim.turn>0)
   },hp)))
   if(hp)assert.equal(await host.locator(nearby).count(),0)
  }
  await host.waitForSelector(nearby)
  await host.evaluate(()=>{live.squad.at(-1).turn=4.9})
  await host.waitForSelector(nearby+'.urgent .casualtyTime')
  await host.waitForSelector(injection+':disabled')
  assert.match(await host.getAttribute(injection,'aria-label'),/ワクチンが必要/)
  await host.evaluate(()=>{live.squad.at(-1).turn=.5})
  await Promise.all(pages.map(p=>p.waitForFunction(id=>live.squad.at(-1).feral&&live.enemies.some(e=>e.feralSlot===id),recipient)))
  await Promise.all(pages.map(p=>p.waitForSelector(nearby,{state:'detached'})))
  await shot(host,'turned')
  stage='spectator'
  await follower.waitForSelector('#squadWatch')
  assert(await follower.isHidden('#fight'))
  await follower.waitForFunction(()=>getComputedStyle(document.querySelector('#world')).filter.includes('grayscale(1)')&&!document.body.classList.contains('squadShot'))
  await shot(follower,'spectator')
  await host.evaluate(()=>{live.enemies.find(e=>e.feralSlot!=null).feralLeft=.08})
  await follower.waitForSelector('#squadWatch.dead')
  assert(await follower.isVisible('#squadDeadLeave'))
  assert(await host.isHidden(injection))
  await endless(host)
  stage='shared wave score'
  await shot(host,'team-waves')
  const result=await host.innerText('#squadResult')
  for(const page of pages){
   assert.equal(await page.innerText('#squadTitle'),'全滅')
   assert.equal(await page.innerText('#squadResult'),result)
   assert.deepEqual(await page.locator('#squadTallies .squadKills').allTextContents(),['1','2','0','0'].slice(0,size))
   assert.equal(await page.locator('#squadTallies .own').count(),1)
   assert.deepEqual(await page.evaluate(()=>[endCount,rankCalls,localStorage.getItem('yaeiwithz.v2.best')]),[1,0,null])
   assert.equal(await page.evaluate(()=>opens.at(-1)),'public')
   if(rtc)assert(await page.evaluate(()=>rtcCount>0),'WebRTC peer missing')
  }
  await verifyResult(host,guest)
  await checkPeers(size===4?[4,2,1,1]:[2,2])
  if(relayTest)console.log('TURN: relay from first offer, credential retry, all peers relayed,',relay.relayed,'loopback packets')
  if(rtc)assert(traffic.every(count=>count()>0),'Each player should use local signaling')
  for(const page of pages.slice().reverse()){
   await page.tap('#squadHome')
   await page.waitForSelector('body[data-mode=intro] #squadOpen')
  }
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit OK:':'Edge OK:',rtc?'WebRTC + Firestore emulator':'BroadcastChannel','private invitation, guest controls, host exit, public '+size+'-player match, shared loot, giving, revival, friendly fire, conversion, spectating, endless waves, no solo ranking or external requests')
 }catch(err){
  console.error('Co-op stage:',stage,errors)
  for(const p of pages)console.error(await p.evaluate(()=>({
   id:testSeat,mode:document.body.dataset.mode,opened:opens,title:document.querySelector('#squadLobby[open]')?.innerText,
   local:window.live?.p?.slot,seconds:window.live?.t,team:window.live?.squad?.map(m=>[m.slot,m.hp,m.x,m.z,m.lantern,m.wood,m.kit,m.down,m.rescue,m.vaccine])
  })).catch(()=>null))
  throw err
 }finally{await browser.close();relay?.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
