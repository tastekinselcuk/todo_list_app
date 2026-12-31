import { parseAppPath, type AppRoute } from './appRouter'

const FLOW = /^[a-zA-Z0-9_-]{8,64}$/
const CALLBACK = '/auth/mobile-callback'
// Existing first-party web account page: fixed at build time, never taken
// from a link, redirect parameter or account input. It is distinct from
// the optional native callback origin, which remains explicitly gated.
export const WEB_ACCOUNT_URL = 'https://pomodolist.netlify.app/'
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void>; removeItem(key: string): Promise<void> }
export type NativePending = { flowId: string; expires: number; intent: 'oauth' | 'signup' | 'recovery' | 'email-change'; accountId?: string; email?: string }
export type NativeRestricted = { flowId: string; email?: string; accountId?: string; verifiedUserId?: string; expires: number; intent: 'recovery' | 'email-change' }
export type NativeLinkResult =
  | { kind: 'ignored' | 'duplicate' | 'auth-completed' | 'auth-cancelled' | 'auth-failed' }
  | { kind: 'content'; route: AppRoute }

// Configuration is opt-in; never accept URL origins from a callback, user
// query parameter or localStorage. Association deployment is a release gate.
export function verifiedOrigin(raw?: string): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.pathname !== '/' || u.search || u.hash
      || !u.hostname.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)
      || u.hostname.endsWith('.local') || u.hostname === 'localhost') return null
    return u.origin
  } catch { return null }
}

