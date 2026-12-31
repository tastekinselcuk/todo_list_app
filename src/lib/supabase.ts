import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createSharedAuthStorage } from './authStorage'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { createNativeAuthStorage, type NativeAuthPlugin } from './nativeAuthStorage'
import { createNativeAuthLinks } from './nativeAuthLinks'
import type { Database } from './database.types'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase URL or Anon Key. Check your .env.local file.')
}

export const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
const nativePlatform = Capacitor.isNativePlatform()
const browserRecoveryPage = !nativePlatform && typeof window!=='undefined' && window.location.pathname==='/reset-password'
export const authSessionStorage = nativePlatform
  ? createNativeAuthStorage(registerPlugin<NativeAuthPlugin>('SecureAuthStorage'), authStorageKey)
  : createSharedAuthStorage(undefined, undefined, undefined, authStorageKey)
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { storage: authSessionStorage, storageKey: authStorageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: !nativePlatform && !browserRecoveryPage, flowType: 'pkce', ...(nativePlatform ? { experimental: { appendPkceFlowIdToRedirects: true } } : {}) },
})

export const nativeAuthFlow = nativePlatform ? createNativeAuthLinks({
  origin: import.meta.env.VITE_NATIVE_LINK_ORIGIN,
  authEnabled: import.meta.env.VITE_NATIVE_AUTH_ENABLED === 'true',
  supabaseUrl, storage: authSessionStorage, storageKey: authStorageKey,
  open: async url => { const { Browser } = await import('@capacitor/browser'); await Browser.open({ url }) },
  close: async () => { const { Browser } = await import('@capacitor/browser'); await Browser.close() },
}) : null

// One SDK instance and one session; typed contracts can be adopted incrementally
// without pretending existing dynamic workspace proxies are already typed.
export const typedSupabase = supabase as SupabaseClient<Database>

export type LoginProvider = 'google' | 'github'
// Read public Auth configuration; show only providers enabled on the server.
export async function getLoginProviders():Promise<LoginProvider[]> {
  const response=await fetch(`${supabaseUrl.replace(/\/$/,'')}/auth/v1/settings`,{headers:{apikey:supabaseAnonKey},signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw new Error('PROVIDERS_UNAVAILABLE')
  const settings=await response.json()
  return (['google','github'] as const).filter(provider=>settings.external?.[provider]===true)
}

// Password verification must not replace the application session.
export function createReauthenticationClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { storageKey: `${authStorageKey}-reauth-${crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

// Browser password recovery uses a short-lived, in-memory Auth client. Its
// session and events are never persisted or broadcast under the main auth key.
// The existing same-browser PKCE verifier is required and consumed once.
export async function createWebPasswordRecoveryClient() {
  if (nativePlatform || !browserRecoveryPage) throw Error('RECOVERY_UNAVAILABLE')
  const key=authStorageKey+'-code-verifier'
  const raw=await authSessionStorage.getItem(key)
  if(!raw)throw Error('RECOVERY_UNAVAILABLE')
  let verifier:unknown
  try { verifier=JSON.parse(raw) } catch { throw Error('RECOVERY_UNAVAILABLE') }
  if(typeof verifier!=='string'||!/^[A-Za-z0-9._~-]{43,128}\/recovery$/.test(verifier))throw Error('RECOVERY_UNAVAILABLE')
  await authSessionStorage.removeItem(key)
  const isolatedKey=authStorageKey+'-web-recovery-'+crypto.randomUUID()
  const memory=new Map<string,string>([[isolatedKey+'-code-verifier',raw]])
  return createClient(supabaseUrl,supabaseAnonKey,{
    auth:{storageKey:isolatedKey,storage:{getItem:name=>memory.get(name)??null,setItem:(name,value)=>{memory.set(name,value)},removeItem:name=>{memory.delete(name)}},
      persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce'},
  })
}
