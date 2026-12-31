import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { readonly, ref } from 'vue'
import { authSessionStorage, authStorageKey, supabase } from '@/lib/supabase'
import { createPushController, type PushState } from './nativePushController'

export const NATIVE_PUSH_REFRESH = 'pomodolist:native-push-refresh'
export const NATIVE_PUSH_OPEN = 'pomodolist:native-push-open'
const platform=Capacitor.getPlatform()
export const nativePushConfigured=import.meta.env.VITE_NATIVE_PUSH_ENABLED==='true'&&
  Capacitor.isNativePlatform()&&Capacitor.isPluginAvailable('PushNotifications')&&(platform==='android'||platform==='ios')
const state=ref<PushState>(nativePushConfigured?'disabled':'unavailable')
export const nativePushState=readonly(state)
const key=authStorageKey+'-native-push'
const controller=createPushController({
  read:()=>authSessionStorage.getItem(key),
  write:value=>authSessionStorage.setItem(key,value),
  randomId:()=>crypto.randomUUID(),
  permission:async()=>(await PushNotifications.checkPermissions()).receive,
  requestPermission:async()=>(await PushNotifications.requestPermissions()).receive,
  register:()=>PushNotifications.register(),unregister:()=>PushNotifications.unregister(),
  save:async(owner,id,generation,token)=>{
    // Compare-only expected user argument is also enforced by backend.
    const {data,error}=await supabase.rpc('register_mobile_push',{p_expected_user_id:owner,p_installation_id:id,p_platform:platform,p_generation:generation,p_token:token})
    return !error&&data===true
  },
  revoke:async(owner,id,generation)=>{
    const {data,error}=await supabase.rpc('revoke_mobile_push',{p_expected_user_id:owner,p_installation_id:id,p_generation:generation})
    return !error&&data===true
  },
  state:value=>{state.value=value},
  signal:openInbox=>{
    // No sender/route/link/message IDs or display payload are trusted.
    window.dispatchEvent(new Event(openInbox?NATIVE_PUSH_OPEN:NATIVE_PUSH_REFRESH))
  },
})
let setup:Promise<boolean>|undefined
function install() {
  if(!nativePushConfigured)return Promise.resolve(false)
  if(setup)return setup
  setup=(async()=>{
    const handles:PluginListenerHandle[]=[]
    try {
      handles.push(await PushNotifications.addListener('registration', token=>{void controller.onToken(token.value)}))
      handles.push(await PushNotifications.addListener('registrationError',()=>controller.onRegistrationError()))
      handles.push(await PushNotifications.addListener('pushNotificationReceived',()=>controller.onSignal(false)))
      handles.push(await PushNotifications.addListener('pushNotificationActionPerformed',()=>controller.onSignal(true)))
      window.addEventListener('pomodolist:mobile-resume',()=>{void controller.recheck()})
      return true
    } catch {
      await Promise.allSettled(handles.map(handle=>handle.remove()))
      state.value='unavailable';return false
    }
  })()
  return setup
}
/** Call after auth/MFA readiness is known. Null on account disposal/signout. */
export async function setNativePushAccount(uid:string|null){if(await install())await controller.setAccount(uid)}
/** User click only; neither initialization nor lifecycle events request permission. */
export async function enableNativePush(){if(await install())await controller.enable()}
export async function disableNativePush(){if(await install())await controller.disable()}
/** Call before signing out, while the old account can still revoke its own registration. */
export const revokeNativePushBeforeSignout=disableNativePush