export function createNativeAuthLinks(config: {
  origin?: string; authEnabled?: boolean; supabaseUrl: string; storage: Storage; storageKey: string
  open: (url: string) => Promise<void>; close: () => Promise<void>; now?: () => number
}) {
  const origin = verifiedOrigin(config.origin), callback = origin ? origin + CALLBACK : null
  const enabled = !!callback && config.authEnabled === true
  const pendingKey = config.storageKey + '-native-pending-flow'
  const recoveryKey = config.storageKey + '-native-recovery'
  const indexKey = config.storageKey + '-flows-code-verifier'
  const now = config.now || Date.now
  let activeCallback = false
  let lastContent = '', lastContentTime = 0
  let generation = 0
  async function invalidate() {
    generation++
    await config.storage.removeItem(pendingKey)
  }
  async function prepare(intent: NativePending['intent'], flowId: string, generationAtStart: number, binding?: {accountId?:string;email?:string}) {
    if (!enabled || !FLOW.test(flowId) || generation !== generationAtStart) throw Error('OAUTH_UNAVAILABLE')
    await config.storage.setItem(pendingKey, JSON.stringify({ intent, flowId, expires: now() + (intent === 'oauth' ? 1200000 : 3600000), ...binding }))
    if (generation !== generationAtStart) throw Error('SESSION_CHANGED')
  }
  async function readIndex(): Promise<string[]> {
    const item = await config.storage.getItem(indexKey)
    try {
      const value = JSON.parse(item || '[]')
      return Array.isArray(value) ? value.filter(id => typeof id === 'string' && FLOW.test(id)) : []
    } catch { return [] }
  }
  async function startProvider(provider: 'google' | 'github', signIn: (redirectTo: string) => Promise<string | null>) {
    if (!enabled || !callback) throw Error('OAUTH_UNAVAILABLE')
    await invalidate()
    const gen = generation
    const raw = await signIn(callback)
    if (!raw) throw Error('OAUTH_FAILED')
    const u = new URL(raw), expected = new URL(config.supabaseUrl.replace(/\/$/,'') + '/auth/v1/authorize')
    const redirect = new URL(u.searchParams.get('redirect_to') || 'invalid:')
    const flowId = redirect.searchParams.get('sb_flow_id') || ''
    if (u.origin !== expected.origin || u.protocol !== 'https:' || u.pathname !== expected.pathname
      || u.username || u.password || u.hash || u.searchParams.get('provider') !== provider
      || u.searchParams.has('scopes') || u.searchParams.getAll('redirect_to').length !== 1
      || redirect.origin + redirect.pathname !== callback || redirect.searchParams.getAll('sb_flow_id').length !== 1
      || [...redirect.searchParams.keys()].some(key => key !== 'sb_flow_id') || redirect.hash)
      throw Error('OAUTH_FAILED')
    await prepare('oauth', flowId, gen)
    try { await config.open(u.href) } catch { await invalidate(); throw Error('OAUTH_FAILED') }
  }
  async function startEmailFlow(intent: 'signup' | 'recovery' | 'email-change', send: (redirectTo: string) => Promise<void>, binding?: {accountId?:string;email?:string}) {
    if (!enabled || !callback) throw Error('OAUTH_UNAVAILABLE')
    await invalidate()
    const gen = generation, before = await readIndex()
    await send(callback)
    const after = await readIndex()
    const fresh = after.filter(id => !before.includes(id))
    if (fresh.length !== 1) throw Error('OAUTH_FAILED')
    await prepare(intent, fresh[0]!, gen, binding)
  }
  const startSignup = (send: (redirectTo: string) => Promise<void>) => startEmailFlow('signup',send)
  const startRecovery = (email: string, send: (redirectTo: string) => Promise<void>) => startEmailFlow('recovery',send,{email:email.trim().toLowerCase()})
  const startEmailChange = (accountId: string, send: (redirectTo: string) => Promise<void>) => startEmailFlow('email-change',send,{accountId})
  async function readRecovery(): Promise<NativeRestricted|null> {
    const raw = await config.storage.getItem(recoveryKey)
    if (raw === null) return null
    const value = JSON.parse(raw)
    if (!value || !FLOW.test(value.flowId) || !Number.isFinite(value.expires) || (value.intent==='recovery' ? typeof value.email!=='string'||!value.email : value.intent==='email-change' ? typeof value.accountId!=='string'||!value.accountId : true)) throw Error('RECOVERY_UNAVAILABLE')
    return value
  }
  async function confirmRecovery(userId:string, email:string) {
    const record = await readRecovery()
    if(!record||record.intent!=='recovery'||record.email!==email.trim().toLowerCase()||record.expires<=now()||!userId)throw Error('RECOVERY_UNAVAILABLE')
    await config.storage.setItem(recoveryKey,JSON.stringify({...record,verifiedUserId:userId}))
  }
  async function clearRecovery() { await config.storage.removeItem(recoveryKey) }
  async function handle(raw: string, accountId: string | null, exchange: (code: string, flowId: string, pending: NativePending) => Promise<void>): Promise<NativeLinkResult> {
    if (!origin || typeof raw !== 'string' || raw.length > 4096) return { kind: 'ignored' }
    let url: URL
    try { url = new URL(raw) } catch { return { kind: 'ignored' } }
    if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password || url.hash) return { kind: 'ignored' }
    if (url.pathname !== CALLBACK) {
      // Content links are canonical routes, not actions supplied by arbitrary
      // external parameters; require an authenticated account at delivery.
      if (!accountId || url.search) return { kind: 'ignored' }
      const route = parseAppPath(url.pathname)
      if (!route || (route.view === 'workspace' && route.action)) return { kind: 'ignored' }
      if (lastContent === accountId + ':' + url.pathname && now() - lastContentTime < 2000) return { kind: 'duplicate' }
      lastContent = accountId + ':' + url.pathname; lastContentTime = now()
      return { kind: 'content', route }
    }
    if (!enabled) return { kind: 'ignored' }
    const params = url.searchParams
    if ([...params.keys()].some(key => !['code','sb_flow_id','error','error_code','error_description'].includes(key))
      || [...params.keys()].some(key => params.getAll(key).length !== 1)) return { kind: 'ignored' }
    const flow = params.get('sb_flow_id'), code = params.get('code'), failure = params.get('error')
    if (!flow || !FLOW.test(flow) || (!!code === !!failure)
      || (code && (code.length > 1024 || !/^[a-zA-Z0-9_-]+$/.test(code)))) return { kind: 'ignored' }
    if (activeCallback) return { kind: 'duplicate' }
    activeCallback = true
    let matched = false
    try {
      const pendingRaw = await config.storage.getItem(pendingKey)
      let pending: NativePending | null = null
      try { pending = JSON.parse(pendingRaw || 'null') } catch {}
      if (!pending || pending.flowId !== flow || pending.expires < now() || !['oauth','signup','recovery','email-change'].includes(pending.intent)) return { kind: 'ignored' }
      if (pending.intent === 'email-change' ? !accountId || accountId !== pending.accountId : !!accountId) return {kind:'ignored'}
      if(pending.intent === 'recovery' && (typeof pending.email !== 'string' || !pending.email))return {kind:'ignored'}
      matched = true
      const gen = generation
      // Consume own intent before the network exchange; repeated cold/warm
      // events or a process restart cannot exchange a callback twice.
      await config.storage.removeItem(pendingKey)
      if (gen !== generation) return { kind: 'ignored' }
      if (failure) return { kind: failure === 'access_denied' ? 'auth-cancelled' : 'auth-failed' }
      if(pending.intent === 'recovery'||pending.intent==='email-change')await config.storage.setItem(recoveryKey,JSON.stringify({intent:pending.intent,flowId:flow,email:pending.email,accountId:pending.accountId,expires:pending.expires}))
      await exchange(code!, flow, pending)
      return { kind: 'auth-completed' }
    } catch { return { kind: 'auth-failed' } }
    finally { activeCallback = false; if (matched) { try { await config.close() } catch {} } }
  }
  async function openWebAccount() { await config.open(WEB_ACCOUNT_URL) }
  return { enabled, callback, signupConfirmationUrl:WEB_ACCOUNT_URL, openWebAccount, invalidate, startProvider, startSignup, startRecovery, startEmailChange, readRecovery, confirmRecovery, clearRecovery, handle }
}
