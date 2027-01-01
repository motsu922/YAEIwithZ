// One account, all TURN keys and all SFU apps. Both share the same allowance.
// Analytics are sampled and delayed: this is an early stop signal, not an invoice.
const endpoint='https://api.cloudflare.com/client/v4/graphql'
const dayMs=86400000
const datasets={turn:'callsTurnUsageAdaptiveGroups',sfu:'callsUsageAdaptiveGroups'}

// Only fixed failure categories reach the operator's live log. Never log
// the response, request, identifiers, credentials, or any usage amount.
function requireValue(condition,category='invalid-report'){
 if(!condition){
  console.warn('relay-guard '+category)
  throw Error('Invalid usage report')
 }
}

function timestamp(ms){
 return new Date(ms).toISOString().slice(0,19)+'Z'
}

// Include the current UTC day and 31 previous dates even at month rollover.
// The live multi-day date_leq query missed current-day traffic. Use
// adjacent half-open UTC windows, advancing the last bound on every poll.
// Omitting dimensions gives one sum
// per window, not just the top key, session, or billing region.
function report(now){
 requireValue(Number.isSafeInteger(now)&&now>=0)
 const today=Math.floor(now/dayMs)*dayMs
 const first=today-31*dayMs,fields=[]
 for(let offset=0;offset<32;offset+=7){
  const from=first+offset*dayMs
  const start=timestamp(from),end=timestamp(Math.min(now+1000,from+7*dayMs))
  for(const [service,node] of Object.entries(datasets)){
   const alias=service+offset
   fields.push({alias,query:`${alias}: ${node}(limit: 1, filter: {datetime_geq: "${start}", datetime_lt: "${end}"}) { sum { egressBytes } }`})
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
 requireValue(response.status===200&&!response.redirected,'moq-http-'+response.status)
 const body=await response.json()
 requireValue(body?.success===true&&!body.error,'moq-response')
 requireValue(body.errors==null||(Array.isArray(body.errors)&&!body.errors.length),'moq-errors')
 const {count,total,cursor,cursors}=body.result_info??{}
 requireValue(Array.isArray(body.result),'moq-list')
 requireValue(count===body.result.length,'moq-count')
 // This is the unfiltered first page. On an empty account the live
 // API returns [] and count=0 but can omit the optional total.
 if(count>0)return true
 requireValue(!cursor&&!cursors?.after&&!cursors?.before&&!body.result_info.has_more,'moq-cursor')
 if(total==null||total==='0')return false
 requireValue(Number.isSafeInteger(total)&&total>=0,'moq-total')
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
  requireValue(response.status===200&&!response.redirected,'analytics-http-'+response.status)
  const result=await response.json()
  requireValue(!result.error&&result.success!==false,'analytics-response')
  requireValue(result.errors==null||(Array.isArray(result.errors)&&!result.errors.length),'analytics-query')
  const accounts=result.data?.viewer?.accounts
  requireValue(Array.isArray(accounts)&&accounts.length===1,'analytics-account')
  const [account]=accounts
  let total=0
  for(const {alias} of fields){
   // Only an explicitly returned empty array means no usage for that
   // service and date range. A missing field or null sum is never zero.
   const rows=account[alias]
   requireValue(Array.isArray(rows)&&rows.length<=1,'analytics-rows')
   if(!rows.length)continue
   const bytes=rows[0]?.sum?.egressBytes
   requireValue(Number.isSafeInteger(bytes)&&bytes>=0,'analytics-units')
   total+=bytes
   requireValue(Number.isSafeInteger(total))
  }
  return total
 }catch{
  // Do not return upstream messages, credentials or partial byte counts.
  throw Error('Realtime usage unavailable')
 }
}
