// Deploy separately from the game. The client receives expiring TURN
// credentials only. Firebase handles authentication and room membership.
const origins=new Set([
 'https://yaei-wild-camp-922.web.app',
 'https://yaei-wild-camp-922.firebaseapp.com',
 'https://motsu922.github.io'
])
const root='projects/yaei-wild-camp-922/databases/(default)/documents'
const turnURLs=new Set([
 'turn:turn.cloudflare.com:3478?transport=udp',
 'turn:turn.cloudflare.com:3478?transport=tcp',
 'turns:turn.cloudflare.com:5349?transport=tcp',
 'turn:turn.cloudflare.com:443?transport=udp',
 'turn:turn.cloudflare.com:80?transport=tcp',
 'turns:turn.cloudflare.com:443?transport=tcp'
])
const maxBytes=256

async function requestBody(request){
 if(!request.body||Number(request.headers.get('content-length'))>maxBytes)return null
 const reader=request.body.getReader()
 const bytes=new Uint8Array(maxBytes)
 let size=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if(size+value.length>maxBytes){await reader.cancel();return null}
   bytes.set(value,size)
   size+=value.length
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
 }catch{return null}
 finally{reader.releaseLock()}
}

async function post(url,authorization,payload){
 const response=await fetch(url,{
  method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
  headers:{Authorization:authorization,'Content-Type':'application/json'},
  body:JSON.stringify(payload)
 })
 if(!response.ok)return null
 return response.json()
}

async function authorized(room,slot,authorization){
 // The status path is never writable. Only the live host and the given
 // guest can get it. A 404 or a permission error proves no membership.
 const path=root+'/zRooms/'+room+'/status/relay'+slot
 const rows=await post('https://firestore.googleapis.com/v1/'+root+':batchGet',
  authorization,{documents:[path]})
 return Array.isArray(rows)&&rows.length===1&&rows[0]?.missing===path&&
  !('found' in rows[0])&&!('error' in rows[0])
}

async function issue(env){
 const data=await post('https://rtc.live.cloudflare.com/v1/turn/keys/'+env.TURN_KEY_ID+
  '/credentials/generate-ice-servers','Bearer '+env.TURN_KEY_API_TOKEN,{ttl:600})
 if(!Array.isArray(data?.iceServers))return []
 const servers=[]
 for(const item of data.iceServers){
  if(!Array.isArray(item?.urls))continue
  const {username,credential}=item
  if(![username,credential].every(v=>typeof v==='string'&&v.trim()))continue
  const urls=[...new Set(item.urls.filter(url=>turnURLs.has(url)))]
  if(urls.length)servers.push({urls,username,credential})
 }
 return servers
}

async function limited(binding,value){
 // Keep IP addresses and invite codes out of counter keys.
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
 const key=btoa(String.fromCharCode(...new Uint8Array(digest)))
 return (await binding.limit({key}))?.success!==true
}

export default {
 async fetch(request,env){
  const headers=new Headers({'Cache-Control':'private, no-store','Vary':'Origin'})
  const reply=(status,body=null)=>new Response(body,{status,headers})
  try{
   const url=new URL(request.url)
   if(url.pathname!=='/ice'||url.search)return reply(404)
   const origin=request.headers.get('Origin')
   if(!origins.has(origin))return reply(403)
   headers.set('Access-Control-Allow-Origin',origin)
   if(request.method==='OPTIONS'){
    if(request.headers.get('Access-Control-Request-Method')!=='POST')return reply(405)
    headers.set('Access-Control-Allow-Methods','POST')
    headers.set('Access-Control-Allow-Headers','Authorization, Content-Type')
    return reply(204)
   }
   if(request.method!=='POST')return reply(405)
   if(env.TURN_ENABLED!=='true'||typeof env.TURN_KEY_ID!=='string'||
    !/^[A-Za-z0-9_-]{1,128}$/.test(env.TURN_KEY_ID)||
    typeof env.TURN_KEY_API_TOKEN!=='string'||!env.TURN_KEY_API_TOKEN.trim()||
    typeof env.IP_LIMIT?.limit!=='function'||typeof env.SEAT_LIMIT?.limit!=='function')return reply(503)
   const ip=request.headers.get('CF-Connecting-IP')
   if(!ip)return reply(403)
   if(await limited(env.IP_LIMIT,ip))return reply(429)
   if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415)
   const auth=request.headers.get('Authorization')
   if(!auth||!/^Bearer [A-Za-z0-9._-]{1,4096}$/.test(auth))return reply(401)
   const body=await requestBody(request)
   if(!body||Object.keys(body).length!==2||typeof body.room!=='string'||
    !/^[a-f0-9]{32}$/.test(body.room)||![1,2,3].includes(body.slot))return reply(400)
   const {room,slot}=body
   if(!await authorized(room,slot,auth))return reply(403)
   if(await limited(env.SEAT_LIMIT,room+'/'+slot))return reply(429)
   const iceServers=await issue(env)
   if(!iceServers.length)return reply(502)
   headers.set('Content-Type','application/json')
   return reply(200,JSON.stringify({iceServers}))
  }catch{
   // Do not echo or log credentials, invite links or upstream errors.
   return reply(503)
  }
 }
}
