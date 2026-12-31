import { mobilePushConfig } from './config.ts'
import { mobilePushHandler } from './handler.ts'

const config=mobilePushConfig(Deno.env.toObject())
const base=Deno.env.get('SUPABASE_URL')||''
// The function only accepts service-role scheduling with a distinct cron
// secret. No browser clients or arbitrary target parameters are accepted.
async function rpc(name:string,args:Record<string,unknown>):Promise<unknown>{
  if(!config.enabled)throw Error('MOBILE_PUSH_DISABLED')
  const response=await fetch(new URL('/rest/v1/rpc/'+name,base),{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{apikey:config.serviceKey,Authorization:'Bearer '+config.serviceKey,'Content-Type':'application/json'},
    body:JSON.stringify(args)
  })
  if(!response.ok)throw Error('MOBILE_PUSH_DATABASE_UNAVAILABLE')
  return response.json()
}
Deno.serve(mobilePushHandler({
  ...config,
  claim:(limit,platform,installations)=>rpc('claim_mobile_push',{p_limit:limit,p_platform:platform,p_installation_ids:installations}),
  async authorize(id,lease){return await rpc('authorize_mobile_push',{p_delivery_id:id,p_lease_id:lease})===true},
  async finish(id,lease,result){return await rpc('finish_mobile_push',{p_delivery_id:id,p_lease_id:lease,p_result:result})===true},
}))
