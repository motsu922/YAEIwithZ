// node dev/guide-portraits.cjs — one contact sheet from the playable models.
// Render at build time so lobby navigation never needs a second WebGL context.
'use strict'
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs')
async function make(){
 const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage()
  page.on('pageerror',e=>{throw e})
  for(const file of ['assets/three.min.js','actors.js'])await page.addScriptTag({path:path.join(__dirname,'..',file)})
  const uri=await page.evaluate(()=>{
   const T=THREE,render=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
   const width=240,height=284
   render.setSize(width,height)
   render.toneMapping=T.ACESFilmicToneMapping
   render.toneMappingExposure=1.15
   const canvas=document.createElement('canvas'),c=canvas.getContext('2d')
   canvas.width=width*5;canvas.height=height
   const kinds=[
    ['howler',0xff8437,.27,1.14,.145,{howl:.25}],
    ['charger',0xff382c,-.58,1.62,.105,{cast:.28}],
    ['spitter',0xaeed44,-.56,1.04,.134,{}],
    ['guard',0x5bb7ff,-.29,1.20,.155,{}],
    ['hound',0xff3864,.82,.80,.028,{attack:.34}]
   ]
   kinds.forEach(([kind,color,yaw,size,drop,pose],index)=>{
    const scene=new T.Scene(),actor=ZActors.create(kind,2)
    scene.add(actor,new T.HemisphereLight(0xc9e7ff,0x795456,1.6))
    actor.rotation.y=yaw
    for(let i=0;i<33;i++)actor.userData.animate({time:i/30,...(kind==='howler'&&i<27?{}:pose)})
    scene.updateMatrixWorld(true)
    const target=actor.getObjectByName('head').getWorldPosition(new T.Vector3())
    target.y-=drop;target.x*=.76
    if(kind==='hound')target.x+=.16
    if(kind==='charger')target.x+=.07
    const camera=new T.PerspectiveCamera(20,width/height,.01,20)
    camera.position.copy(target).add(new T.Vector3(0,.11*size,2.84*size))
    camera.lookAt(target)
    for(const [hue,power,x,y,z] of [[0xfff1d6,2.7,-4,6,4],[0xb7e7ff,2.5,3,3,-4],[color,4.5,-3,1,-4]]){
     const light=new T.DirectionalLight(hue,power)
     light.position.set(x,y,z);scene.add(light)
    }
    const glow=new T.PointLight(color,1.2,1.6)
    glow.position.copy(target).add(new T.Vector3(.32,-.39,.44))
    scene.add(glow)
    render.render(scene,camera)
    c.save();c.translate(index*width,0)
    const aura=c.createRadialGradient(width*.45,height*.39,3,width*.45,height*.39,height*.68)
    aura.addColorStop(0,'#'+color.toString(16).padStart(6,'0'))
    aura.addColorStop(1,'#09111a')
    c.fillStyle=aura;c.fillRect(0,0,width,height)
    c.fillStyle='#040a107c';c.fillRect(0,0,width,height)
    c.drawImage(render.domElement,0,0)
    c.restore()
    actor.userData.dispose()
   })
   render.dispose()
   return canvas.toDataURL('image/jpeg',.92)
  })
  const data=Buffer.from(uri.split(',')[1],'base64')
  if(data.length<5000)throw Error('Empty portraits')
  fs.writeFileSync(path.join(__dirname,'../assets/boss-guide.jpg'),data)
  console.log('Five in-game boss portraits',data.length,'bytes')
 }finally{await browser.close()}
}
make().catch(e=>{console.error(e);process.exitCode=1})
