import { ACTION_CONTRACTS, actionContract, isCreate, validateActionContract } from './capabilities.ts'
import type { AiPromptScope, AiRiskLevel, ProposedAiAction } from './types.ts'

export interface AiModuleCapability {
  id: ProposedAiAction['module']
  aliases: string[]
  labelTr: string
  labelEn: string
  description: string
  operations: string[]
  defaultRisk: AiRiskLevel
  requiresConfirmationAlways?: boolean
}

/**
 * Typed AI Capability Registry aligned with src/lib/moduleCatalog.ts.
 * Note: "secure" (Güvenli Notlar / Kasa) is intentionally excluded from all AI capabilities.
 */
const MODULE_METADATA: Omit<AiModuleCapability,'operations'>[] = [
  {
    id: 'plans',
    aliases: ['plan'],
    labelTr: 'Planlar',
    labelEn: 'Plans',
    description: 'Günlük, haftalık, aylık, yıllık ve zamansız (timeless) planlar ve notları.',
    defaultRisk: 'low',
  },
  {
    id: 'quick',
    aliases: ['quick_notes', 'hizli_not'],
    labelTr: 'Hızlı Notlar',
    labelEn: 'Quick Notes',
    description: 'Anlık, zamansız hızlı notlar.',
    defaultRisk: 'low',
  },
  {
    id: 'detailed',
    aliases: ['todos', 'detailed_notes'],
    labelTr: 'Detaylı Notlar',
    labelEn: 'Detailed Notes',
    description: 'Zengin metinli (HTML/Markdown) detaylı notlar ve dokümanlar.',
    defaultRisk: 'low',
  },
  {
    id: 'tasks',
    aliases: ['work_tasks'],
    labelTr: 'Görevler',
    labelEn: 'Tasks',
    description: 'Durum (todo/in_progress/done), öncelik, son tarih, alt görevler (checklist) ve proje bağlı görevler.',
    defaultRisk: 'low',
  },
  {
    id: 'calendar',
    aliases: ['work_blocks'],
    labelTr: 'Takvim',
    labelEn: 'Calendar',
    description: 'Tarih ve saat aralıklı (starts_at, ends_at) takvim zaman blokları.',
    defaultRisk: 'high',
    requiresConfirmationAlways: true,
  },
  {
    id: 'periodic',
    aliases: ['routines'],
    labelTr: 'Periyodik Rutinler',
    labelEn: 'Periodic Routines',
    description: 'Günlük, haftalık veya aylık tekrarlayan rutin ve alışkanlıklar.',
    defaultRisk: 'low',
  },
  {
    id: 'code',
    aliases: ['code_snippets'],
    labelTr: 'Kod Kütüphanesi',
    labelEn: 'Code Snippets',
    description: 'Dil etiketli kod parçacıkları ve teknik notlar.',
    defaultRisk: 'low',
  },
  {
    id: 'learning',
    aliases: ['learning_subjects', 'learning_mistakes'],
    labelTr: 'Öğrenme Takipçisi',
    labelEn: 'Learning Tracker',
    description: 'Öğrenme konuları, alt başlıklar (topics) ve hata notları (mistake.create).',
    defaultRisk: 'low',
  },
  {
    id: 'flashcards',
    aliases: ['flashcard_decks'],
    labelTr: 'Bilgi Kartları',
    labelEn: 'Flashcards',
    description: 'Ön/arka yüzlü çalışma kartı desteleri (cards: [{front, back}]).',
    defaultRisk: 'low',
  },
  {
    id: 'workout',
    aliases: ['workout_routines'],
    labelTr: 'Antrenman Takipçisi',
    labelEn: 'Workout Tracker',
    description: 'Günlere göre egzersiz rutinleri (sets, reps, restSeconds).',
    defaultRisk: 'low',
  },
  {
    id: 'activities',
    aliases: ['activity_items'],
    labelTr: 'Listelerim',
    labelEn: 'Activity Lists',
    description: 'Film, kitap, dizi, mekan gibi izleme/okuma listeleri.',
    defaultRisk: 'low',
  },
  {
    id: 'finance',
    aliases: ['finance_transactions'],
    labelTr: 'Finans',
    labelEn: 'Finance',
    description: 'Gelir/gider işlemleri, portföy pozisyonları, bütçe limitleri ve tekrarlayan işlemler.',
    defaultRisk: 'high',
    requiresConfirmationAlways: true,
  },
]

export const AI_CAPABILITY_REGISTRY:AiModuleCapability[]=MODULE_METADATA.map(c=>({...c,operations:[...new Set(ACTION_CONTRACTS.filter(x=>x.module===c.id).flatMap(x=>x.operations))]}))

