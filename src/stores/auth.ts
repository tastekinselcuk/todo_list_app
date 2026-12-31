import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { supabase, createReauthenticationClient, authSessionStorage, getLoginProviders, nativeAuthFlow, createWebPasswordRecoveryClient, type LoginProvider } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import { isValidAvatarUrl, validAvatarTone, validAvatarUrl, type AvatarTone } from '@/lib/accountProfile'

export interface AuthUser {
  id: string
  email: string
  createdAt: string
  displayName: string
  avatarTone: AvatarTone
  avatarUrl: string
  emailVerified: boolean
  pendingEmail: string
  lastSignInAt: string
}

function accountInputFailure(error: unknown) {
  const value=error as { code?:string; message?:string; status?:number }
  const codes:Record<string,string>={
    invalid_credentials:'AUTH_INVALID_CREDENTIALS',email_not_confirmed:'AUTH_EMAIL_NOT_CONFIRMED',
    email_exists:'AUTH_EMAIL_EXISTS',user_already_exists:'AUTH_EMAIL_EXISTS',weak_password:'AUTH_WEAK_PASSWORD',
    signup_disabled:'AUTH_SIGNUP_DISABLED',over_email_send_rate_limit:'AUTH_RATE_LIMIT',
    over_request_rate_limit:'AUTH_RATE_LIMIT',email_address_invalid:'AUTH_EMAIL_INVALID',
  }
  return codes[value?.code||''] || (value?.status===429?'AUTH_RATE_LIMIT':
    /AUTH_STORAGE_UNAVAILABLE/.test(value?.message||'')?'AUTH_STORAGE_UNAVAILABLE':
    /network|fetch|timeout/i.test(value?.message||'')?'AUTH_NETWORK':'AUTH_FAILED')
}
function mapUser(value: User): AuthUser {
  return { id: value.id, email: value.email || '', createdAt: value.created_at,
    displayName: String(value.user_metadata?.full_name || value.user_metadata?.name || ''),
    avatarTone: validAvatarTone(value.user_metadata?.avatar_tone),
    avatarUrl: validAvatarUrl(value.user_metadata?.avatar_url || value.user_metadata?.picture),
    emailVerified: Boolean(value.email_confirmed_at),
    pendingEmail: value.new_email || '', lastSignInAt: value.last_sign_in_at || '' }
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const isLoading = ref(false)
  const loginProviders=ref<LoginProvider[]>([]),oauthProvider=ref<LoginProvider|null>(null)
  let providerRequest:Promise<void>|undefined,providersLoaded=false
  let nativeLinkBusy = false
  const isWebRecoveryRoute=()=>!nativeAuthFlow&&typeof window!=='undefined'&&window.location?.pathname==='/reset-password'
  const nativeRecoveryPending = ref(isWebRecoveryRoute()), nativeRecoveryReady = ref(false)
  let webRecoveryClient:Awaited<ReturnType<typeof createWebPasswordRecoveryClient>>|null=null
  let webRecoveryExpires=0
  function exitWebRecoveryRoute(){
    if(!isWebRecoveryRoute())return
    window.history.replaceState(window.history.state,'','/')
  }
  const nativeEmailFlowsEnabled = !nativeAuthFlow || nativeAuthFlow.enabled
  const nativeSignupConfirmationInBrowser = Boolean(nativeAuthFlow && !nativeAuthFlow.enabled)
  const nativePasswordResetViaWeb = nativeSignupConfirmationInBrowser
  let nativeRestoreChecking=Boolean(nativeAuthFlow)
  let recoveryUserId:string|null=null
  let nativeRecoveryEventUser:string|null=null
  function loadLoginProviders(){
    if(providerRequest)return providerRequest
    if(providersLoaded)return Promise.resolve()
    providerRequest=Promise.resolve().then(async()=>{
      try{loginProviders.value=nativeAuthFlow && !nativeAuthFlow.enabled ? [] : await getLoginProviders();providersLoaded=true}catch{/* Email login remains available if discovery fails. */}
    }).finally(()=>{providerRequest=undefined})
    return providerRequest
  }
  function resetOAuth(){if(oauthProvider.value){oauthProvider.value=null;isLoading.value=false}}
  function consumeOAuthError(){
    const url=new URL(window.location.href),hash=new URLSearchParams(url.hash.slice(1))
    const code=url.searchParams.get('error')||hash.get('error')
    if(!code)return ''
    for(const key of ['error','error_code','error_description']){url.searchParams.delete(key);hash.delete(key)}
    url.hash=hash.toString();window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)
    return code==='access_denied'?'oauthCancelled':'oauthFailed'
  }
  const accountBusy = ref(false)
  let accountGeneration = 0
  const error = ref<string | null>(null)
  const isAuthenticated = computed(() => !!user.value && !nativeRecoveryPending.value && !nativeRestoreChecking)
  let authSubscription: { unsubscribe(): void } | undefined
  let authGeneration = 0
  let authEventRevision = 0
  let initialization: Promise<void> | undefined
  const sessionPersistent = ref(true)
  function updatePersistence() { sessionPersistent.value = authSessionStorage?.persistent ?? true }

  // Initialize auth state
  const initializeAuth = () => {
    if (initialization) return initialization
    initialization = restoreAuth().finally(() => { initialization = undefined })
    return initialization
  }
  const restoreAuth = async () => {
    const generation = authGeneration
    void loadLoginProviders()
    if(isWebRecoveryRoute()){await restoreWebRecovery();return}
    try {
      const restricted = nativeAuthFlow ? await nativeAuthFlow.readRecovery() : null
      nativeRecoveryPending.value=Boolean(restricted)
      nativeRecoveryReady.value=false;recoveryUserId=null
      // A valid cached SDK session restores the client UI. Temporary network
      // failures must not be treated as sign-out; RPC/RLS still validate access.
      const cached = typeof supabase.auth.getSession === 'function' ? await supabase.auth.getSession() : null
      if (generation !== authGeneration) return
      updatePersistence()
      nativeRestoreChecking=false
      if(restricted){
        user.value=null
        const candidate=cached?.data.session?.user
        if(restricted.intent==='recovery'&&candidate&&restricted.verifiedUserId===candidate.id&&restricted.expires>Date.now()&&candidate.email?.trim().toLowerCase()===restricted.email){
          recoveryUserId=candidate.id;nativeRecoveryReady.value=true
        }
        return
      }
      if (cached?.data.session?.user) user.value = mapUser(cached.data.session.user)
      // No remote validation call is necessary on the signed-out login screen.
      if (cached && !cached.data.session) { user.value = null; return }
      const revision = authEventRevision
      const { data: { user: supabaseUser }, error: sessionError } = await supabase.auth.getUser()
      if (generation !== authGeneration || revision !== authEventRevision) return
      if (sessionError) {
        if ([401,403].includes(sessionError.status ?? 0) || ['bad_jwt','session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(sessionError.code ?? '')) {
          user.value = null
          // Invalidate the SDK session as well as the view. Otherwise a later
          // visibility event could restore this definitively rejected account.
          try { await supabase.auth.signOut({ scope: 'local' }) } catch { /* The rejected UI remains signed out. */ }
        }
        error.value = sessionError.message
        return
      }
      if (supabaseUser) {
        user.value = mapUser(supabaseUser)
      } else {
        user.value = null
      }
    } catch (err) {
      if(nativeAuthFlow && nativeRestoreChecking){nativeRecoveryPending.value=true;nativeRecoveryReady.value=false;user.value=null}
      nativeRestoreChecking=false
      error.value = 'AUTH_INITIALIZATION_FAILED'
    }
  }

  async function restoreWebRecovery(){
    nativeRecoveryPending.value=true;nativeRecoveryReady.value=false;user.value=null
    recoveryUserId=null;webRecoveryExpires=0
    try{
      const url=new URL(window.location.href),code=url.searchParams.get('code')
      // Consume the visible URL immediately; a refreshed page restarts safely.
      window.history.replaceState(window.history.state,'','/reset-password')
      if(!code||!(/^[A-Za-z0-9_-]{1,1024}$/).test(code)||url.hash||
         url.searchParams.getAll('code').length!==1||[...url.searchParams.keys()].some(k=>k!=='code'))throw Error('RECOVERY_UNAVAILABLE')
      // Never replace a pre-existing main account session. Cancel and retry
      // with a signed-out browser rather than mixing two account identities.
      const cached=await supabase.auth.getSession()
      if(cached.error||cached.data.session)throw Error('RECOVERY_UNAVAILABLE')
      const client=await createWebPasswordRecoveryClient()
      webRecoveryClient=client
      let eventUser:string|null=null
      const listener=client.auth.onAuthStateChange((event,session)=>{
        if(event==='PASSWORD_RECOVERY')eventUser=session?.user.id||null
      })
      try{
        const {data,error:failure}=await client.auth.exchangeCodeForSession(code)
        if(failure||!data.session||!data.user||eventUser!==data.user.id||data.session.user.id!==data.user.id)throw Error('RECOVERY_UNAVAILABLE')
        recoveryUserId=data.user.id;webRecoveryExpires=Date.now()+10*60*1000;nativeRecoveryReady.value=true
      }finally{listener.data.subscription.unsubscribe()}
    }catch{
      nativeRecoveryReady.value=false;recoveryUserId=null;webRecoveryExpires=0
      try{await webRecoveryClient?.auth.signOut({scope:'local'})}catch{/* In-memory session never leaves this recovery client. */}
      webRecoveryClient=null
    }
  }

  // Subscribe to auth state changes
  const setupAuthListener = () => {
    authSubscription?.unsubscribe()
    const result = supabase.auth.onAuthStateChange((event, session) => {
      authEventRevision++
      if (event === 'SIGNED_OUT' || (user.value && session?.user && user.value.id !== session.user.id)) authGeneration++
      // Shared storage is already committed by the SDK. Rewriting a received
      // broadcast here could resurrect a signed-out session or stale token.
      updatePersistence()
      if(!nativeAuthFlow && nativeRecoveryPending.value)return
      if(nativeAuthFlow && (nativeRestoreChecking || nativeRecoveryPending.value)){if(event==='PASSWORD_RECOVERY'&&nativeRecoveryPending.value)nativeRecoveryEventUser=session?.user.id||null;return}
      const supabaseUser = session?.user
      if(event==='SIGNED_IN'||event==='SIGNED_OUT')resetOAuth()
      if (supabaseUser) {
        user.value = mapUser(supabaseUser)
      } else {
        user.value = null
      }
    })
    const subscription = result?.data?.subscription
    authSubscription = subscription
    return () => { subscription?.unsubscribe(); if (authSubscription === subscription) authSubscription = undefined }
  }

  // Sign up
  const signup = async (email: string, password: string) => {
    if(isLoading.value || nativeLinkBusy || nativeRecoveryPending.value || user.value)return {success:false,message:'AUTH_BUSY'}
    isLoading.value = true
    error.value = null
    try {
      const submit = async (redirectTo:string) => {
        const {error:supabaseError} = await supabase.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}})
        if (supabaseError) throw supabaseError
      }
      if(nativeAuthFlow?.enabled)await nativeAuthFlow.startSignup(submit)
      else if(nativeAuthFlow){
        // The project verifies the email on its own server before redirecting.
        // No unverified native callback is accepted; the user returns to the
        // app and signs in explicitly after confirming their email.
        await nativeAuthFlow.invalidate()
        await submit(nativeAuthFlow.signupConfirmationUrl)
      }else await submit(new URL('/', window.location.origin).href)
      
      return { success: true, persistent: authSessionStorage?.persistent ?? true, message: 'Signup successful! Check your email for confirmation.' }
    } catch (err) {
      error.value = accountInputFailure(err)
      return { success: false, message: error.value }
    } finally {
      isLoading.value = false
    }
  }

  // Sign in
  const login = async (email: string, password: string) => {
    if(nativeAuthFlow && (nativeLinkBusy || nativeRecoveryPending.value))return {success:false,message:'AUTH_BUSY'}
    const generation = ++authGeneration
    isLoading.value = true
    error.value = null
    try {
      if(nativeAuthFlow)await nativeAuthFlow.invalidate()
      const { data, error: supabaseError } = await supabase.auth.signInWithPassword({ email, password })
      if (supabaseError) throw supabaseError
      if (generation !== authGeneration) return { success: false, message: 'SESSION_CHANGED' }
      
      user.value = data.user ? mapUser(data.user) : null
      return { success: true, persistent: authSessionStorage?.persistent ?? true }
    } catch (err) {
      error.value = accountInputFailure(err)
      return { success: false, message: error.value }
    } finally {
      isLoading.value = false
    }
  }

  async function loginWithProvider(provider:LoginProvider){
    if(isLoading.value||oauthProvider.value||nativeLinkBusy)return {success:false,message:'OAUTH_BUSY'}
    if(nativeAuthFlow && (!nativeAuthFlow.enabled || user.value || nativeRecoveryPending.value))return {success:false,message:'OAUTH_UNAVAILABLE'}
    if(!['google','github'].includes(provider))return {success:false,message:'OAUTH_UNAVAILABLE'}
    await loadLoginProviders()
    if(!loginProviders.value.includes(provider))return {success:false,message:'OAUTH_UNAVAILABLE'}
    if(isLoading.value||oauthProvider.value||nativeLinkBusy)return {success:false,message:'OAUTH_BUSY'}
    const generation=++authGeneration
    isLoading.value=true;oauthProvider.value=provider;error.value=null
    let redirecting=false
    try{
      if(nativeAuthFlow){
        await nativeAuthFlow.startProvider(provider,async redirectTo=>{
          const {error:failure,data}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo,skipBrowserRedirect:true}})
          if(failure)throw failure
          if(generation!==authGeneration)throw Error('SESSION_CHANGED')
          return data?.url||null
        })
      }else{
        const {error:failure}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo:window.location.origin+window.location.pathname}})
        if(failure)throw failure
      }
      if(generation!==authGeneration)return {success:false,message:'SESSION_CHANGED'}
      redirecting=true
      return {success:true}
    }catch(failure){error.value=nativeAuthFlow?'OAUTH_FAILED':(failure as Error).message;return {success:false,message:'OAUTH_FAILED'}}
    finally{if(!redirecting)resetOAuth()}
  }

  // Native browser callbacks arrive through the OS verified-link lifecycle,
  // not window.location. Caller must initialize the store before delivery.
  async function handleNativeUrl(raw: string) {
    if(!nativeAuthFlow)return {kind:'ignored' as const}
    if(nativeLinkBusy||nativeRecoveryPending.value)return {kind:'duplicate' as const}
    nativeLinkBusy=true
    const flow = nativeAuthFlow
    try{
      const generation=authGeneration
      const result=await flow.handle(raw,user.value?.id||null,async(code,flowId,pending)=>{
        if(generation!==authGeneration||(pending.intent==='email-change'?user.value?.id!==pending.accountId:!!user.value))throw Error('SESSION_CHANGED')
        const restricted=pending.intent==='recovery'||pending.intent==='email-change'
        if(restricted){nativeRecoveryPending.value=true;nativeRecoveryReady.value=false;user.value=null;recoveryUserId=null;nativeRecoveryEventUser=null}
        const {error:failure,data}=await supabase.auth.exchangeCodeForSession(code,{flowId})
        if(failure||!data.session||!data.user)throw Error('OAUTH_FAILED')
        if(pending.intent==='recovery'){
          if(nativeRecoveryEventUser!==data.user.id||data.user.email?.trim().toLowerCase()!==pending.email)throw Error('RECOVERY_UNAVAILABLE')
          await flow.confirmRecovery(data.user.id,data.user.email||'')
          recoveryUserId=data.user.id;nativeRecoveryReady.value=true
        }else if(pending.intent==='email-change'){
          if(data.user.id!==pending.accountId)throw Error('SESSION_CHANGED')
          await flow.clearRecovery()
          nativeRecoveryPending.value=false;user.value=mapUser(data.user)
        }
      })
      if(result.kind.startsWith('auth-')) {
        resetOAuth()
        if(result.kind==='auth-failed'){
          error.value='OAUTH_FAILED'
          // A failed or interrupted exchange must not expose any session
          // potentially written by the SDK before returning its result.
          if(nativeRecoveryPending.value){nativeRecoveryReady.value=false;recoveryUserId=null}
          else {try{if(await nativeAuthFlow.readRecovery()){nativeRecoveryPending.value=true;user.value=null}}catch{nativeRecoveryPending.value=true;user.value=null}}
        }
        if(result.kind==='auth-cancelled')error.value='OAUTH_CANCELLED'
      }
      return result
    }finally{nativeLinkBusy=false}
  }
  async function cancelNativeRecovery(){
    if(!nativeAuthFlow){
      if(!nativeRecoveryPending.value||isLoading.value)return {success:false,message:'RECOVERY_UNAVAILABLE'}
      isLoading.value=true
      try{
        try{await webRecoveryClient?.auth.signOut({scope:'local'})}catch{/* Isolated memory only, no main session. */}
        webRecoveryClient=null;recoveryUserId=null;webRecoveryExpires=0;nativeRecoveryReady.value=false
        exitWebRecoveryRoute();nativeRecoveryPending.value=false
        await restoreAuth()
        return {success:true}
      }catch{return {success:false,message:'RECOVERY_UNAVAILABLE'}}
      finally{isLoading.value=false}
    }
    if(!nativeAuthFlow||!nativeRecoveryPending.value||isLoading.value||nativeLinkBusy)return {success:false,message:'RECOVERY_UNAVAILABLE'}
    isLoading.value=true
    try{
      const {error:failure}=await supabase.auth.signOut({scope:'local'})
      if(failure)throw failure
      await nativeAuthFlow.clearRecovery()
      await nativeAuthFlow.invalidate()
      user.value=null;recoveryUserId=null;nativeRecoveryReady.value=false;nativeRecoveryPending.value=false
      return {success:true}
    }catch{return {success:false,message:'RECOVERY_UNAVAILABLE'}}
    finally{isLoading.value=false}
  }
  async function completeNativeRecovery(password:string){
    if(!nativeAuthFlow){
      const client=webRecoveryClient,owner=recoveryUserId
      if(!nativeRecoveryPending.value||!nativeRecoveryReady.value||!client||!owner||webRecoveryExpires<=Date.now()||isLoading.value||password.length<8)return {success:false,message:'RECOVERY_UNAVAILABLE'}
      isLoading.value=true
      try{
        const session=await client.auth.getSession()
        if(session.error||session.data.session?.user.id!==owner||webRecoveryExpires<=Date.now())throw Error('RECOVERY_UNAVAILABLE')
        const {data,error:failure}=await client.auth.updateUser({password})
        if(failure||data.user?.id!==owner)throw Error('RECOVERY_UNAVAILABLE')
        const signedOut=await client.auth.signOut({scope:'local'})
        if(signedOut.error)throw signedOut.error
        webRecoveryClient=null;recoveryUserId=null;webRecoveryExpires=0;nativeRecoveryReady.value=false
        exitWebRecoveryRoute();nativeRecoveryPending.value=false;user.value=null
        return {success:true}
      }catch{return {success:false,message:'RECOVERY_UNAVAILABLE'}}
      finally{isLoading.value=false}
    }
    if(!nativeAuthFlow||!nativeRecoveryPending.value||!nativeRecoveryReady.value||!recoveryUserId||isLoading.value||nativeLinkBusy)return {success:false,message:'RECOVERY_UNAVAILABLE'}
    if(password.length<8)return {success:false,message:'PASSWORD_TOO_SHORT'}
    isLoading.value=true
    try{
      const record=await nativeAuthFlow.readRecovery()
      const {data:session,error:sessionError}=await supabase.auth.getSession()
      if(!record||record.intent!=='recovery'||record.verifiedUserId!==recoveryUserId||record.expires<=Date.now()||sessionError||session.session?.user.id!==recoveryUserId||session.session?.user.email?.trim().toLowerCase()!==record.email)throw Error('RECOVERY_UNAVAILABLE')
      const {error:failure,data}=await supabase.auth.updateUser({password})
      if(failure||data.user?.id!==recoveryUserId)throw Error('RECOVERY_UNAVAILABLE')
      // Never turn the recovery session into a normal app session. Require
      // fresh login with the new password after a successful local sign-out.
      const result=await supabase.auth.signOut({scope:'local'})
      if(result.error)throw result.error
      await nativeAuthFlow.clearRecovery()
      await nativeAuthFlow.invalidate()
      user.value=null;recoveryUserId=null;nativeRecoveryReady.value=false;nativeRecoveryPending.value=false
      return {success:true}
    }catch{return {success:false,message:'RECOVERY_UNAVAILABLE'}}
    finally{isLoading.value=false}
  }
  function handleNativeBrowserFinished(){if(nativeAuthFlow&&!nativeLinkBusy)resetOAuth()}

  // Sign out
  const logout = async (scope: 'local' | 'global' = 'local') => {
    if (accountBusy.value || nativeLinkBusy) return { success: false }
    accountGeneration++
    authGeneration++
    accountBusy.value = true
    error.value = null
    let nativeChat: ReturnType<typeof import('./chat')['useChatStore']> | undefined
    try {
      if(nativeAuthFlow){
        // Do not claim that an account was safely disconnected while pending
        // messages may survive in durable storage. Retry the bounded erase first.
        nativeChat=(await import('./chat')).useChatStore()
        if(!await nativeChat.clearNativeOutboxForLogout())throw Error('OUTBOX_STORAGE_UNAVAILABLE')
        await nativeAuthFlow.invalidate()
        // Revocation uses the still-current session; optional push never blocks logout.
        try{const push=await import('@/features/mobile/nativePush');await push.revokeNativePushBeforeSignout()}catch{/* Local and server-side sign-out still proceed. */}
      }
      const { error: supabaseError } = await supabase.auth.signOut({ scope })
      if (supabaseError) throw supabaseError
      user.value = null
      return { success: true }
    } catch (err) {
      nativeChat?.resumeNativeOutboxAfterLogoutFailure()
      error.value = (err as Error).message
      return { success: false }
    } finally {
      accountBusy.value = false
    }
  }

  // If native callbacks are not configured, start password recovery wholly
  // in the external first-party web flow, so its PKCE verifier remains there.
  async function openWebPasswordRecovery(){
    if(!nativeAuthFlow || nativeAuthFlow.enabled || isLoading.value || user.value || nativeLinkBusy || nativeRecoveryPending.value)return {success:false,message:'PASSWORD_RECOVERY_UNAVAILABLE_ON_MOBILE'}
    isLoading.value=true
    try { await nativeAuthFlow.openWebAccount();return {success:true} }
    catch { return {success:false,message:'PASSWORD_RECOVERY_UNAVAILABLE_ON_MOBILE'} }
    finally {isLoading.value=false}
  }

  async function openWebEmailSettings(){
    if(!nativeAuthFlow || nativeAuthFlow.enabled || accountBusy.value || nativeLinkBusy || nativeRecoveryPending.value || !user.value)return {success:false}
    const owner=user.value.id
    accountBusy.value=true
    try { await nativeAuthFlow.openWebAccount();return {success:user.value?.id===owner} }
    catch { return {success:false} }
    finally {accountBusy.value=false}
  }

  // Reset password
  const sendPasswordReset = async (email: string) => {
    if(nativeAuthFlow&&(!nativeAuthFlow.enabled||nativeRecoveryPending.value||nativeLinkBusy||user.value))return {success:false,message:'PASSWORD_RECOVERY_UNAVAILABLE_ON_MOBILE'}
    isLoading.value = true
    error.value = null
    try {
      const send=async(redirectTo:string)=>{
        const {error:supabaseError}=await supabase.auth.resetPasswordForEmail(email,{redirectTo})
        if(supabaseError)throw supabaseError
      }
      if(nativeAuthFlow)await nativeAuthFlow.startRecovery(email,send)
      else await send(`${window.location.origin}/reset-password`)
      return { success: true, message: 'Password reset email sent. Check your email.' }
    } catch (err) {
      error.value = accountInputFailure(err)
      return { success: false, message: error.value }
    } finally {
      isLoading.value = false
    }
  }

  async function updateAccount(operation: (id: string) => Promise<User | null>) {
    if (accountBusy.value || !user.value) return { success: false, message: 'ACCOUNT_BUSY' }
    const id = user.value.id, generation = ++accountGeneration
    accountBusy.value = true
    try {
      const updated = await operation(id)
      if (user.value?.id !== id || generation !== accountGeneration || (updated && updated.id !== id)) return { success: false, message: 'SESSION_CHANGED' }
      if (updated) user.value = mapUser(updated)
      return { success: true, message: '' }
    } catch (err) {
      const failure = err as { code?: string; message?: string }
      const codes: Record<string, string> = { weak_password: 'PASSWORD_POLICY', email_exists: 'EMAIL_TAKEN', user_already_exists: 'EMAIL_TAKEN', over_email_send_rate_limit: 'RATE_LIMIT', over_request_rate_limit: 'RATE_LIMIT', same_password: 'PASSWORD_UNCHANGED', reauthentication_not_valid: 'INVALID_CODE' }
      return { success: false, message: codes[failure.code || ''] || failure.message || 'SAVE_FAILED' }
    } finally { if (generation === accountGeneration) accountBusy.value = false }
  }
  async function verifyPassword(password: string, id: string) {
    const email = user.value?.email
    if (!email || !password || user.value?.id !== id) throw new Error('CURRENT_PASSWORD_REQUIRED')
    const client = createReauthenticationClient()
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password })
      if (error) { if (error.code === 'invalid_credentials') throw new Error('CURRENT_PASSWORD_INCORRECT'); throw error }
      if (data.user?.id !== id) throw new Error('CURRENT_PASSWORD_INCORRECT')
      if (user.value?.id !== id) throw new Error('SESSION_CHANGED')
    } finally {
      try { await client.auth.signOut({ scope: 'local' }) } catch { /* No persistent session. */ }
    }
  }
  const updateProfile = (displayName: string, avatarTone: AvatarTone, avatarUrl?: string) => updateAccount(async () => {
    if (!displayName.trim() || displayName.trim().length > 80) throw new Error('INVALID_NAME')
    if (avatarUrl !== undefined && !isValidAvatarUrl(avatarUrl)) throw new Error('INVALID_AVATAR_URL')
    const dataPayload: Record<string, unknown> = {
      full_name: displayName.trim(),
      avatar_tone: validAvatarTone(avatarTone),
    }
    // Profile photos are stored in public.profiles by the profile store. Keeping
    // base64 images in Auth metadata would embed them in the JWT and can make
    // authenticated Edge Function requests exceed gateway header limits.
    const { data, error } = await supabase.auth.updateUser({ data: dataPayload })
    if (error) throw error
    if (avatarUrl !== undefined && typeof supabase.auth.refreshSession === 'function') {
      const refreshed = await supabase.auth.refreshSession()
      if (!refreshed.error && refreshed.data.user) return refreshed.data.user
    }
    return data.user
  })
  const updateEmail = (email: string, password: string) => updateAccount(async id => {
    if(nativeAuthFlow&&(!nativeAuthFlow.enabled||nativeRecoveryPending.value||nativeLinkBusy))throw Error('EMAIL_CHANGE_UNAVAILABLE_ON_MOBILE')
    const value = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value === user.value?.email.toLowerCase()) throw new Error('INVALID_EMAIL')
    await verifyPassword(password, id)
    if (user.value?.id !== id) throw new Error('SESSION_CHANGED')
    let updated:User|null=null
    const send=async(redirectTo:string)=>{
      const { data, error } = await supabase.auth.updateUser({ email: value }, { emailRedirectTo: redirectTo })
      if(error)throw error
      updated=data.user
    }
    if(nativeAuthFlow)await nativeAuthFlow.startEmailChange(id,send)
    else await send(window.location.origin)
    return updated
  })
  const changePassword = (newPassword: string, currentPassword: string, nonce?: string) => updateAccount(async id => {
    if (newPassword.length < 8) throw new Error('PASSWORD_TOO_SHORT')
    if (newPassword === currentPassword) throw new Error('PASSWORD_UNCHANGED')
    await verifyPassword(currentPassword, id)
    if (user.value?.id !== id) throw new Error('SESSION_CHANGED')
    const { data, error } = await supabase.auth.updateUser({ password: newPassword, ...(nonce ? { nonce } : {}) })
    if (error?.code === 'reauthentication_needed') {
      const confirmation = await supabase.auth.reauthenticate()
      if (confirmation.error) throw confirmation.error
      throw new Error('REAUTHENTICATION_REQUIRED')
    }
    if (error) throw error
    return data.user
  })

  return {
    user, isLoading, accountBusy, error, isAuthenticated, sessionPersistent,
    initializeAuth, setupAuthListener, signup, login, logout, sendPasswordReset, changePassword, updateProfile, updateEmail,
    loginProviders,oauthProvider,loadLoginProviders,loginWithProvider,resetOAuth,consumeOAuthError,handleNativeUrl,handleNativeBrowserFinished,nativeRecoveryPending,nativeRecoveryReady,nativeEmailFlowsEnabled,nativeSignupConfirmationInBrowser,nativePasswordResetViaWeb,openWebPasswordRecovery,openWebEmailSettings,completeNativeRecovery,cancelNativeRecovery
  }
})
