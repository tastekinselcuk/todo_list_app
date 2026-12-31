export type Platform = 'android' | 'ios'
export type DeliveryResult = 'sent' | 'retry' | 'invalid' | 'cancelled'
export type Claim = {
  delivery_id: string
  lease_id: string
  installation_id: string
  platform: Platform
  token: string
  payload: { notification_id: string }
}
export type Provider = (claim: Claim) => Promise<DeliveryResult>
export interface WorkerDependencies {
  enabled: boolean
  serviceKey: string
  cronSecret: string
  installations: ReadonlySet<string>
  providers: Partial<Record<Platform,Provider>>
  claim(limit:number,platform:Platform,installations:string[]):Promise<unknown>
  authorize(id:string,lease:string):Promise<boolean>
  finish(id:string,lease:string,result:DeliveryResult):Promise<boolean>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid=(value:unknown):value is string=>typeof value==='string'&&UUID.test(value)
function validateClaim(value:unknown, platform:Platform, installations:ReadonlySet<string>):Claim|null {
  if(typeof value!=='object'||!value)return null
  const item=value as Record<string,unknown>, payload=item.payload
  if(!isUuid(item.delivery_id)||!isUuid(item.lease_id)||!isUuid(item.installation_id)
    ||!installations.has(item.installation_id.toLowerCase())||item.platform!==platform
    ||typeof item.token!=='string'||item.token.length<20||item.token.length>4096
    ||typeof payload!=='object'||!payload||Array.isArray(payload)
    ||Object.keys(payload).length!==1||!isUuid((payload as Record<string,unknown>).notification_id))return null
  // Reconstruct explicitly: no arbitrary queue metadata or message content
  // can pass through the provider boundary.
  return {delivery_id:item.delivery_id,lease_id:item.lease_id,installation_id:item.installation_id,
    platform,token:item.token,payload:{notification_id:(payload as {notification_id:string}).notification_id}}
}
async function secureEqual(left:string,right:string):Promise<boolean>{
  if(!left||!right||left.length>4096||right.length>4096)return false
  const encoder=new TextEncoder()
  const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(left)),crypto.subtle.digest('SHA-256',encoder.encode(right))])
  let difference=0
  const aa=new Uint8Array(a),bb=new Uint8Array(b)
  for(let index=0;index<aa.length;index++)difference|=aa[index]^bb[index]
  return difference===0
}
function reply(body:Record<string,unknown>,status:number){
  return Response.json(body,{status,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}})
}
async function noBody(request:Request):Promise<boolean>{
  // Scheduled worker accepts no claimed IDs, arbitrary recipient or payload
  // from HTTP. Size bound also protects against unbounded body buffering.
  if(!request.body)return true
  const reader=request.body.getReader()
  try{
    let bytes=0,body=''
    const decoder=new TextDecoder()
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>2){await reader.cancel();return false}
      body+=decoder.decode(value,{stream:true})
    }
    body+=decoder.decode()
    return body===''||body==='{}'
  }catch{return false}finally{reader.releaseLock()}
}

export function mobilePushHandler(deps:WorkerDependencies){
  return async (request:Request):Promise<Response>=>{
    if(request.method!=='POST')return reply({error:'method_not_allowed'},405)
    if(!deps.enabled||deps.cronSecret.length<32||deps.serviceKey.length<32||!deps.installations.size||deps.installations.size>100)
      return reply({error:'disabled'},503)
    const authorization=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/)?.[1]||''
    const secret=request.headers.get('x-mobile-push-cron-secret')||''
    const [server,cron]=await Promise.all([secureEqual(authorization,deps.serviceKey),secureEqual(secret,deps.cronSecret)])
    if(!server||!cron)return reply({error:'unauthorized'},401)
    if(new URL(request.url).search||!await noBody(request))return reply({error:'invalid_request'},400)
    const platforms=(['android','ios'] as const).filter(p=>!!deps.providers[p])
    if(!platforms.length)return reply({error:'disabled'},503)
    const totals={claimed:0,sent:0,retry:0,invalid:0,cancelled:0,errors:0}
    // Limit each platform to only two claims per scheduled invocation. A
    // short transport timeout and per-claim authorization avoid stale leases.
    for(const platform of platforms){
      const send=deps.providers[platform]!
      let claimed:unknown
      try{claimed=await deps.claim(2,platform,[...deps.installations])}
      catch{totals.errors++;continue}
      if(!Array.isArray(claimed)||claimed.length>2){totals.errors++;continue}
      for(const value of claimed){
        const item=validateClaim(value,platform,deps.installations)
        if(!item){totals.errors++;continue}
        totals.claimed++
        let authorized:boolean
        try{authorized=await deps.authorize(item.delivery_id,item.lease_id)}
        catch{totals.errors++;continue}
        // The database determines current eligibility immediately before the
        // provider call. Unavailable/denied authorization never sends.
        let result:DeliveryResult='cancelled'
        if(authorized===true){
          try{
            const response=await send(item)
            result=response==='sent'||response==='retry'||response==='invalid'?response:'retry'
          }catch{result='retry'}
        }
        try{
          if(await deps.finish(item.delivery_id,item.lease_id,result)!==true){totals.errors++;continue}
          totals[result]++
        }catch{
          // A lease may expire after provider acceptance. Never falsely report
          // completion or include tokens/exception bodies in a response.
          totals.errors++
        }
      }
    }
    return reply(totals,totals.errors||totals.retry?503:200)
  }
}
