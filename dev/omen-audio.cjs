// node --test dev/omen-audio.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const sound=fs.readFileSync(path.join(__dirname,'../sound.js'),'utf8')

// Run the real procedural audio generator. Stand in only for the Web Audio
// nodes so tests can check source timing and rendered PCM without a speaker.
function mixer(loadCalls=false){
 let ctx
 const sources=[],panners=[],events={}
 const param=()=>({exponentialRampToValueAtTime(){},linearRampToValueAtTime(value){this.peak=value},cancelScheduledValues(){},setValueAtTime(){},setTargetAtTime(v){this.target=v}})
 const node=extra=>({connect(next){this.next=next;return next},disconnect(){},...extra})
 const document={hidden:false,addEventListener(name,fn){events[name]=fn}}
 const window={fetch:loadCalls?async name=>({ok:true,arrayBuffer:async()=>name}):null,AudioContext:class{
  constructor(){ctx=this}
  async decodeAudioData(name){return {name,duration:1.6}}
  state='running'
  currentTime=3
  destination=node()
  createBuffer(channels,n,rate){
   const data=Array.from({length:channels},()=>new Float32Array(n))
   return {duration:n/rate,sampleRate:rate,getChannelData:i=>data[i]}
  }
  createOscillator(){return Object.assign(this.createBufferSource(),{frequency:param()})}
  createBufferSource(){
   const src=node({playbackRate:param(),start(t,offset){this.time=t;this.offset=offset},stop(t){this.end=t}})
   sources.push(src)
   return src
  }
  createGain(){return node({gain:param()})}
  createBiquadFilter(){return node({frequency:param(),Q:param()})}
  createStereoPanner(){const bus=node({pan:param()});panners.push(bus);return bus}
 }}
 Function('window','document','setTimeout',sound)(window,document,()=>{})
 const api=window.ZSound
 api.start()
 return {api,ctx,sources,panners,hide(){document.hidden=true;events.visibilitychange()}}
}

test('no ambient loops play in the forest and hits on the fire still have a cue',()=>{
 const {api,sources}=mixer()
 api.update({danger:0,fire:0,hp:1,pulse:0})
 assert.equal(sources.length,0)
  api.play('fireHit')
 assert(sources.length>2)
 assert.equal(sources.filter(src=>src.loop).length,0)
})

test('steps and axe swishes stay quiet while axe impacts keep their full punch',()=>{
 const {api,ctx,sources}=mixer()
 function peaks(name,event={},player=null){
  ctx.currentTime+=.5
  const start=sources.length
  api.play(name,0,event,player)
  return sources.slice(start).map(s=>(s.next.gain||s.next.next.gain).peak)
 }
 const walk=Math.max(...peaks('step')),run=Math.max(...peaks('step',{},{sprinting:true}))
 assert(walk>0&&walk<.08&&run>walk&&run<.11)
 for(const kind of ['walker','runner','brute']){
  const [heel,scuff]=peaks('shuffle',{kind})
  assert(heel>0&&heel<=(kind==='brute'?.12:.06)&&scuff>0&&scuff<=.04)
 }
 const swing=Math.max(...peaks('swing'))
 assert(swing>0&&swing<=.25)
 assert.deepEqual(peaks('hit'),[.45,.85])
})

test('each species has its own local sample, with pack suppression, paired spacing and muting',async()=>{
 const {api,ctx,sources}=mixer(true)
 await new Promise(done=>setImmediate(done))
 const player={x:0,z:0},left={x:-5,z:2},right={x:5,z:0}
 const kinds=['hound','guard','spitter','charger','howler']
 for(const elite of kinds){
  const at=sources.length
  assert(api.play(elite+'Arrive',0,left,player))
  assert.equal(sources.length,at+1)
  const v=sources.at(-1)
  assert.equal(v.buffer.name,'assets/boss-'+elite+'.mp3')
  assert(v.next.next.pan.value<0&&v.next.gain.value>0&&v.next.gain.value<=.23)
  if(at)assert(v.time>sources[at-1].time+1)
  for(let n=0;n<4;n++)api.play('snarl',0,{...left,elite},player)
  assert.equal(sources.length,at+1)
  ctx.currentTime+=1.12
 }
 ctx.currentTime+=12
 api.update({player,hp:1,fire:0,enemies:[{...right,elite:'guard',hp:100}]})
 assert.equal(sources.at(-1).buffer.name,'assets/boss-guard.mp3')
 assert(sources.at(-1).next.next.pan.value>0)
 const end=sources.length
 api.mute(true)
 assert(sources.every(s=>s.end<=ctx.currentTime+.06))
 api.play('guardArrive',0,right,player)
 assert.equal(sources.length,end)
})

