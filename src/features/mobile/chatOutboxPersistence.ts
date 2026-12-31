import { Capacitor, registerPlugin } from '@capacitor/core'

export const CHAT_OUTBOX_MAX_ENTRIES=50
export const CHAT_OUTBOX_MAX_BYTES=262144
export const CHAT_OUTBOX_TTL_MS=7*24*60*60*1000
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export interface DurableChatInput {conversationId:string;body:string;replyToId?:string|null}
export interface DurableChatEntry {
  key:string;input:DurableChatInput;state:'queued'|'sending'|'failed';error:string
  createdAt:number;offlineQueued:boolean
}
export interface SecureChatOutboxPlugin {
  read(options:{accountId:string}):Promise<{value:string|null}>
  write(options:{accountId:string;value:string}):Promise<void>
  clear(options:{accountId:string}):Promise<void>
}
const storageError=()=>Error('OUTBOX_STORAGE_UNAVAILABLE')
const encode=(value:unknown)=>JSON.stringify(value)
const size=(value:string)=>new TextEncoder().encode(value).length
export function isDurableChatInput(input:{conversationId:string;body:string;replyToId?:string|null;contextKind?:string;contextId?:string|null;contextTitle?:string;contextModule?:string}) {
  return uuid.test(input.conversationId) && typeof input.body==='string' && input.body.trim().length>0 && input.body.length<=4000 &&
    (input.replyToId==null||uuid.test(input.replyToId)) && (!input.contextKind||input.contextKind==='none') &&
    !input.contextId && !input.contextTitle && !input.contextModule
}
function validateEntry(raw:unknown,now:number):DurableChatEntry|null {
  if(!raw||typeof raw!=='object')throw storageError()
  const item=raw as DurableChatEntry
  if(!uuid.test(item.key)||!item.input||!isDurableChatInput(item.input)||!['queued','sending','failed'].includes(item.state)||
     typeof item.offlineQueued!=='boolean'||typeof item.createdAt!=='number'||!Number.isSafeInteger(item.createdAt)||item.createdAt<=0||item.createdAt>now+60000)throw storageError()
  if(now-item.createdAt>=CHAT_OUTBOX_TTL_MS)return null
  // Extract only permitted fields; never preserve arbitrary nested metadata.
  const input:DurableChatInput={conversationId:item.input.conversationId,body:item.input.body,replyToId:item.input.replyToId??null}
  const queued=item.state==='queued'&&item.offlineQueued
  return {key:item.key,input,state:queued?'queued':'failed',error:queued?'':item.error==='RATE_LIMITED'?'RATE_LIMITED':'SAVE_FAILED',createdAt:item.createdAt,offlineQueued:queued}
}
function validateAccount(accountId:string){if(!uuid.test(accountId))throw storageError()}
export function createChatOutboxPersistence(plugin:SecureChatOutboxPlugin,now:()=>number=Date.now){
  let queue:Promise<unknown>=Promise.resolve()
  const fenced=new Set<string>()
  const serial=<T>(action:()=>Promise<T>):Promise<T>=>{
    const next=queue.then(action)
    queue=next.catch(()=>undefined)
    return next
  }
  return {
    read(accountId:string):Promise<DurableChatEntry[]>{
      return serial(async()=>{
        validateAccount(accountId);if(fenced.has(accountId))throw storageError()
        try{
          const {value}=await plugin.read({accountId})
          if(value===null)return []
          if(typeof value!=='string'||size(value)>CHAT_OUTBOX_MAX_BYTES)throw storageError()
          const parsed=JSON.parse(value)
          if(!parsed||parsed.version!==1||!Array.isArray(parsed.entries)||parsed.entries.length>CHAT_OUTBOX_MAX_ENTRIES)throw storageError()
          const entries:DurableChatEntry[]=[],seen=new Set<string>()
          for(const raw of parsed.entries){
            const row=validateEntry(raw,now())
            if(!row)continue
            if(seen.has(row.key))throw storageError()
            seen.add(row.key);entries.push(row)
          }
          return entries
        }catch{fenced.add(accountId);throw storageError()}
      })
    },
    write(accountId:string,entries:DurableChatEntry[]):Promise<void>{
      // Snapshot at invocation, not when an earlier asynchronous operation
      // finishes; the caller's session generation guards old continuations.
      let value:string
      let count:number
      try{
        validateAccount(accountId)
        if(entries.length>CHAT_OUTBOX_MAX_ENTRIES)throw Error('OUTBOX_LIMIT')
        const sanitized=entries.map(item=>{
          const valid=validateEntry(item,now())
          if(!valid)return null
          return {...valid,state:item.state,error:item.error==='RATE_LIMITED'?'RATE_LIMITED':item.state==='failed'?'SAVE_FAILED':'',offlineQueued:item.state==='queued'&&item.offlineQueued}
        }).filter((item):item is DurableChatEntry=>!!item)
        count=sanitized.length
        value=encode({version:1,entries:sanitized})
        if(size(value)>CHAT_OUTBOX_MAX_BYTES)throw Error('OUTBOX_LIMIT')
      }catch(err){return Promise.reject(err)}
      return serial(async()=>{
        if(fenced.has(accountId))throw storageError()
        try{
          if(!count)await plugin.clear({accountId})
          else await plugin.write({accountId,value})
        }catch{fenced.add(accountId);try{await plugin.clear({accountId})}catch{/* Remain fenced, never retry automatically. */}throw storageError()}
      })
    },
    clear(accountId:string):Promise<void>{
      // A successful erase may remove the fence. A failed erase never permits
      // another read in the same process.
      fenced.add(accountId)
      return serial(async()=>{
        validateAccount(accountId)
        try{await plugin.clear({accountId});fenced.delete(accountId)}catch{throw storageError()}
      })
    },
  }
}
export const nativeChatOutboxPersistence=Capacitor.isNativePlatform()
  ? createChatOutboxPersistence(registerPlugin<SecureChatOutboxPlugin>('SecureChatOutbox'))
  : null
