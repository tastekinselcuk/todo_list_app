import type { Claim, Provider } from './handler.ts'
type Fetch = typeof fetch
const TITLE='Pomodolist'
const NOTICE='Yeni bildirim / New notification'
const TIMEOUT=5000
function validBearer(value:string){return value.length>=20&&value.length<=4096&&!/\s/.test(value)}
async function boundedJson(response:Response):Promise<Record<string,unknown>>{
  if(!response.body)return {}
  const reader=response.body.getReader()
  let bytes=0, text=''
  const decoder=new TextDecoder()
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>16384){await reader.cancel();return {}}
      text+=decoder.decode(value,{stream:true})
    }
    const result=JSON.parse(text+decoder.decode())
    return result&&typeof result==='object'&&!Array.isArray(result)?result:{}
  }catch{return {}}finally{reader.releaseLock()}
}
export function fcmProvider(config:{project:string;bearer:string},request:Fetch=fetch):Provider|null{
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.project)||!validBearer(config.bearer))return null
  const url='https://fcm.googleapis.com/v1/projects/'+config.project+'/messages:send'
  return async(claim:Claim)=>{
    if(claim.platform!=='android')return 'cancelled'
    // token is server-only; custom payload contains only a notification ID.
    // No message body, sender ID, user ID, access secret, route or URL.
    const response=await request(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(TIMEOUT),
      headers:{Authorization:'Bearer '+config.bearer,'Content-Type':'application/json'},
      body:JSON.stringify({message:{token:claim.token,notification:{title:TITLE,body:NOTICE},
        data:{notification_id:claim.payload.notification_id},
        android:{ttl:'60s',notification:{tag:claim.payload.notification_id}}}})})
    if(response.ok)return 'sent'
    const failure=await boundedJson(response)
    const details=(failure.error as {details?:unknown[]}|undefined)?.details
    if(Array.isArray(details)&&details.some(item=>typeof item==='object'&&!!item&&
      (item as Record<string,unknown>)['@type']==='type.googleapis.com/google.firebase.fcm.v1.FcmError'&&
      (item as Record<string,unknown>).errorCode==='UNREGISTERED'))return 'invalid'
    // Auth, project configuration and network errors do not invalidate the
    // device token. Bounded database retries decide eventual disposition.
    return 'retry'
  }
}
export function apnsSandboxProvider(config:{topic:string;bearer:string},request:Fetch=fetch):Provider|null{
  if(!/^[A-Za-z0-9.-]{5,160}$/.test(config.topic)||!validBearer(config.bearer))return null
  return async(claim:Claim)=>{
    if(claim.platform!=='ios')return 'cancelled'
    // Apple tokens are opaque hexadecimal byte encodings; never construct a
    // URL from arbitrary path/query characters.
    if(!/^[a-fA-F0-9]{32,512}$/.test(claim.token)||claim.token.length%2!==0)return 'invalid'
    const response=await request('https://api.sandbox.push.apple.com/3/device/'+claim.token,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(TIMEOUT),
      headers:{Authorization:'bearer '+config.bearer,'Content-Type':'application/json','apns-topic':config.topic,
        'apns-push-type':'alert','apns-priority':'10','apns-id':claim.delivery_id,
        'apns-expiration':String(Math.floor(Date.now()/1000)+60),'apns-collapse-id':claim.payload.notification_id},
      body:JSON.stringify({aps:{alert:{title:TITLE,body:NOTICE}},notification_id:claim.payload.notification_id})})
    if(response.ok)return 'sent'
    const failure=await boundedJson(response)
    if(response.status===410&&failure.reason==='Unregistered'||response.status===400&&failure.reason==='BadDeviceToken')return 'invalid'
    // DeviceTokenNotForTopic can indicate deployment misconfiguration; don't
    // revoke a legitimate registration on a configuration error.
    return 'retry'
  }
}
