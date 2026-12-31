import { isUuid, type Platform, type Provider } from './handler.ts'
import { apnsSandboxProvider, fcmProvider } from './providers.ts'

export function mobilePushConfig(env:Record<string,string|undefined>){
  const platformProviders:Partial<Record<Platform,Provider>>={}
  const installations=new Set((env.MOBILE_PUSH_STAGING_INSTALLATIONS||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean))
  const projectRef=env.MOBILE_PUSH_STAGING_PROJECT_REF||''
  const serviceKey=env.SUPABASE_SERVICE_ROLE_KEY||'',cronSecret=env.MOBILE_PUSH_CRON_SECRET||''
  const enabled=env.MOBILE_PUSH_MODE==='staging'&&/^[a-z0-9]{20}$/.test(projectRef)&&
    env.SUPABASE_URL==='https://'+projectRef+'.supabase.co'&&
    installations.size>0&&installations.size<=100&&[...installations].every(isUuid)&&
    serviceKey.length>=32&&cronSecret.length>=32&&serviceKey!==cronSecret
  if(enabled){
    const fcm=fcmProvider({project:env.MOBILE_PUSH_FCM_STAGING_PROJECT||'',bearer:env.MOBILE_PUSH_FCM_BEARER||''})
    const apns=apnsSandboxProvider({topic:env.MOBILE_PUSH_APNS_SANDBOX_TOPIC||'',bearer:env.MOBILE_PUSH_APNS_SANDBOX_BEARER||''})
    if(fcm)platformProviders.android=fcm
    if(apns)platformProviders.ios=apns
  }
  return {enabled:enabled&&Object.keys(platformProviders).length>0,serviceKey,cronSecret,installations,providers:platformProviders}
}