const ALIAS_MAP = new Map<string, ProposedAiAction['module']>()
for (const cap of AI_CAPABILITY_REGISTRY) {
  ALIAS_MAP.set(cap.id, cap.id)
  for (const alias of cap.aliases) ALIAS_MAP.set(alias, cap.id)
}

export function normalizeModuleId(raw: string): ProposedAiAction['module'] | 'secure' | null {
  const key = String(raw || '').trim().toLowerCase()
  if (key === 'secure' || key === 'secure_notes' || key === 'vault') return 'secure'
  return ALIAS_MAP.get(key) || null
}

// LLM text and tool arguments are untrusted; only concrete, supported
// entity/operation combinations can leave the planning boundary.
export function isSupportedAction(action: ProposedAiAction): boolean {
  return validateActionContract(action)
}

export function classifyActionRisk(action: ProposedAiAction, batchSize: number): AiRiskLevel {
  const op = String(action.operation || '').toLowerCase()
  if (!isSupportedAction(action) || actionContract(action)?.individualReview) return 'high'
  if (/(?:^|\.)(delete|purge|remove|archive|move|restore)(?:$|\.)/.test(op)) return 'high'
  if (action.module === 'finance' || action.module === 'calendar') return 'high'
  if (batchSize > 1) return 'high'
  if (!isCreate(op)) return 'high'
  return 'low'
}

export function applyActionRiskPolicy(
  actions: ProposedAiAction[],
  writeMode: 'ask_before_write' | 'auto_apply',
): ProposedAiAction[] {
  const total = actions.length
  return actions.filter(isSupportedAction).map(act => {
    const risk_level = classifyActionRisk(act, total)
    return {
      ...act,
      risk_level,
      requires_confirmation: writeMode !== 'auto_apply' || risk_level !== 'low',
    }
  })
}
// Catalog metadata contains no user data. Scope and active-module checks
// apply to discovery as well as actions, reads, searches and metrics.
const ROUTING_EXAMPLES: Record<string, { use: string[]; avoid: string[] }> = {
  plans:{use:['Haftalık planımı oluştur / Plan my week','Aklıma gelen kısa fikri not al / Jot down a quick idea'],avoid:['Rapor hazırla ve kaydet -> detailed','Toplantı saati ayarla -> calendar']},
  quick:{use:['Mevcut kısa notumu düzelt / Edit my existing quick note'],avoid:['Yeni kısa not -> plans timeless','Uzun rapor -> detailed']},
  detailed:{use:['Bu araştırmayı raporlayıp kaydet / Save a detailed research report','Toplantı özetini doküman yap / Document the meeting summary'],avoid:['Tek hatırlatma -> tasks','Hızlı tek satır -> plans timeless']},
  tasks:{use:['Cuma gününe sunum hazırlama görevi ekle / Add presentation task due Friday'],avoid:['Saat 14–15 toplantı -> calendar','Her gün tekrarla -> periodic']},
  calendar:{use:['Yarın 10–11 görüşme planla / Schedule a meeting tomorrow 10–11'],avoid:['Son tarih ver -> tasks']},
  periodic:{use:['Her pazartesi su içmeyi hatırlat / Weekly habit reminder'],avoid:['Aylık 200 TL abonelik -> finance recurring']},
  code:{use:['Bu SQL sorgusunu sakla / Save this SQL snippet'],avoid:['Kodu çalıştır -> unavailable']},
  learning:{use:['İngilizce öğrenme konuları oluştur / Organize learning topics','Bu soruda yaptığım hatayı kaydet / Record mistake'],avoid:['Soru-cevap kartları -> flashcards']},
  flashcards:{use:['Bu kelimelerden soru-cevap kartları yap / Make flashcards'],avoid:['Öğrenme ilerlemesi -> learning']},
  workout:{use:['Bana 3 set 12 tekrarlı sırt programı oluştur / Build a back exercise routine'],avoid:['Spor salonuna saat ayır -> calendar']},
  activities:{use:['İzlenecek filmler listesi yap / Create watchlist','Bu kitabı listeme ekle / Add book'],avoid:['Kitap okumayı hatırlat -> periodic']},
  finance:{use:['450 TL market harcaması gir / Record grocery expense','Altın alımımı portföye ekle / Record gold holding','Her ay abonelik / Monthly subscription'],avoid:['Gerçek ödeme veya alım satım yap -> unavailable']},
}
export function isModuleAvailable(module: string, activeModules?: string[], scope?: AiPromptScope|null): boolean {
  if(module==='secure')return false
  const allowed=scopedModules(scope)
  if(allowed&&!allowed.includes(module))return false
  if(activeModules===undefined)return true // historical fixture without metadata; DB remains authoritative
  return activeModules.includes(module)||(module==='calendar'&&activeModules.includes('tasks'))
}
export function availableCapabilitySummary(activeModules?: string[], scope?: AiPromptScope|null,writableModules?:string[]) {
  return AI_CAPABILITY_REGISTRY.filter(c=>isModuleAvailable(c.id,activeModules,scope)).map(c=>({
    id:c.id,label:c.labelTr,label_en:c.labelEn,description:c.description,
    routes:ROUTING_EXAMPLES[c.id],
    writable:isModuleAvailable(c.id,writableModules,scope),
    operations:ACTION_CONTRACTS.filter(x=>isModuleAvailable(c.id,writableModules,scope)&&x.module===c.id&&(!(scope?.module==='finance'&&scope.view)||x.entity===scope.view)).map(x=>({entity:x.entity,operations:x.operations,purpose:x.purpose})),
  }))
}
export function capabilityDetails(module: string, activeModules?: string[], scope?: AiPromptScope|null, operation?:string, entity?:string,writableModules?:string[]) {
  if(!isModuleAvailable(module,activeModules,scope)||!isModuleAvailable(module,writableModules,scope))return []
  return ACTION_CONTRACTS.filter(c=>c.module===module&&(!(scope?.module==='finance'&&scope.view)||c.entity===scope.view)&&(!operation||c.operations.includes(operation))&&(entity===undefined||c.entity===entity))
}
export function buildApplicationContextSummary(activeModules?: string[],scope?:AiPromptScope|null,writableModules?:string[]): string {
  const lines=availableCapabilitySummary(activeModules,scope,writableModules).map(c=>
    `- ${c.id} (${c.label}${c.writable?'':', read-only'}): ${c.description}; use: ${c.routes?.use.join('; ')}; not: ${c.routes?.avoid.join('; ')}.`)
  if(isModuleAvailable('pomodoro',activeModules,scope))lines.push('- pomodoro (Pomodoro): read focus_summary metric only; no timer writes.')
  return ['Pomodolist available capabilities (secure vault unavailable). Discover exact operation/fields with get_workspace_capabilities before proposals.',...lines].join('\n')
}

