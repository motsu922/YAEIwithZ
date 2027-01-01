// One account, all TURN keys and all SFU apps. Both share the same allowance.
// Analytics are sampled and delayed: this is an early stop signal, not an invoice.
const endpoint='https://api.cloudflare.com/client/v4/graphql'
const dayMs=86400000
const datasets={turn:'callsTurnUsageAdaptiveGroups',sfu:'callsUsageAdaptiveGroups'}

function requireValue(condition){
 if(!condition)throw Error('Invalid usage report')
}

function date(ms){
 return new Date(ms).toISOString().slice(0,10)
}

// Include the current UTC day and 31 previous dates even at month rollover.
// The API's date bounds are inclusive. Omitting dimensions gives one sum
// per window, not just the top key, session, or billing region.
function report(now){
 requireValue(Number.isSafeInteger(now)&&now>=0)
 const today=Math.floor(now/dayMs)*dayMs
 const first=today-31*dayMs,fields=[]
 for(let offset=0;offset<32;offset+=7){
  const from=first+offset*dayMs
  const start=date(from),end=date(Math.min(today,from+6*dayMs))
  for(const [service,node] of Object.entries(datasets)){
   const alias=service+offset
   fields.push({alias,query:`${alias}: ${node}(limit: 1, filter: {date_geq: "${start}", date_leq: "${end}"}) { sum { egressBytes } }`})
  }
 }
 return fields
}

function credentials({CF_ACCOUNT_ID:accountTag,CF_ANALYTICS_TOKEN:token}){
 requireValue(typeof accountTag==='string'&&/^[a-f0-9]{32}$/i.test(accountTag))
 requireValue(typeof token==='string'&&/^[\x21-\x7e]{1,4096}$/.test(token))
 return {accountTag,token}
}

// The checkout includes MoQ in the shared allowance. Its relay list can
// establish absence, but does not provide usable historical egress totals.
export async function hasMoQ(env){
 const {accountTag,token}=credentials(env)
 const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+accountTag+'/moq/relays',{
  method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(4000),
  headers:{Authorization:'Bearer '+token}
 })
 requireValue(response.status===200&&!response.redirected)
 const body=await response.json()
 requireValue(body?.success===true&&!body.error)
 requireValue(body.errors==null||(Array.isArray(body.errors)&&!body.errors.length))
 const {count,total}=body.result_info??{}
 requireValue(Array.isArray(body.result)&&count===body.result.length)
 requireValue(Number.isSafeInteger(total)&&total>=count)
 return total>0
}

export async function readUsage(env,nowMs=Date.now()){
 try{
  const {accountTag,token}=credentials(env)
  const fields=report(nowMs)
  const query=`query RealtimeUsage($accountTag: String!) {
   viewer { accounts(filter: {accountTag: $accountTag}) {
    ${fields.map(field=>field.query).join('\n')}
   } }
  }`
  const response=await fetch(endpoint,{
   method:'POST',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(4000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({query,variables:{accountTag}})
  })
  requireValue(response.status===200&&!response.redirected)
  const result=await response.json()
  requireValue(!result.error&&result.success!==false)
  requireValue(result.errors==null||(Array.isArray(result.errors)&&!result.errors.length))
  const accounts=result.data?.viewer?.accounts
  requireValue(Array.isArray(accounts)&&accounts.length===1)
  const [account]=accounts
  let total=0
  for(const {alias} of fields){
   // Only an explicitly returned empty array means no usage for that
   // service and date range. A missing field or null sum is never zero.
   const rows=account[alias]
   requireValue(Array.isArray(rows)&&rows.length<=1)
   if(!rows.length)continue
   const bytes=rows[0]?.sum?.egressBytes
   requireValue(Number.isSafeInteger(bytes)&&bytes>=0)
   total+=bytes
   requireValue(Number.isSafeInteger(total))
  }
  return total
 }catch{
  // Do not return upstream messages, credentials or partial byte counts.
  throw Error('Realtime usage unavailable')
 }
}
