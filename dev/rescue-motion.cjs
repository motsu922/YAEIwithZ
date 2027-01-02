// Run the actual actor rig without WebGL or a browser.
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const T=require('../assets/three.min.js')
global.window={THREE:T}
require('../actors.js')

function rig(){
 const actor=window.ZActors.create('player',19)
 const bone=name=>actor.getObjectByName(name)
 const point=(name,x=0,y=0,z=0)=>bone(name).localToWorld(new T.Vector3(x,y,z))
 return {actor,bone,point,pose:actor.userData.animate}
}

test('three second rescue draws the injector, holds both contacts during the push and stows it',()=>{
 const {actor,point,pose,bone}=rig()
 let travel=0
 for(let i=0;i<=180;i++){
  const inject=i/180
  assert.equal(pose({time:i/60,inject,gun:true,weapon:'rifle',speed:4,attack:.5,craft:.6}),0)
  for(const id of ['axe','pistol','shotgun','rifle'])assert.ok(bone(id).scale.x<.001)
  if(inject>.18&&inject<.86)assert.equal(bone('syringe').scale.x,1)
  if(inject<.1||inject>.92)assert.ok(bone('syringe').scale.x<.001)
  if(inject>=.45&&inject<=.72){
   assert.ok(point('syringe',0,-.171).distanceTo(new T.Vector3(0,.45,.75))<.001)
   assert.ok(point('hand1',0,-.061,.028).distanceTo(new T.Vector3(.115,.47,.74))<.001)
   assert.ok(point('knee-1').y<.15)
   assert.ok(point('knee1').y>.38)
   assert.ok(-bone('plunger').position.y>=travel)
   travel=-bone('plunger').position.y
  }
 }
 assert.ok(travel>.045)
 // Interrupted actions must restore weapons immediately, even mid-push.
 pose({inject:.6})
 pose({gun:true,weapon:'shotgun'})
 assert.equal(bone('shotgun').scale.x,1)
 assert.ok(bone('syringe').scale.x<.001)
 assert.equal(bone('plunger').position.y,0)
 actor.userData.dispose()
})

test('recovery starts in the fallen pose and pushes off the ground into a half-kneel before standing',()=>{
 const {actor,point,pose,bone}=rig()
 const joints=['head','hips','hand1','hand-1','knee1','knee-1','foot1','foot-1']
 pose({dead:1})
 const start=joints.map(id=>point(id))
 for(let i=0;i<=150;i++){
  assert.equal(pose({time:i/120,rise:i/150,gun:true,weapon:'pistol'}),0)
  assert.ok(bone('syringe').scale.x<.001&&bone('pistol').scale.x<.001)
  if(!i)joints.forEach((id,n)=>assert.ok(point(id).distanceTo(start[n])<.001))
  if(i===30)assert.ok(point('hand-1',0,-.061,.028).y<.09)
  if(i===45)assert.ok(point('head').y>.64&&point('hips').y<.24)
  if(i===90)assert.ok(point('knee-1').y<.17&&point('knee1').y>.38)
 }
 assert.ok(point('hips').y>.86&&point('head').y>1.45)
 pose({})
 assert.equal(bone('axe').scale.x,1)
 assert.equal(bone('hips').rotation.x,0)
 actor.userData.dispose()
})

test('rescue joints stay connected and interpolate without flips or steps',()=>{
 const {actor,point,pose,bone}=rig()
 for(const action of ['inject','rise']){
  const previous=new Map()
  for(let i=0;i<=360;i++){
   assert.equal(pose({time:i/360*(action==='rise'?1.25:3),[action]:i/360}),0)
   for(const side of [-1,1]){
    const arm=point('arm'+side),elbow=point('elbow'+side),hand=point('hand'+side)
    assert.ok(Math.abs(arm.distanceTo(elbow)-.29)<.001&&Math.abs(elbow.distanceTo(hand)-.257)<.001)
    for(const part of ['arm','elbow','hand','hip','knee','foot']){
     const id=part+side,rotation=bone(id).getWorldQuaternion(new T.Quaternion())
     if(i)assert.ok(rotation.angleTo(previous.get(id))<.125,action+' '+id+' joint flipped at '+i)
     previous.set(id,rotation)
    }
    for(const z of [-.086,.15])assert.ok(point('foot'+side,0,-.113,z).y>-.003)
   }
  }
 }
 actor.userData.dispose()
})
