import { isModuleAvailable, normalizeModuleId } from './registry.ts'
import type { AiPromptScope, AiConversationTurn } from './types.ts'

export const HISTORY_VERSION = 1
const MAX_HISTORY_CHARS=6000
const MAX_HISTORY_TURN=1500
const safeText=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):''
const MODULES=['plans','quick','detailed','code','tasks','calendar','periodic','learning','flashcards','workout','activities','finance','pomodoro']
const VIEWS:Record<string,string[]>={plans:['timeless','daily','weekly','monthly','yearly'],tasks:['list','board'],calendar:['calendar'],learning:['topics','mistakes'],finance:['transaction','position','budget','recurring']}
const ROOTS=['notes','planning','learning','life','finance']
export function canonicalScope(raw:AiPromptScope|null):AiPromptScope|null {
  if(!raw)return null
  if(!Array.isArray(raw.path))throw Error('INVALID_AI_REQUEST')
  if(raw.path.some(x=>normalizeModuleId(String(x))==='secure'))throw Error('AI_SECURE_MODULE_FORBIDDEN')
  const module=raw.module==='pomodoro'?'pomodoro':raw.module?normalizeModuleId(raw.module):null
  if(raw.module&&(!module||module==='secure'))throw Error(module==='secure'?'AI_SECURE_MODULE_FORBIDDEN':'INVALID_AI_REQUEST')
  if(raw.view&&(!module||!VIEWS[module]?.includes(raw.view)))throw Error('INVALID_AI_REQUEST')
  if(!module&&(raw.path.length!==1||!ROOTS.includes(raw.path[0])))throw Error('INVALID_AI_REQUEST')
  // No caller-provided free text in system instructions.
  const scope:AiPromptScope={path:module?[module]:[raw.path[0]],labels:[module||raw.path[0]],...(module?{module}:{}),...(raw.view?{view:raw.view}:{})}
  return scope
}
export function scopeKey(scope:AiPromptScope|null):string {
  return scope?(scope.module?scope.module+':'+(scope.view||''):scope.path[0]+':'):'global'
}
export function contextHistory(raw:unknown,envelope:unknown,userId:string,workspaceId:string,conversationId:string,scope:AiPromptScope|null):AiConversationTurn[] {
  if(!Array.isArray(raw)||!envelope||typeof envelope!=='object'||Array.isArray(envelope))return []
  const e=envelope as Record<string,unknown>
  if(e.version!==HISTORY_VERSION||e.user_id!==userId||e.workspace_id!==workspaceId||!conversationId||conversationId.length>100||e.conversation_id!==conversationId||e.scope_key!==scopeKey(scope))return []
  const result:AiConversationTurn[]=[]
  let remaining=MAX_HISTORY_CHARS
  for(const item of raw.slice(-8).reverse()){
    if(!item||typeof item!=='object'||Array.isArray(item))continue
    const turn=item as Record<string,unknown>
    if(turn.scope_key!==e.scope_key||(turn.role!=='user'&&turn.role!=='assistant'))continue
    // Never replay past tool-derived records, mutation previews or stale
    // approval objects. Assistant replies must come from plain conversation.
    if(turn.role==='assistant'&&turn.context_safe!==true)continue
    const content=safeText(turn.content,Math.min(MAX_HISTORY_TURN,remaining))
    if(!content||containsCredential(content))continue
    remaining-=content.length
    result.unshift({role:turn.role,content})
    if(remaining<=0)break
  }
  return result
}
export function readAccess(raw:Record<string,unknown>,strict:boolean) {
  const w=(raw.workspace&&typeof raw.workspace==='object'?raw.workspace:{}) as Record<string,unknown>
  const modules=(value:unknown)=>Array.isArray(value)?[...new Set(value.filter((m):m is string=>typeof m==='string'&&MODULES.includes(m)))]:strict?[]:undefined
  const activeModules=modules(w.active_modules),writableModules=modules(w.writable_modules)
  const prefs=(raw.preferences&&typeof raw.preferences==='object'?raw.preferences:{}) as Record<string,unknown>
  const preferences={report_destination:prefs.report_destination==='detailed'?'detailed':'auto',answer_style:prefs.answer_style==='concise'||prefs.answer_style==='detailed'?prefs.answer_style:'auto'}
  return {activeModules,writableModules,preferences}
}
const signalModules:Record<string,string>={
 overdue_tasks_count:'tasks',high_priority_open_tasks_count:'tasks',carried_plans_count:'plans',
 pending_periodic_today_count:'periodic',open_mistakes_count:'learning',due_reviews_count:'learning',empty_notes_count:'detailed',
}
export function numericSignals(digest:Record<string,unknown>,scope:AiPromptScope|null,activeModules?:string[],module?:string) {
  const raw=(digest.recommendations_signals||{}) as Record<string,unknown>
  return Object.fromEntries(Object.entries(raw).filter(([k,v])=>signalModules[k]&&(!module||module===signalModules[k])&&(!scope?.view||!['plans','learning','finance'].includes(signalModules[k]))&&isModuleAvailable(signalModules[k],activeModules,scope)&&typeof v==='number'&&Number.isFinite(v)))
}
export function maySummarizeNote(module:unknown,scope:AiPromptScope|null,activeModules?:string[]) {
  if(!module)return !scope // explicitly provided unsaved text only in unscoped transform
  const n=normalizeModuleId(String(module))
  return !!n&&n!=='secure'&&isModuleAvailable(n,activeModules,scope)
}
export function containsCredential(text:string):boolean {
  return /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:ant-)?|AIza)[A-Za-z0-9_-]{12,}|\bBearer\s+[A-Za-z0-9._-]{12,}|\b(?:password|api[_ -]?key|şifre|token)\s*[:=]\s*\S{5,})/iu.test(text)
}
export function publicTextSafe(text:string):boolean {
  return !containsCredential(text)&&!/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\b\d{9,}\b|\b(?:\d[\s-]?){13,19}\b/u.test(text)
}
export function boundedData(value:unknown,maxChars=16000):unknown {
  // Limit total model context as well as per-string, array and nested shape.
  let budget=maxChars
  const visit=(v:unknown,depth:number):unknown=>{
    if(budget<1||depth>5)return undefined
    if(typeof v==='string'){
      if(containsCredential(v))return '[redacted credential]'
      const s=v.slice(0,Math.min(2500,budget));budget-=s.length+2;return s
    }
    if(typeof v==='number'||typeof v==='boolean'||v===null){budget-=20;return v}
    if(Array.isArray(v))return v.slice(0,10).map(i=>visit(i,depth+1)).filter(i=>i!==undefined)
    if(v&&typeof v==='object'){
      const out:Record<string,unknown>={}
      for(const [k,x] of Object.entries(v).slice(0,45)){
        if(budget<1)break
        if(/(?:secret|credential|password|api.?key|access.?token|refresh.?token|encrypted|ciphertext|private.?key|owner_id|user_id|workspace_id|collection_id|created_by)/i.test(k))continue
        budget-=k.length+4
        const item=visit(x,depth+1)
        if(item!==undefined)out[k]=item
      }
      return out
    }
    return undefined
  }
  return visit(value,0)
}
