// node --test dev/gun-audio.cjs
// Optional listening samples: node dev/gun-audio.cjs --wav <empty-directory>
'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {test}=require('node:test')
const assert=require('node:assert/strict')
const code=fs.readFileSync(path.join(__dirname,'../sound.js'),'utf8')
const rate=24000
const weapons=['pistol','rifle','shotgun']

function mixer(){
 let ctx
 const sources=[]
 const param=()=>({cancelScheduledValues(){},setValueAtTime(){},setTargetAtTime(value){this.target=value}})
 const node=fields=>({connect(out){this.next=out;return out},disconnect(){},...fields})
 class AudioContext{
  constructor(){ctx=this}
  currentTime=0
  state='running'
  destination=node()
  createGain(){return node({gain:param()})}
  createStereoPanner(){return node({pan:param()})}
  createBiquadFilter(){return node({frequency:param(),Q:param()})}
  createBuffer(count,n,hz){
   const data=Array.from({length:count},()=>new Float32Array(n))
   return {duration:n/hz,sampleRate:hz,getChannelData:i=>data[i]}
  }
  createBufferSource(){
   const s=node({playbackRate:param(),start(t){this.t=t},stop(t){this.end=t}})
   sources.push(s)
   return s
  }
 }
 const win={AudioContext}
 Function('window','document','setTimeout',code)(win,{addEventListener(){}},()=>{})
 const api=win.ZSound
 api.start()
 sources.length=0 // discard looping ambience
 function fire(weapon,extra={}){
  api.play('shot',0,{weapon,x:0,z:0,...extra},{x:0,z:0})
 }
 return {api,ctx,sources,fire}
}

// Render the actual cached muzzle waves at their source start times, pitches
// and gains, using the steady-state open-air master level and no ambient bed.
function render(weapon){
 const {fire,sources}=mixer()
 const n=weapon==='rifle'?3:1
 for(let i=0;i<n;i++)fire(weapon)
 assert.equal(sources.length,n)
 const channels=[new Float32Array(rate*1.25),new Float32Array(rate*1.25)]
 for(const s of sources){
  const gain=s.next.gain.value*s.next.next.gain.target
  const offset=Math.round(s.t*rate)
  for(let side=0;side<2;side++){
   const pcm=s.buffer.getChannelData(side)
   assert(pcm.every(x=>Math.abs(x)<1))
   assert.equal(s.buffer.sampleRate,rate)
   const speed=s.playbackRate.value
   for(let i=0;i*speed<pcm.length-1;i++){
    const p=i*speed,j=Math.floor(p)
    channels[side][i+offset]+=gain*(pcm[j]+(p-j)*(pcm[j+1]-pcm[j]))
   }
  }
 }
 return channels
}
function rms(pcm,from,to){
 const section=pcm.subarray(Math.round(from*rate),Math.round(to*rate))
 return Math.sqrt(section.reduce((a,b)=>a+b*b,0)/section.length)
}

test('reports attack in the first millisecond, decay to stereo tails and stay below full scale',()=>{
 const clips={}
 for(const weapon of weapons){
  const [l,r]=clips[weapon]=render(weapon)
  for(const pcm of [l,r]){
   const first=pcm.findIndex(v=>Math.abs(v)>.01)
   assert(first>=0&&first<rate*.001)
   assert(pcm.every(v=>Math.abs(v)<.5))
   assert(rms(pcm,0,.012)>.06)
   assert(rms(pcm,.012,.045)>rms(pcm,.33,.45))
   assert(rms(pcm,.19,.23)>.001)
   assert.equal(rms(pcm,1.12,1.2),0)
  }
  assert.notDeepEqual(l.slice(1100,2400),r.slice(1100,2400))
 }
 for(const start of [.1,.2]){
  const rifle=clips.rifle[0]
  assert(rms(rifle,start,start+.012)>3*rms(rifle,start-.02,start))
 }
 const pump=clips.shotgun[0],pistol=clips.pistol[0]
 assert(rms(pump,.03,.07)>rms(pistol,.03,.07))
 for(const t of [.354,.563])assert(rms(pump,t-.022,t+.022)>4*rms(pistol,t-.022,t+.022))
})
test('one voice per live shot, per-shooter 100 ms cadence, cancelled bursts and distant filtering',()=>{
 const {sources,fire}=mixer()
 for(let i=0;i<7;i++)fire('shotgun',{silent:i!==3})
 assert.equal(sources.length,1)
 for(let i=0;i<3;i++)fire('rifle',{slot:1,x:10})
 fire('rifle',{slot:2})
 assert.deepEqual(sources.map(s=>s.t),[0,0,.1,.2,0])
 assert.equal(sources[1].buffer,sources[2].buffer)
 assert.equal(sources[1].next.type,'lowpass')
 assert(sources[1].next.next.gain.value<sources[4].next.gain.value)
 assert(sources[1].next.next.next.pan.value>0)
})
test('mute silences queued rounds and voice capacity is released on end',()=>{
 const {ctx,api,sources,fire}=mixer()
 for(let i=0;i<50;i++){
  ctx.currentTime=i*.1
  fire('rifle')
 }
 assert.equal(sources.length,36)
 for(const s of sources)s.onended()
 for(let i=0;i<3;i++)fire('rifle')
 assert.equal(sources.length,39)
 api.mute(true)
 for(const s of sources.slice(-3))assert(s.end<ctx.currentTime+.05)
 fire('pistol',{slot:1})
 assert.equal(sources.length,39)
 api.mute(false)
 api.suspend()
 fire('pistol',{slot:2})
 assert.equal(sources.length,39)
})

function wav(channels){
 const bytes=4*channels[0].length
 const out=Buffer.alloc(44+bytes)
 out.write('RIFF');out.writeUInt32LE(bytes+36,4);out.write('WAVEfmt ',8)
 out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(2,22)
 out.writeUInt32LE(rate,24);out.writeUInt32LE(4*rate,28)
 out.writeUInt16LE(4,32);out.writeUInt16LE(16,34)
 out.write('data',36);out.writeUInt32LE(bytes,40)
 for(let i=0;i<bytes/4;i++)for(let j=0;j<2;j++)
  out.writeInt16LE(Math.round(channels[j][i]*32767),44+i*4+2*j)
 return out
}
if(process.argv[2]==='--wav'){
 const folder=path.resolve(process.argv[3])
 fs.mkdirSync(folder,{recursive:true})
 const all=[new Float32Array(rate*4.5),new Float32Array(rate*4.5)]
 weapons.forEach((weapon,i)=>{
  const channels=render(weapon)
  fs.writeFileSync(path.join(folder,weapon+'.wav'),wav(channels),{flag:'wx'})
  for(let j=0;j<2;j++)all[j].set(channels[j],rate*(i*1.5+.125))
 })
 fs.writeFileSync(path.join(folder,'guns.wav'),wav(all),{flag:'wx'})
}
