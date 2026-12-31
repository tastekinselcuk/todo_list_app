/** Installation metadata only. Device tokens never enter persistent storage. */
export interface PushInstallation {
  id: string
  generation: number
  owner: string | null
  consenting: boolean
  registered: boolean
}
export type PushState = 'disabled' | 'previously-registered' | 'registering' | 'registered' | 'denied' | 'error' | 'unavailable'
export interface PushControllerDependencies {
  read(): Promise<string | null>
  write(record: string): Promise<void>
  randomId(): string
  permission(): Promise<string>
  requestPermission(): Promise<string>
  register(): Promise<void>
  unregister(): Promise<void>
  save(owner: string, id: string, generation: number, token: string): Promise<boolean>
  revoke(owner: string, id: string, generation: number): Promise<boolean>
  state(state: PushState): void
  signal(openInbox: boolean): void
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function parsePushInstallation(raw: string | null): PushInstallation | null {
  if (raw === null) return null
  const r = JSON.parse(raw) as PushInstallation
  if (!r || !uuid.test(r.id) || !Number.isSafeInteger(r.generation) || r.generation < 0 ||
      (r.owner !== null && !uuid.test(r.owner)) || typeof r.consenting !== 'boolean' ||
      typeof r.registered !== 'boolean' || (r.consenting && !r.owner) || (r.registered && !r.consenting)) throw Error('PUSH_STORAGE_UNAVAILABLE')
  return { id: r.id, generation: r.generation, owner: r.owner, consenting: r.consenting, registered: r.registered }
}
export function validPushToken(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 16 && value.length <= 2048 && !/[\s\x00-\x1f\x7f]/.test(value)
}
export function createPushController(deps: PushControllerDependencies) {
  let owner: string | null = null, epoch = 0, consent = false, loaded: PushInstallation | null | undefined
  let queue = Promise.resolve(), registrationTimer: ReturnType<typeof setTimeout> | undefined
  let status: PushState = 'disabled'
  const state = (value: PushState) => { status = value; deps.state(value) }
  function serial(work: () => Promise<void>) {
    const captured=epoch
    const result=queue.then(work).catch(() => { if(captured===epoch)state('error') })
    queue=result
    return result
  }
  async function get() {
    if (loaded === undefined) loaded = parsePushInstallation(await deps.read())
    return loaded
  }
  async function persist(record: PushInstallation) {
    // A failed secure write makes subsequent reads revalidate; no cached
    // generation is used to make a network mutation.
    loaded = undefined
    await deps.write(JSON.stringify(record))
    loaded = record
    return record
  }
  async function next(record: PushInstallation, patch: Partial<PushInstallation>) {
    if (record.generation >= Number.MAX_SAFE_INTEGER) throw Error('PUSH_GENERATION_EXHAUSTED')
    return persist({ ...record, ...patch, generation: record.generation + 1 })
  }
  function stopDeadline() { if (registrationTimer !== undefined) clearTimeout(registrationTimer); registrationTimer=undefined }
  function isCurrent(expected: string, expectedEpoch: number) { return owner === expected && epoch === expectedEpoch }
  function setAccount(uid: string | null) {
    if (uid === owner && loaded !== undefined) return Promise.resolve()
    // Immediately fence pending token callbacks, even before async storage.
    owner = uid;const captured = ++epoch;consent = false;stopDeadline();state('disabled')
    return serial(async () => {
      const record = await get()
      if (captured !== epoch) return
      if (record?.owner && record.owner !== uid) {
        try{await next(record, { owner: null, consenting: false, registered: false })}
        // The old authenticated RPC cannot be made with a replacement user's
        // account. Its old session is fenced server-side; clear device token.
        finally{await deps.unregister()}
      }
      if (captured !== epoch || !uid) return
      if (record?.owner === uid && record.consenting) {
        if (await deps.permission() !== 'granted') {
          if (!isCurrent(uid, captured)) return
          let revision:PushInstallation
          try{revision=await next(record,{consenting:false,registered:false})}
          catch{await deps.unregister().catch(()=>{});throw Error('PUSH_STORAGE_UNAVAILABLE')}
          const results=await Promise.allSettled([deps.unregister(),deps.revoke(uid,revision.id,revision.generation)])
          if(isCurrent(uid,captured))state(results[0].status==='fulfilled'&&results[1].status==='fulfilled'&&results[1].value?'denied':'error')
          return
        }
        if (!isCurrent(uid, captured)) return
        consent = true
        state(record.registered ? 'previously-registered' : 'error')
      }
    })
  }
  function enable() {
    const expected = owner, captured = epoch
    if (!expected || status==='registering') return Promise.resolve()
    return serial(async () => {
      if (!isCurrent(expected, captured) || status==='registering') return
      let p=await deps.permission()
      if (!isCurrent(expected,captured)) return
      if(p!=='granted')p=await deps.requestPermission()
      if(!isCurrent(expected,captured))return
      if(p!=='granted'){state('denied');return}
      const record = await get() || { id: deps.randomId(), generation: 0, owner: null, consenting: false, registered: false }
      if (!isCurrent(expected,captured)) return
      if (!uuid.test(record.id)) throw Error('PUSH_STORAGE_UNAVAILABLE')
      await next(record,{ owner:expected,consenting:true,registered:false })
      if(!isCurrent(expected,captured))return
      consent=true;state('registering')
      try {
        registrationTimer=setTimeout(()=>{if(isCurrent(expected,captured)&&status==='registering')state('error')},20000)
        await deps.register()
      } catch { stopDeadline();if(isCurrent(expected,captured))state('error') }
    })
  }
  function onToken(value: unknown) {
    const expected=owner,captured=epoch
    if(!expected||!consent||!validPushToken(value))return Promise.resolve()
    stopDeadline()
    return serial(async()=>{
      if(!isCurrent(expected,captured)||!consent)return
      const record=await get()
      if(!record||record.owner!==expected||!record.consenting||await deps.permission()!=='granted'||!isCurrent(expected,captured)||!consent)return
      const revision=await next(record,{registered:false})
      if(!isCurrent(expected,captured)||!consent)return
      const accepted=await deps.save(expected,revision.id,revision.generation,value)
      if(!isCurrent(expected,captured)||!consent)return
      if(!accepted){state('error');return}
      await persist({...revision,registered:true})
      if(isCurrent(expected,captured))state('registered')
    })
  }
  function onRegistrationError(){stopDeadline();if(owner&&consent)state('error')}
  function disable() {
    const expected=owner,captured=++epoch
    consent=false;stopDeadline()
    if(!expected)return Promise.resolve()
    return serial(async()=>{
      if(!isCurrent(expected,captured))return
      const record=await get()
      if(!record||record.owner!==expected){state('disabled');return}
      let revision:PushInstallation
      try{revision=await next(record,{consenting:false,registered:false})}
      catch{await deps.unregister().catch(()=>{});throw Error('PUSH_STORAGE_UNAVAILABLE')}
      if(!isCurrent(expected,captured)){await deps.unregister().catch(()=>{});return}
      const results=await Promise.allSettled([deps.unregister(),deps.revoke(expected,revision.id,revision.generation)])
      if(!isCurrent(expected,captured))return
      const ok=results[0].status==='fulfilled'&&results[1].status==='fulfilled'&&results[1].value
      if(ok)await persist({...revision,owner:null})
      if(isCurrent(expected,captured))state(ok?'disabled':'error')
    })
  }
  // Permission rechecks are silent. Revocation is allowed; registration and
  // permission prompting occur only through an explicit enable action.
  async function recheck() {
    const expected=owner,captured=epoch
    if (!expected || !consent) return
    try { const p=await deps.permission();if(p!=='granted'&&isCurrent(expected,captured))await disable() }
    catch {if(isCurrent(expected,captured))state('error')}
  }
  function onSignal(openInbox:boolean) {
    if(owner && consent && (status==='registered'||status==='previously-registered'))deps.signal(openInbox)
  }
  return { setAccount, enable, onToken, onRegistrationError, disable, recheck, onSignal }
}