const SCOPE_FAMILIES: Record<string, string[]> = {
  notes: ['plans','quick','detailed','code'],
  planning: ['tasks','calendar','periodic'],
  learning: ['learning','flashcards'],
  life: ['workout','activities'],
  finance: ['finance'],
}

export function scopedModules(scope?: AiPromptScope | null): string[] | null {
  if (!scope) return null
  if (!scope.module) return SCOPE_FAMILIES[scope.path?.[0]] || []
  if(scope.module==='pomodoro')return ['pomodoro']
  const normalized = normalizeModuleId(scope.module)
  if (!normalized || normalized === 'secure') return []
  if (normalized === 'plans' && (!scope.view || scope.view === 'timeless')) return ['plans','quick']
  return [normalized]
}

export function isActionInScope(action: ProposedAiAction, scope?: AiPromptScope | null, activeModules?: string[]): boolean {
  const allowed = scopedModules(scope)
  if (allowed && !allowed.includes(action.module)) return false
  if (scope?.view && action.module === 'finance' && (actionContract(action)?.entity||'transaction')!==scope.view) return false
  if (scope?.view && action.module === 'learning' &&
      (scope.view === 'mistakes') !== action.operation.startsWith('mistake.')) return false
  if (scope?.view && action.module === 'plans' && action.payload?.period !== scope.view) return false
  if (activeModules && !activeModules.includes(action.module)
    && !(action.module === 'calendar' && activeModules.includes('tasks'))) return false
  return true
}

export function scopedDigest(digest: Record<string, unknown>, scope?: AiPromptScope | null): Record<string, unknown> {
  const allowed = scopedModules(scope)
  if (!allowed) {
    // Unscoped prompts begin with capability metadata and numeric signals, not
    // a full dump of recent notes, financial descriptions or exact amounts.
    const rawSignals = digest.recommendations_signals as Record<string, unknown> | undefined
    const signals = Object.fromEntries(Object.entries(rawSignals || {}).filter(([,v]) => typeof v === 'number'))
    return {workspace: digest.workspace,recommendations_signals:signals}
  }
  const result: Record<string, unknown> = {workspace: digest.workspace}
  for (const module of allowed) {
    const key = module === 'detailed' ? 'detailed_notes' : module === 'quick' ? 'plans' : module
    if (key in digest) result[key] = digest[key]
  }
  return result
}