test('normal infected have subdued calls and cannot stack snarls',()=>{
 const {api,ctx,sources}=mixer()
 for(const [key,gain] of [['roar',.17],['distant',.095],['snarl',.235]]){
  const i=sources.length
  api.play(key)
  assert.equal(sources[i].next.next.gain.peak,gain)
 }
 const n=sources.length
 ctx.currentTime+=.45
 api.play('snarl')
 assert.equal(sources.length,n)
 ctx.currentTime+=.2
 api.play('snarl')
 assert(sources.length>n)
})

test('all five approaching threats grow clearer and louder, in a single directional voice',()=>{
 const {api,sources,panners}=mixer(),clips=new Set()
 api.update({calm:true})
 for(const elite of ['hound','howler','charger','spitter','guard']){
  const count=sources.length
  assert.equal(api.play('omen',-.64,{elite,remaining:3.5}),true)
  assert.equal(sources.length,count+1)
  assert.equal(panners.at(-1).pan.value,-.64)
  const src=sources.at(-1),clip=src.buffer,y=clip.getChannelData(0)
  assert.equal(clip.duration,3.5)
  assert.equal(src.offset,0)
  assert.equal(src.next.gain.target,.29)
  assert.equal(y[0],0)
  assert(Math.abs(y.at(-1))<.00001)
  assert(y.every(n=>Number.isFinite(n)&&Math.abs(n)<1))
  const energy=start=>y.subarray(start*clip.sampleRate,(start+1)*clip.sampleRate).reduce((n,v)=>n+v*v,0)
  const early=energy(0),middle=energy(1.25),near=energy(2.5)
  assert(early>0&&middle>early&&near>middle*1.6,elite+' '+[early,middle,near])
  clips.add(clip)
  src.onended()
 }
 assert.equal(clips.size,5)
})

test('a late join seeks into the warning, repeated calls never stack, muting and leaving cancel it',()=>{
 for(const cancel of [m=>m.api.mute(true),m=>m.api.suspend(),m=>m.hide(),m=>m.api.stopOmen(),m=>m.api.start()]){
  const m=mixer(),play=()=>m.api.play('omen',.7,{elite:'hound',remaining:1})
  assert(play())
  const src=m.sources.at(-1)
  assert.equal(src.offset,2.5)
  assert(!play())
  cancel(m)
  assert.equal(src.next.gain.target,0)
  assert(src.end<3.05)
  src.onended()
 }
})

test('paired bosses share one timing cue, but occupy distinct positions in the stereo field',()=>{
 const {api,sources,panners}=mixer()
 const pair={elite:'hound',remaining:2.25,partner:{elite:'guard',heading:Math.PI/2}}
 const count=sources.length
 assert(api.play('omen',-.75,pair))
 assert(!api.play('omen',-.75,pair))
 assert.equal(sources.length,count+2)
 const [a,b]=sources.slice(-2)
 assert.notEqual(a.buffer,b.buffer)
 assert.deepEqual(panners.slice(-2).map(x=>x.pan.value),[-.75,.86])
 assert.equal(a.offset,1.25)
 assert.equal(a.offset,b.offset)
 assert(a.next.gain.target<.29&&a.next.gain.target>b.next.gain.target&&b.next.gain.target>0)
 api.mute(true)
 assert.equal(a.next.gain.target,0)
 assert.equal(b.next.gain.target,0)
 assert.equal(a.end,b.end)
 api.mute(false)
 assert(api.play('omen',0,{...pair,partner:null}))
 assert.equal(sources.length,count+3)
 assert.equal(sources.at(-1).next.gain.target,.29)
})

test('8.5 second approach hints at each boss, falls silent, then returns at full bandwidth',()=>{
 const {api,sources}=mixer()
 const pair={elite:'hound',remaining:8.5,partner:{elite:'charger',heading:-Math.PI/2}}
 const count=sources.length
 assert(api.play('omen',.6,pair))
 assert.equal(sources.length,count+4)
 const ordered=sources.slice(count).sort((a,b)=>a.time-b.time)
 for(let i=0;i<2;i++){
  const hint=ordered[i],near=ordered[i+2]
  assert.equal(hint.buffer,near.buffer)
  assert.equal(hint.next.type,'lowpass')
  assert(hint.next.next.gain.target<near.next.gain.target*.25)
  assert.equal(near.time-hint.time,5)
  assert(hint.time+hint.buffer.duration/hint.playbackRate.value<near.time-1)
  assert.equal(near.time+near.buffer.duration,3+8.5)
  hint.onended()
 }
 assert(!api.play('omen',.6,pair))
 api.stopOmen()
 assert(ordered[2].end<ordered[2].time&&ordered[3].end<ordered[3].time)
})
