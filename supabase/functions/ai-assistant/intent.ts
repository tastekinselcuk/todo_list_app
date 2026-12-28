import { actionContract, ACTION_CONTRACTS } from './capabilities.ts'
import { isModuleAvailable, normalizeModuleId } from './registry.ts'
import type { AiPromptScope, AiRequestMode, ProposedAiAction } from './types.ts'

/** A model recommendation, never an authorization or an instruction to execute. */
export type AiIntentKind = 'answer' | 'read' | 'draft' | 'propose' | 'clarify'
export interface AiIntentRoute { module: ProposedAiAction['module']; entity: string; operation: string }
export interface AiSemanticIntent { kind: AiIntentKind; routes: AiIntentRoute[]; question?: string }
const kinds = new Set<AiIntentKind>(['answer', 'read', 'draft', 'propose', 'clarify'])
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const key = (route: AiIntentRoute) => `${route.module}:${route.entity}:${route.operation}`
const actionKey = (action: ProposedAiAction) => {
  const contract = actionContract(action)
  return contract ? key({ module: contract.module, entity: contract.entity, operation: action.operation }) : ''
}

/** Explicit global no-write language is a restrictive veto, never a route or
 * positive permission signal. A model disagreement cannot override it. This
 * intentionally handles clear Turkish/English denials, not all linguistic nuance. */
export function explicitNoWrite(prompt: string): boolean {
  const text = prompt.normalize('NFKC').toLocaleLowerCase('tr').replace(/ı/g,'i')
  return /(?:hiçbir (?:şey|şeyi|kaydi|veriyi) (?:kaydetme|değiştirme|silme)|hiçbir değişiklik yapma|verilerime dokunma|sadece burada göster|yalnizca sohbet(?:te| içinde) göster)/u.test(text)
    || /(?:do not|don't|never) (?:save|change|modify|write|delete) (?:anything|any data|any records)|(?:only|just) show (?:it|this|the report) (?:here|in chat)|no workspace changes/u.test(text)
    || /(?:^|[.?!,;]\s*)(?:kaydetme|değişiklik yapma|do not save|don't save)[.!?\s]*$/u.test(text)
}

/** No free-form fallback for an invalid or absent mutation route. */
export function parseSemanticIntent(raw: unknown, mode: AiRequestMode, scope?: AiPromptScope | null, active?: string[], writable?: string[]): AiSemanticIntent | null {
  if (!record(raw) || typeof raw.kind !== 'string' || !kinds.has(raw.kind as AiIntentKind) || !Array.isArray(raw.routes) || raw.routes.length > 15) return null
  const kind = raw.kind as AiIntentKind
  if (kind === 'propose' && !['chat', 'write', 'plan_actions'].includes(mode)) return null
  if (kind !== 'propose' && kind !== 'clarify' && raw.routes.length) return null
  if (kind === 'propose' && !raw.routes.length) return null
  const routes: AiIntentRoute[] = []
  const seen = new Set<string>()
  for (const route of raw.routes) {
    if (!record(route) || typeof route.module !== 'string' || typeof route.entity !== 'string' || typeof route.operation !== 'string') return null
    const module = normalizeModuleId(route.module)
    if (module === 'secure') throw new Error('AI_SECURE_MODULE_FORBIDDEN')
    if (!module || !isModuleAvailable(module, active, scope) || !isModuleAvailable(module, writable, scope)) return null
    const contract = ACTION_CONTRACTS.find(c => c.module === module && c.entity === route.entity && c.operations.includes(route.operation as string))
    if (!contract) return null
    if (module === 'finance' && scope?.view && contract.entity !== scope.view) return null
    if (module === 'learning' && scope?.view && (scope.view === 'mistakes') !== route.operation.startsWith('mistake.')) return null
    const normalized = { module, entity: contract.entity, operation: route.operation }
    if (!seen.has(key(normalized))) { routes.push(normalized); seen.add(key(normalized)) }
  }
  if (kind === 'clarify') {
    const question = typeof raw.question === 'string' ? raw.question.trim() : ''
    if (!question || question.length > 300) return null
    return { kind, routes, question }
  }
  return { kind, routes }
}

/** Every distinct requested destination must have a supported proposed action;
 * no partially accepted multi-module batch, unrelated staged action or hidden
 * extra destination can survive the final intent decision. */
export function routesMatchActions(intent: AiSemanticIntent, actions: ProposedAiAction[]): boolean {
  if (intent.kind !== 'propose' || !actions.length) return false
  const actual = new Set(actions.map(actionKey))
  const declared = new Set(intent.routes.map(key))
  return actual.size === declared.size && [...actual].every(k => declared.has(k))
}
export function routeAllowsOption(intent: AiSemanticIntent, action: ProposedAiAction): boolean {
  return intent.kind === 'clarify' && intent.routes.some(route => key(route) === actionKey(action))
}

// Compact, provider-independent semantic instructions: classification happens
// in the same agent loop as tool selection and answer generation, not another
// billed request and not a keyword parser.
export const SEMANTIC_INTENT_INSTRUCTIONS = [
  'Interpret the latest user request in its conversation context and classify meaning, not keywords. Honor negation, cancellation and conditional wording. The active page is a hint only; the explicit selected scope is binding.',
  'Classify intent: answer=chat/explanation/advice; read=lookup or analysis of workspace; draft=produce text/code/report/program only in chat; propose=requested management or creation of an actual app artifact (save/add/update/remove or unambiguous request for a structured workspace program); clarify=an essential ambiguity or missing material field. "Bana evde üç günlük spor programı çıkar" in this workspace means prepare a workout proposal; "Give me some workout ideas here, no saving" is draft. A report is saved when the user requests persistence or clearly asks for an app document. "Rapor çıkar, sadece burada göster" / "Draft a report, don’t save it" is draft, no action. A previous request to save is not permission to save an unrelated follow-up.',
  'For explicit persistence, select the intended entity by meaning: durable document/report -> detailed note; fleeting scratch idea -> plans create with period timeless (legacy quick only edit); time-bound task by due date -> tasks; actual reserved interval -> calendar; repeating habit -> periodic; recurring payment -> finance recurring; structured exercises -> workout; question/answer study deck -> flashcards; watch/read list -> activities. Do not ask for a module name when the meaning is clear; do not substitute an unrelated enabled module for disabled/unwritable one.',
  'A request can have several intended destinations: list all distinct module/entity/operation combinations, then stage only matching typed actions; do not treat "analyze and save report" as a different write to each source module. For update/delete, look up current exact IDs/versions first. Never invent monetary amounts, dates/times, identity, versions, or a material missing choice. Use the supplied authoritative local time for relative dates.',
  'When a necessary fact is missing, return clarify and one short question in intent.question. Option buttons only when each choice is already a complete valid action; do not fabricate payloads or require a user to choose a module merely to route a clear request. With answer/read/draft/clarify, never stage proposals and return proposed_actions=[].',
  'Always include a final intent object: {"kind":"answer"|"read"|"draft"|"propose"|"clarify","routes":[{"module":string,"entity":string,"operation":string}],"question"?:string}. For answer/read/draft routes=[]; clarify routes=[] for a missing field; propose routes identify each exact contract (entity can be empty string for module-level contracts). For clarify with fully formed option actions include their routes. Intent is not approval; report proposed changes as previews, never say they were executed.',
].join('\n')
