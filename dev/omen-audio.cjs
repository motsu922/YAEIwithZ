// node --test dev/omen-audio.cjs
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const sound=fs.readFileSync(path.join(__dirname,'../sound.js'),'utf8')

// Run the real procedural audio generator. Stand in only for the Web Audio
// nodes so tests can check source timing and rendered PCM without a speaker.
function mixer(){
 const sources=[],panners=[],events={}
 const param=()=>({cancelScheduledValues(){},setValueAtTime(){},setTargetAtTime(v){this.target=v}})
 const node=extra=>({connect(next){this.next=next;return next},disconnect(){},...extra})
 const document={hidden:false,addEventListener(name,fn){events[name]=fn}}
 const window={AudioContext:class{
  state='running'
  currentTime=3
  destination=node()
  createBuffer(channels,n,rate){
   const data=Array.from({length:channels},()=>new Float32Array(n))
   return {duration:n/rate,sampleRate:rate,getChannelData:i=>data[i]}
  }
  createBufferSource(){
   const src=node({playbackRate:param(),start(t,offset){this.offset=offset},stop(t){this.end=t}})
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
 return {api,sources,panners,hide(){document.hidden=true;events.visibilitychange()}}
}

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
