import { supabase } from '@/lib/supabase'
import {
  htmlToStructuredMarkdown,
  structuredMarkdownToSafeHtml,
  notePlainTextPreview,
  applyNoteWriteMode,
  type NoteWriteMode,
  type NoteTargetFormat,
} from '@/lib/aiNoteFormat'

type PlanPeriod = 'timeless' | 'daily' | 'weekly' | 'monthly' | 'yearly'

function periodStart(period: PlanPeriod, date = new Date()): string {
  if (period === 'timeless') return '1970-01-01'
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  if (period === 'weekly') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  if (period === 'monthly') start.setDate(1)
  if (period === 'yearly') start.setMonth(0, 1)
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
}

export type AiProviderId = 'gemini' | 'openai' | 'anthropic'
export type AiWriteMode = 'ask_before_write' | 'auto_apply'
export type AiNoteWriteMode = NoteWriteMode
export type AiTransformInstruction =
  | 'summarize'
  | 'expand'
  | 'action_items'
  | 'fix_grammar'
  | 'translate'
  | 'structure'

export interface ProposedAiAction {
  module: string
  entity?: string
  operation: string
  target_id?: string | null
  write_mode?: AiNoteWriteMode
  section_heading?: string | null
  expected_version?: number
  risk_level?: 'low' | 'medium' | 'high'
  requires_confirmation?: boolean
  title?: string
  summary?: string
  payload: Record<string, unknown>
}

export interface AiInsightItem {
  title: string
  detail: string
  severity: 'info' | 'warning' | 'success'
  module: string
}

export interface AiRecommendationItem {
  title: string
  reason: string
  suggested_action?: ProposedAiAction | null
}

export interface AiSettingsState {
  provider: AiProviderId
  model: string
  write_mode: AiWriteMode
  configured_providers: Record<AiProviderId, boolean>
  key_hints: Record<AiProviderId, string | null>
}

export interface AiActionRunRecord {
  id: string
  provider: string
  model: string
  mode: string
  status: 'applied' | 'undone' | 'failed'
  prompt_summary: string
  target_modules: string[]
  applied_changes: Array<Record<string, unknown>>
  created_at: string
  undone_at?: string | null
}

export interface AiWorkspaceDigest {
  workspace_id: string
  generated_at: string
  plans?: {
    pending_count: number
    completed_count: number
    overdue_count: number
    upcoming: Array<Record<string, unknown>>
  }
  tasks?: {
    pending_count: number
    completed_count: number
    overdue_count: number
    high_priority: Array<Record<string, unknown>>
    calendar_blocks?: Array<{
      id?: string
      task_id?: string | null
      title: string
      task_title?: string
      starts_at?: string
      ends_at?: string
      version?: number
    }>
  }
  quick_notes?: {
    total_count: number
    recent: Array<Record<string, unknown>>
  }
  todos?: {
    active_count: number
    recent: Array<Record<string, unknown>>
  }
  periodic_tasks?: {
    total_count: number
    items: Array<Record<string, unknown>>
  }
  learning?: {
    active_topics: number
    unresolved_mistakes: number
    recent_mistakes: Array<Record<string, unknown>>
    subjects?: Array<Record<string, unknown>>
  }
  finance?: {
    recent_transactions_30d: number
    expense_30d: number
    income_30d: number
    recent_items?: Array<Record<string, unknown>>
    position_count?: number
    positions?: Array<Record<string, unknown>>
    budgets?: Array<Record<string, unknown>>
    recurring_count?: number
    recurring?: Array<Record<string, unknown>>
    categories?: Array<Record<string, unknown>>
  }
  activities?: {
    want_count: number
    done_count: number
    recent_want: Array<Record<string, unknown>>
  }
  workouts?: {
    total_count: number
    items: Array<Record<string, unknown>>
  }
  flashcards?: {
    total_count: number
    items: Array<Record<string, unknown>>
  }
  code_snippets?: {
    total_count: number
    items: Array<Record<string, unknown>>
  }
  recommendations_signals?: Record<string, number>
}

export interface AiConversationTurn {
  role: 'user' | 'assistant'
  content: string
  scopeLabels?: string[]
  scope_key?: string
  context_safe?: boolean
  clarificationQuestion?: string
  clarificationOptions?: Array<{ id: string; label: string; module: string }>
}

export interface AiClarificationOption {
  id: string
  label: string
  description?: string
  action: ProposedAiAction
}

export interface AiClarificationPrompt {
  question: string
  options: AiClarificationOption[]
  resolvedOptionId?: string | null
}

export interface AiAssistantRequest {
  workspace_id: string
  mode: 'analyze' | 'recommend' | 'write' | 'transform_note' | 'chat'
  prompt?: string
  scope?: AiPromptScope | null
  history?: AiConversationTurn[]
  history_context?: {version:1;user_id:string;workspace_id:string;conversation_id:string;scope_key:string}
  timezone?: string
  locale?: string
  conversation_id?: string
  request_id?: string
  auto_execute?: boolean
  provider?: AiProviderId
  model?: string
  write_mode?: AiWriteMode
  targets?: Array<{ module: string; ids?: string[]; limit?: number }>
  actions?: ProposedAiAction[]
  note_context?: {
    module?: string
    target_id?: string
    field?: string
    text: string
    instruction: AiTransformInstruction
    target_format?: NoteTargetFormat
    write_mode?: AiNoteWriteMode
    section_heading?: string
  }
}

export interface AiAssistantResponse {
  ok: boolean
  provider: string
  model: string
  write_mode: AiWriteMode
  reply: string
  insights: AiInsightItem[]
  recommendations: AiRecommendationItem[]
  proposed_actions: ProposedAiAction[]
  clarification?: AiClarificationPrompt | null
  intent?: { kind: 'answer' | 'read' | 'draft' | 'propose' | 'clarify'; routes: Array<{ module: string; entity: string; operation: string }>; question?: string } | null
  applied_run?: {
    run_id: string
    status: string
    applied_count: number
    applied_changes: Array<Record<string, unknown>>
  } | null
  transformed_text?: string
  transformed_markdown?: string
  digest?: AiWorkspaceDigest | null
  workflow?: { status: 'completed' | 'review' | 'applied' | 'incomplete'; reads: Array<{ tool: string; module: string; metric?: string; status: 'pending' | 'completed' | 'failed' }>; planned_writes: number }
  tool_trace?: Array<{ step: number; tool: string; ok: boolean; duration_ms: number }>
  error_code?: string
}

export const PROVIDER_MODELS: Record<AiProviderId, Array<{ id: string; label: string }>> = {
  gemini: [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Hızlı & Verimli)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Kapsamlı Analiz)' },
  ],
  openai: [
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Hızlı & Verimli)' },
    { id: 'gpt-4.1', label: 'GPT-4.1 (Kapsamlı Akıl Yürütme)' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (Hızlı)' },
    { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet (Derin Analiz)' },
  ],
}

const AI_LOCAL_SETTINGS_KEY = 'ai_assistant_local_settings_v1'
const AI_LOCAL_HISTORY_KEY = 'ai_assistant_local_history_v1'

// Legacy browser storage previously held unscoped plaintext provider keys.
export function clearLegacyAiLocalData(): void {
  for (const key of [AI_LOCAL_SETTINGS_KEY, AI_LOCAL_HISTORY_KEY]) {
    try { globalThis.localStorage?.removeItem(key) } catch { /* Storage may be disabled */ }
  }
}

export function defaultAiSettings(): AiSettingsState {
  return {
    provider: 'gemini',
    model: PROVIDER_MODELS.gemini[0].id,
    write_mode: 'ask_before_write',
    configured_providers: {
      gemini: false,
      openai: false,
      anthropic: false,
    },
    key_hints: {
      gemini: null,
      openai: null,
      anthropic: null,
    },
  }
}

export function isMissingSchemaRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
  const code = String(e.code || '').trim()
  if (code === 'PGRST202' || code === 'PGRST204' || code === '42883' || code === '42P01' || code === '42703') {
    return true
  }
  const text = `${String(e.message || '')} ${String(e.details || '')} ${String(e.hint || '')}`
  return /Could not find the function|schema cache|does not exist/i.test(text)
}

export function isSecureVaultPrompt(prompt: string): boolean {
  const text = String(prompt || '').trim()
  if (!text) return false
  return /(?:^|[^\p{L}\p{N}_])(?:güvenli\s+not\p{L}*|şifreli\s+not\p{L}*|kasa(?:m|n|mız|nız)?(?:da(?:ki)?|dan|ya|yı|ı)?|secure\s*notes?|secure\s*vault)(?=$|[^\p{L}\p{N}_])/iu.test(
    text,
  )
}

function assertNotSecureTarget(input: string): void {
  const normalized = String(input || '').trim().toLowerCase()
  if (normalized === 'secure' || normalized === 'secure_notes') {
    throw new Error('AI_SECURE_MODULE_FORBIDDEN')
  }
}

export function transformNoteLocally(
  rawText: string,
  instruction: AiTransformInstruction,
  targetFormat: NoteTargetFormat = 'html',
  customPrompt = '',
): { transformed_text: string; transformed_markdown: string; reply: string } {
  const markdown = htmlToStructuredMarkdown(rawText || '')
  const plain = notePlainTextPreview(rawText || '', 4000)
  const lines = markdown
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

  let resultMd = ''
  let reply = ''

  switch (instruction) {
    case 'summarize': {
      const bulletPoints = lines.slice(0, 4).map(line => `- ${line.replace(/^[-*#>\d.\s]+/, '').trim()}`)
      resultMd = [
        '### AI Özeti',
        ...(bulletPoints.length ? bulletPoints : [`- ${plain || 'Özetlenecek içerik bulunamadı.'}`]),
      ].join('\n')
      reply = 'Not içeriği ana maddeler halinde özetlendi.'
      break
    }
    case 'action_items': {
      const candidates = lines.length ? lines.slice(0, 6) : [plain || 'Yeni aksiyon maddesi']
      resultMd = [
        '### Aksiyon Maddeleri',
        ...candidates.map(item => `- [ ] ${item.replace(/^[-*#>\[\]xX\d.\s]+/, '').trim()}`),
      ].join('\n')
      reply = 'Not içindeki ifadelerden uygulanabilir görev listesi çıkarıldı.'
      break
    }
    case 'expand': {
      const base = markdown || plain || customPrompt || 'Not'
      resultMd = [
        base,
        '',
        '### Detaylandırma ve Alt Adımlar',
        '- **Hedef ve Kapsam:** Bu notun temel çıktısını netleştirin ve başarı kriterini belirleyin.',
        '- **Uygulama Adımları:** İlk hazırlık, uygulama ve kontrol aşamalarını sırayla tamamlayın.',
        '- **Risk ve Notlar:** Olası darboğazları ve bağımlılıkları takip edin.',
      ].join('\n')
      reply = 'Not kapsamı alt başlıklar ve uygulama adımlarıyla genişletildi.'
      break
    }
    case 'fix_grammar': {
      const cleaned = (markdown || plain)
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      resultMd = cleaned
        ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
        : ''
      reply = 'İmla ve noktalama düzenlemesi tamamlandı.'
      break
    }
    case 'translate': {
      const isTurkish = /[çğıöşüÇĞİÖŞÜ]|(\bve\b|\biçin\b|\bile\b|\bolarak\b)/i.test(plain)
      resultMd = isTurkish
        ? `### English Translation\n\n${markdown || plain}`
        : `### Türkçe Çeviri\n\n${markdown || plain}`
      reply = isTurkish ? 'Not İngilizce yapıya dönüştürüldü.' : 'Not Türkçe yapıya dönüştürüldü.'
      break
    }
    case 'structure':
    default: {
      const bodyItems = lines.length
        ? lines.map(line => (line.startsWith('-') || line.startsWith('#') ? line : `- ${line}`))
        : ['- Yapılandırılmış not maddesi']
      resultMd = [
        '## Yapılandırılmış Not',
        '',
        ...bodyItems,
      ].join('\n')
      reply = 'Not başlık ve maddeler halinde yapılandırıldı.'
      break
    }
  }

  const formatted =
    targetFormat === 'html'
      ? structuredMarkdownToSafeHtml(resultMd)
      : targetFormat === 'plain'
        ? notePlainTextPreview(resultMd, 8000)
        : resultMd

  return {
    transformed_text: formatted,
    transformed_markdown: resultMd,
    reply,
  }
}

function cleanTurkishNoteTitle(raw: string, fallback: string): string {
  let cleaned = String(raw || '').trim()
  cleaned = cleaned.replace(/["'“”‘’]/g, '').trim()
  cleaned = cleaned
    .replace(
      /^(?:öncelikle\s+|lütfen\s+|acaba\s+|hemen\s+)*(?:benim\s+için\s+)?(?:ideal\s+bir\s+|uygun\s+bir\s+|detaylı\s+bir\s+|kapsamlı\s+bir\s+|yeni\s+bir\s+)?/iu,
      '',
    )
    .replace(/(?:için\s+)?araştırma\s+yap(?:ıp|\s+ve\s+(?:daha\s+sonra\s+)?)?/giu, '')
    .replace(/(?:uygun\s+bir\s+|buna\s+göre\s+|hazırlayarak\s+)/giu, '')
    .replace(
      /(?:^|[^\p{L}\p{N}_])(?:antrenman\s+takipçis\p{L}*|(?:çalışma|bilgi|kelime)\s+kart\p{L}*|kart\s+(?:destes\p{L}*|koleksiyon\p{L}*)|takvim\p{L}*|görev\p{L}*|detaylı\s+not\p{L}*|hızlı\s+not\p{L}*|plan\p{L}*|periyodik\s+(?:iş\p{L}*|görev\p{L}*|rutin\p{L}*)|öğrenme\s+takipçis\p{L}*|kod\s+(?:parçacığ\p{L}*|kütüphanes\p{L}*)|listeler\p{L}*)(?:\s+(?:kısmın\p{L}*|alanın\p{L}*|sekmesin\p{L}*|modülün\p{L}*|bölümün\p{L}*))?\s*/giu,
      ' ',
    )
    .replace(/^(?:bugün|yarın)\s+için\s+/iu, '')
    .trim()
  cleaned = cleaned
    .replace(
      /(?:^|\s+)(?:ekle(?:yip|yebilir\p{L}*|yin|yelim)?|oluştur\p{L}*|yaz(?:abilir\p{L}*|ın|alım)?|kaydet\p{L}*|gir(?:ebilir\p{L}*|in|elim)?|not\s+al\p{L}*|aktar\p{L}*)[.!?]*$/iu,
      '',
    )
    .trim()
  cleaned = cleaned.replace(/\s+(?:isimli|adlı|başlıklı)\s+(?:bir\s+)?(?:not|görev|kayıt|etkinlik|koleksiyon|deste).*$/iu, '').trim()
  cleaned = cleaned.replace(/\bverisini$/iu, 'verisi')
  cleaned = cleaned.replace(/\bkaydını$/iu, 'kaydı')
  cleaned = cleaned.replace(/\bnotunu$/iu, 'notu')
  cleaned = cleaned.replace(/\s{2,}/g, ' ').trim()
  return cleaned.slice(0, 140) || fallback
}

interface WorkoutExerciseSpec {
  name: string
  catalogId: string
  equipment: string
  muscles: string[]
  sets: number
  reps: string
  restSeconds: number
  tempo: string
  notes: string
  imageUrl: string
  isCompleted: boolean
}

function parseWorkoutDay(text: string): string {
  const lower = text.toLocaleLowerCase('tr')
  if (lower.includes('pazartesi')) return 'Monday'
  if (lower.includes('salı')) return 'Tuesday'
  if (lower.includes('çarşamba')) return 'Wednesday'
  if (lower.includes('perşembe')) return 'Thursday'
  if (lower.includes('cuma')) return 'Friday'
  if (lower.includes('cumartesi')) return 'Saturday'
  if (lower.includes('pazar')) return 'Sunday'
  return 'Any'
}

function buildWorkoutProgramForPrompt(text: string): {
  title: string
  dayOfWeek: string
  exercises: WorkoutExerciseSpec[]
  researchReply: string
} {
  const lower = text.toLocaleLowerCase('tr')
  const dayOfWeek = parseWorkoutDay(text)

  if (/(sırt|kanat|\blat\b|barfiks|çekiş|pull|deadlift|row)/iu.test(lower)) {
    const exercises: WorkoutExerciseSpec[] = [
      {
        name: 'Pullups',
        catalogId: 'Pullups',
        equipment: 'body only',
        muscles: ['lats'],
        sets: 4,
        reps: '6-10',
        restSeconds: 120,
        tempo: '2-1-2',
        notes: 'Dikey çekiş (genişlik): Kürek kemiklerini aşağı bastırarak göğsü bara yaklaştırın.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Barbell Deadlift',
        catalogId: 'Barbell_Deadlift',
        equipment: 'barbell',
        muscles: ['lower back'],
        sets: 3,
        reps: '6-8',
        restSeconds: 150,
        tempo: '2-0-1',
        notes: 'Arka zincir ve alt sırt gücü: Nötr omurga ve sıkı karın kası ile kalçadan menteşe.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Wide-Grip Lat Pulldown',
        catalogId: 'Wide-Grip_Lat_Pulldown',
        equipment: 'cable',
        muscles: ['lats'],
        sets: 4,
        reps: '10-12',
        restSeconds: 90,
        tempo: '2-1-2',
        notes: 'Latissimus dorsi genişliği: Dirsekleri belinize doğru çekip alt noktada 1 sn sıkıştırın.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Seated Cable Rows',
        catalogId: 'Seated_Cable_Rows',
        equipment: 'cable',
        muscles: ['middle back'],
        sets: 4,
        reps: '10-12',
        restSeconds: 90,
        tempo: '2-1-2',
        notes: 'Orta sırt kalınlığı (Rhomboid & Trapez): Belden ivme almadan kürek kemiklerini birbirine yaklaştırın.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'One-Arm Dumbbell Row',
        catalogId: 'One-Arm_Dumbbell_Row',
        equipment: 'dumbbell',
        muscles: ['middle back'],
        sets: 3,
        reps: '10-12',
        restSeconds: 75,
        tempo: '2-1-2',
        notes: 'Tek taraflı denge: Sağ ve sol sırt simetrisi için tam esneme ile kontrollü çekiş.',
        imageUrl: '',
        isCompleted: false,
      },
    ]
    const researchReply = [
      '### Sırt Antrenmanı Bilimsel Araştırma & Program Özeti',
      '- **Biyomekanik Denge:** İdeal sırt gelişimi için **dikey çekiş** (kanat genişliği: `Pullups`, `Wide-Grip Lat Pulldown`), **yatay çekiş** (orta sırt/rhomboid kalınlığı: `Seated Cable Rows`, `One-Arm Dumbbell Row`) ve **arka zincir kuvveti** (`Barbell Deadlift`) birlikte planlanmalıdır.',
      '- **Hacim ve Progresyon:** Haftalık 15–18 çalışma seti, büyük bileşik hareketlerde **120–150 sn**, izole/makara çekişlerde **75–90 sn** dinlenme ile optimal mekanik gerilim sağlar.',
      '- **Hazırlanan Program (Antrenman Takipçisi):** `İdeal Sırt Antrenmanı Programı (Genişlik & Kalınlık)` (5 egzersiz, katalog görselli ve tempo/not detaylı) eklenecek şekilde yapılandırıldı.',
    ].join('\n')
    return {
      title: 'İdeal Sırt Antrenmanı Programı (Genişlik & Kalınlık)',
      dayOfWeek,
      exercises,
      researchReply,
    }
  }

  if (/(göğüs|chest|bench|push|şınav)/iu.test(lower)) {
    const exercises: WorkoutExerciseSpec[] = [
      {
        name: 'Barbell Bench Press - Medium Grip',
        catalogId: 'Barbell_Bench_Press_-_Medium_Grip',
        equipment: 'barbell',
        muscles: ['chest'],
        sets: 4,
        reps: '6-8',
        restSeconds: 150,
        tempo: '3-1-1',
        notes: 'Ana bileşik itiş: Kürek kemikleri geriye/aşağı sabitlenmiş kontrollü iniş.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Incline Dumbbell Press',
        catalogId: 'Incline_Dumbbell_Press',
        equipment: 'dumbbell',
        muscles: ['chest'],
        sets: 4,
        reps: '8-12',
        restSeconds: 90,
        tempo: '2-1-2',
        notes: 'Üst göğüs (clavicular head) odaklı 30 derece eğimli pres.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Dumbbell Shoulder Press',
        catalogId: 'Dumbbell_Shoulder_Press',
        equipment: 'dumbbell',
        muscles: ['shoulders'],
        sets: 3,
        reps: '8-10',
        restSeconds: 90,
        tempo: '2-0-1',
        notes: 'Ön omuz ve üst itiş stabilitesi.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Triceps Pushdown',
        catalogId: 'Triceps_Pushdown',
        equipment: 'cable',
        muscles: ['triceps'],
        sets: 3,
        reps: '12-15',
        restSeconds: 60,
        tempo: '2-1-2',
        notes: 'Dirsekler sabit arka kol izolasyonu.',
        imageUrl: '',
        isCompleted: false,
      },
    ]
    return {
      title: 'İdeal Göğüs & İtiş Antrenmanı Programı',
      dayOfWeek,
      exercises,
      researchReply:
        '### Göğüs & İtiş Araştırması\n- Yatay + eğimli (incline) pres kombinasyonu ve yardımcı arka kol izolasyonuyla 4 egzersizlik itiş programı hazırlandı.',
    }
  }

  if (/(bacak|leg|squat|kalça|quad)/iu.test(lower)) {
    const exercises: WorkoutExerciseSpec[] = [
      {
        name: 'Barbell Full Squat',
        catalogId: 'Barbell_Full_Squat',
        equipment: 'barbell',
        muscles: ['quadriceps'],
        sets: 4,
        reps: '6-8',
        restSeconds: 150,
        tempo: '3-1-1',
        notes: 'Derin çömelme mekaniği: Diz-parmak ucu hizalamasını koruyun.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Leg Press',
        catalogId: 'Leg_Press',
        equipment: 'machine',
        muscles: ['quadriceps'],
        sets: 4,
        reps: '10-12',
        restSeconds: 90,
        tempo: '2-1-2',
        notes: 'Ön bacak hipertrofisi: Beli koltuktan kaldırmadan tam hareket açıklığı.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Barbell Deadlift',
        catalogId: 'Barbell_Deadlift',
        equipment: 'barbell',
        muscles: ['lower back'],
        sets: 3,
        reps: '6-8',
        restSeconds: 120,
        tempo: '2-0-1',
        notes: 'Arka bacak ve kalça aktivasyonu.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Plank',
        catalogId: 'Plank',
        equipment: 'body only',
        muscles: ['abdominals'],
        sets: 3,
        reps: '45-60 sn',
        restSeconds: 60,
        tempo: 'Izometrik',
        notes: 'Gövde stabilitesi ve omurga koruması.',
        imageUrl: '',
        isCompleted: false,
      },
    ]
    return {
      title: 'Alt Vücut & Güç Antrenmanı Programı',
      dayOfWeek,
      exercises,
      researchReply:
        '### Bacak & Alt Vücut Araştırması\n- Squat, hip hinge ve makine hacim dengesiyle 4 egzersizlik bacak programı hazırlandı.',
    }
  }

  if (/(omuz|kol|biceps|triceps|shoulder|arm)/iu.test(lower)) {
    const exercises: WorkoutExerciseSpec[] = [
      {
        name: 'Dumbbell Shoulder Press',
        catalogId: 'Dumbbell_Shoulder_Press',
        equipment: 'dumbbell',
        muscles: ['shoulders'],
        sets: 4,
        reps: '8-10',
        restSeconds: 90,
        tempo: '2-1-1',
        notes: 'Omuz kütlesi için temel dikey itiş.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Side Lateral Raise',
        catalogId: 'Side_Lateral_Raise',
        equipment: 'dumbbell',
        muscles: ['shoulders'],
        sets: 4,
        reps: '12-15',
        restSeconds: 60,
        tempo: '2-1-2',
        notes: 'Yan omuz genişliği için kontrollü açış.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Dumbbell Bicep Curl',
        catalogId: 'Dumbbell_Bicep_Curl',
        equipment: 'dumbbell',
        muscles: ['biceps'],
        sets: 3,
        reps: '10-12',
        restSeconds: 60,
        tempo: '2-1-2',
        notes: 'Ön kol izolasyonu.',
        imageUrl: '',
        isCompleted: false,
      },
      {
        name: 'Triceps Pushdown',
        catalogId: 'Triceps_Pushdown',
        equipment: 'cable',
        muscles: ['triceps'],
        sets: 3,
        reps: '10-12',
        restSeconds: 60,
        tempo: '2-1-2',
        notes: 'Arka kol izolasyonu.',
        imageUrl: '',
        isCompleted: false,
      },
    ]
    return {
      title: 'Omuz & Kol Gelişim Programı',
      dayOfWeek,
      exercises,
      researchReply:
        '### Omuz & Kol Antrenmanı Araştırması\n- Dikey itiş, yan omuz açışı ve kol antagonist süperset yapısıyla 4 egzersiz hazırlandı.',
    }
  }

  const exercises: WorkoutExerciseSpec[] = [
    {
      name: 'Barbell Full Squat',
      catalogId: 'Barbell_Full_Squat',
      equipment: 'barbell',
      muscles: ['quadriceps'],
      sets: 3,
      reps: '8-10',
      restSeconds: 120,
      tempo: '2-1-1',
      notes: 'Alt vücut temel bileşik egzersiz.',
      imageUrl: '',
      isCompleted: false,
    },
    {
      name: 'Barbell Bench Press - Medium Grip',
      catalogId: 'Barbell_Bench_Press_-_Medium_Grip',
      equipment: 'barbell',
      muscles: ['chest'],
      sets: 3,
      reps: '8-10',
      restSeconds: 120,
      tempo: '2-1-1',
      notes: 'Üst vücut temel itiş.',
      imageUrl: '',
      isCompleted: false,
    },
    {
      name: 'Bent Over Barbell Row',
      catalogId: 'Bent_Over_Barbell_Row',
      equipment: 'barbell',
      muscles: ['middle back'],
      sets: 3,
      reps: '8-10',
      restSeconds: 90,
      tempo: '2-1-2',
      notes: 'Üst vücut temel çekiş.',
      imageUrl: '',
      isCompleted: false,
    },
    {
      name: 'Plank',
      catalogId: 'Plank',
      equipment: 'body only',
      muscles: ['abdominals'],
      sets: 3,
      reps: '45 sn',
      restSeconds: 60,
      tempo: 'Izometrik',
      notes: 'Core stabilizasyonu.',
      imageUrl: '',
      isCompleted: false,
    },
  ]
  return {
    title: 'Dengeli Tüm Vücut Antrenman Programı',
    dayOfWeek,
    exercises,
    researchReply:
      '### Antrenman Programı Araştırması\n- Temel çömelme, yatay itiş, yatay çekiş ve core stabilitesi hareketlerinden oluşan dengeli program hazırlandı.',
  }
}

function parseCalendarEventFromPrompt(text: string): {
  title: string
  description: string
  dueOn: string
  dateDisplay: string
  startsAt: string
  endsAt: string
  startTimeStr: string
  endTimeStr: string
  timezone: string
  estimateMinutes: number
} {
  const now = new Date()
  let year = now.getFullYear()
  let month = now.getMonth() + 1
  let day = now.getDate()

  const trDateMatch = text.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/)
  const isoDateMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (trDateMatch) {
    day = Math.min(31, Math.max(1, Number(trDateMatch[1])))
    month = Math.min(12, Math.max(1, Number(trDateMatch[2])))
    year = Number(trDateMatch[3])
  } else if (isoDateMatch) {
    year = Number(isoDateMatch[1])
    month = Math.min(12, Math.max(1, Number(isoDateMatch[2])))
    day = Math.min(31, Math.max(1, Number(isoDateMatch[3])))
  } else if (/\byarın\b/iu.test(text)) {
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    year = tmr.getFullYear()
    month = tmr.getMonth() + 1
    day = tmr.getDate()
  } else if (/\böbür\s+gün\b/iu.test(text)) {
    const next2 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2)
    year = next2.getFullYear()
    month = next2.getMonth() + 1
    day = next2.getDate()
  }

  let startHour = 9
  let startMin = 0
  let durationMinutes = 60

  const rangeMatch = text.match(/(?:saat\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3])[:.]([0-5]\d)/iu)
  const saatMatch = text.match(/\bsaat\s*([01]?\d|2[0-3])(?:[:.]([0-5]\d))?/iu)
  const colonMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/)

  if (rangeMatch) {
    startHour = Number(rangeMatch[1])
    startMin = Number(rangeMatch[2])
    const endHour = Number(rangeMatch[3])
    const endMin = Number(rangeMatch[4])
    const diff = endHour * 60 + endMin - (startHour * 60 + startMin)
    if (diff > 0) durationMinutes = diff
  } else if (saatMatch) {
    startHour = Number(saatMatch[1])
    startMin = saatMatch[2] ? Number(saatMatch[2]) : 0
  } else if (colonMatch) {
    startHour = Number(colonMatch[1])
    startMin = Number(colonMatch[2])
  }

  const startDate = new Date(year, month - 1, day, startHour, startMin, 0, 0)
  const endDate = new Date(startDate.getTime() + durationMinutes * 60000)

  const pad = (n: number) => String(n).padStart(2, '0')
  const dueOn = `${startDate.getFullYear()}-${pad(startDate.getMonth() + 1)}-${pad(startDate.getDate())}`
  const dateDisplay = `${pad(startDate.getDate())}.${pad(startDate.getMonth() + 1)}.${startDate.getFullYear()}`
  const startTimeStr = `${pad(startDate.getHours())}:${pad(startDate.getMinutes())}`
  const endTimeStr = `${pad(endDate.getHours())}:${pad(endDate.getMinutes())}`
  const timezone =
    typeof Intl !== 'undefined' && Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC'

  let title = ''
  const namedMatch = text.match(
    /(.+?)\s+(?:isimli|adlı|başlıklı)\s+(?:bir\s+)?(?:not|görev|etkinlik|kayıt|randevu|toplantı)/iu,
  )
  if (namedMatch?.[1]) {
    title = namedMatch[1]
      .replace(/^(?:takvim(?:e|de)?|bugün|yarın|için|lütfen|\s)+/giu, '')
      .replace(/\b(?:takvim(?:e|de)?|bugün|yarın)\s+için\b/giu, '')
      .trim()
  }

  let description = ''
  const trailingNoteMatch =
    text.match(/.*\biçin\s+(.+?)\s+(?:ekle|oluştur|yaz|kaydet|gir)[.!?]*$/iu) ||
    text.match(/saat\s*\d{1,2}(?:[:.]\d{2})?(?:\s*[-–]\s*\d{1,2}(?:[:.]\d{2}))?\s+için\s+(.+?)[.!?]*$/iu)
  if (trailingNoteMatch?.[1]) {
    const candidate = trailingNoteMatch[1].trim()
    if (!/(?:isimli|adlı|başlıklı)/iu.test(candidate)) {
      description = candidate
    }
  }

  if (!title) {
    title = cleanTurkishNoteTitle(
      text
        .replace(/\b\d{1,2}[./]\d{1,2}[./]\d{4}\b/g, '')
        .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
        .replace(/\bsaat\s*\d{1,2}(?:[:.]\d{2})?(?:\s*[-–]\s*\d{1,2}(?:[:.]\d{2}))?/giu, ''),
      'Takvim Etkinliği',
    )
  }

  if (!description) {
    description = title
  }

  return {
    title: title.slice(0, 140),
    description: description.slice(0, 2000),
    dueOn,
    dateDisplay,
    startsAt: startDate.toISOString(),
    endsAt: endDate.toISOString(),
    startTimeStr,
    endTimeStr,
    timezone,
    estimateMinutes: durationMinutes,
  }
}

const CREATE_VERB_RE =
  /(?:^|[^\p{L}\p{N}_])(ekle(?:yip|yebilir\p{L}*|yin|yelim)?|oluştur\p{L}*|yaz(?:abilir\p{L}*|ın|alım)?|kaydet\p{L}*|gir(?:ebilir\p{L}*|in|elim)?|not\s+al\p{L}*|aktar\p{L}*|hazırla\p{L}*|programla\p{L}*|planla\p{L}*)(?=$|[^\p{L}\p{N}_])/iu

const ESSENTIAL_EN_TR_CARDS: Array<{ front: string; back: string }> = [
  { front: 'Time (noun)', back: 'Zaman — Örn: "Time is valuable." (Zaman değerlidir.)' },
  { front: 'People (noun)', back: 'İnsanlar — Örn: "Many people work together." (Birçok insan birlikte çalışır.)' },
  { front: 'Work (noun / verb)', back: 'İş / Çalışmak — Örn: "I finish my work early." (İşimi erken bitiririm.)' },
  { front: 'Learn (verb)', back: 'Öğrenmek — Örn: "We learn something new every day." (Her gün yeni bir şey öğreniriz.)' },
  { front: 'Think (verb)', back: 'Düşünmek — Örn: "Think before you decide." (Karar vermeden önce düşün.)' },
  { front: 'Understand (verb)', back: 'Anlamak — Örn: "I understand the plan clearly." (Planı net anlıyorum.)' },
  { front: 'Important (adjective)', back: 'Önemli — Örn: "This step is very important." (Bu adım çok önemlidir.)' },
  { front: 'Because (conjunction)', back: 'Çünkü / ...dığı için — Örn: "I stayed because it rained." (Yağmur yağdığı için kaldım.)' },
  { front: 'Before / After (prep.)', back: 'Önce / Sonra — Örn: "Review before and after practice." (Pratik öncesi ve sonrası tekrar et.)' },
  { front: 'Goal (noun)', back: 'Hedef / Amaç — Örn: "Focus on one clear goal today." (Bugün tek bir net hedefe odaklan.)' },
  { front: 'Improve (verb)', back: 'Geliştirmek — Örn: "Daily practice improves memory." (Günlük pratik hafızayı geliştirir.)' },
  { front: 'Question (noun)', back: 'Soru — Örn: "Ask a clear question." (Net bir soru sor.)' },
  { front: 'Answer (noun / verb)', back: 'Cevap / Yanıtlamak — Örn: "Check the right answer." (Doğru cevabı kontrol et.)' },
  { front: 'Change (noun / verb)', back: 'Değişiklik / Değiştirmek — Örn: "Small changes matter." (Küçük değişiklikler önemlidir.)' },
  { front: 'Remember (verb)', back: 'Hatırlamak — Örn: "Remember key examples." (Temel örnekleri hatırla.)' },
  { front: 'Today (adverb / noun)', back: 'Bugün — Örn: "Start studying today." (Çalışmaya bugün başla.)' },
  { front: 'Habit (noun)', back: 'Alışkanlık — Örn: "Build a reading habit." (Okuma alışkanlığı kazan.)' },
  { front: 'Create (verb)', back: 'Oluşturmak / Yaratmak — Örn: "Create your study deck." (Çalışma desteni oluştur.)' },
  { front: 'Need (noun / verb)', back: 'İhtiyaç / İhtiyaç duymak — Örn: "What do you need?" (Neye ihtiyacın var?)' },
  { front: 'Success (noun)', back: 'Başarı — Örn: "Consistency leads to success." (İstikrar başarıya götürür.)' },
]

function buildFlashcardDeckForPrompt(text: string): {
  title: string
  cards: Array<{ front: string; back: string }>
  researchReply: string
} {
  const lower = text.toLocaleLowerCase('tr')
  const countMatch =
    text.match(/\b(\d{1,2})\s*(?:tane|adet|kelime|kart|madde|soru|ingilizce|english)\b/iu) ||
    text.match(/(?:ilk|en\s+önemli|temel)\s+(\d{1,2})\b/iu)
  const isEnglishVocab =
    /(ingilizce|english)/iu.test(lower) && /(kelime|sözcük|türkçe|word|vocabulary|temel)/iu.test(lower)

  const requestedCount = countMatch
    ? Math.max(1, Math.min(20, Number(countMatch[1])))
    : isEnglishVocab
      ? 10
      : 5

  if (isEnglishVocab) {
    const cards = ESSENTIAL_EN_TR_CARDS.slice(0, requestedCount)
    const title = `Temel İngilizce - Türkçe Kelime Kartları (İlk ${cards.length})`
    const previewLines = cards
      .slice(0, 6)
      .map((card, idx) => `${idx + 1}. **${card.front}** → ${card.back}`)
    const researchReply = [
      `### Bilgi Kartları Koleksiyonu Hazırlandı`,
      `- **Koleksiyon:** \`${title}\``,
      `- **Kart Sayısı:** ${cards.length} İngilizce ↔ Türkçe kart (en sık kullanılan günlük ve akademik temel kelimeler + örnek cümleler)`,
      ...previewLines,
      cards.length > 6 ? `- ...ve **${cards.length - 6}** kart daha onaylandığında eklenecektir.` : '',
    ]
      .filter(Boolean)
      .join('\n')
    return { title, cards, researchReply }
  }

  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*+•\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 3 && !/^bilgi\s+kartlar/iu.test(l))
  if (rawLines.length >= 2) {
    const parsedCards = rawLines.slice(0, 15).map((line, idx) => {
      const sepMatch = line.match(/^([^:—–-]{2,80})\s*[:—–-]\s*(.+)$/)
      if (sepMatch?.[1] && sepMatch?.[2]) {
        return { front: sepMatch[1].trim(), back: sepMatch[2].trim() }
      }
      return { front: `Kavram ${idx + 1}: ${line.slice(0, 60)}`, back: line }
    })
    const deckTitle = cleanTurkishNoteTitle(rawLines[0] || 'Not Özeti', 'Not Kartları')
    const title = `${deckTitle} Bilgi Kartları (${parsedCards.length} Kart)`
    const researchReply = [
      `### Bilgi Kartları Koleksiyonu Hazırlandı`,
      `- **Koleksiyon:** \`${title}\``,
      `- **Kart Sayısı:** ${parsedCards.length} nottan çıkarılmış soru-cevap kartı`,
    ].join('\n')
    return { title, cards: parsedCards, researchReply }
  }

  const strippedTopic = cleanTurkishNoteTitle(
    text.replace(/(?:yeni\s+bir\s+)?(?:koleksiyon|deste)\s*(?:ekle|oluştur)?/giu, ' '),
    'Çalışma Konusu',
  )
  const topicLabel = strippedTopic || 'Genel Tekrar'
  const cards = Array.from({ length: requestedCount }, (_, idx) => ({
    front: `${topicLabel} — Soru ${idx + 1}`,
    back: `${topicLabel} temel kavramı ve kısa açıklama (${idx + 1}/${requestedCount})`,
  }))
  const title = `${topicLabel} Bilgi Kartları (${cards.length} Kart)`
  const researchReply = [
    `### Bilgi Kartları Koleksiyonu Hazırlandı`,
    `- **Koleksiyon:** \`${title}\``,
    `- **Kart Sayısı:** ${cards.length} yapılandırılmış soru-cevap kartı`,
  ].join('\n')
  return { title, cards, researchReply }
}

export type PromptIntentKind = 'update' | 'delete' | 'complete' | 'create' | 'analyze'

export function classifyPromptIntent(prompt: string): PromptIntentKind {
  const text = String(prompt || '').trim()
  if (!text) return 'analyze'

  const hasQuote = /(?:["“][^"”]+["”]|(?:^|[\s(])['‘][^'’]+['’](?=$|[\s.,:;!?)]))/.test(text)
  const hasRecordRef =
    hasQuote ||
    /(?:yazan|başlıklı|isimli|adlı|ifadesini|metnini|notunu|başlığını|kaydını|planını|görevini|içeriğini|adını)/iu.test(
      text,
    )

  const hasTransformPhrase =
    /(?:ifadesini|metnini|notunu|başlığını|kaydını|planını|görevini|içeriğini|adını)\s+.+?\s+olarak\s+(?:güncelle|değiştir|yap|ayarla|çevir|düzenle|düzelt)/iu.test(
      text,
    )
  const hasTargetedAppend =
    /(?:yazan|başlıklı|isimli|adlı)\s+.+?\s+(?:sonuna|altına|başına|içine|üzerine)\s+.+?\s+(?:ekle|yaz)(?:$|\s|[.!?])/iu.test(
      text,
    ) ||
    (hasQuote && /(?:sonuna|altına|başına|içine|üzerine)\s+.+?\s+(?:ekle|yaz)(?:$|\s|[.!?])/iu.test(text))
  const hasUpdateVerb =
    /(?:^|[^\p{L}\p{N}_])(güncelle\p{L}*|değiştir\p{L}*|düzenle\p{L}*|düzelt\p{L}*|revize\s+et\p{L}*|yeniden\s+adlandır\p{L}*)(?=$|[^\p{L}\p{N}_])/iu.test(
      text,
    )
  const hasDeleteVerb =
    /(?:^|[^\p{L}\p{N}_])(sil(?:ebil\p{L}*|in|elim)?|kaldır\p{L}*|çöp\s+kutusuna\s+(?:taşı\p{L}*|at\p{L}*))(?=$|[^\p{L}\p{N}_])/iu.test(
      text,
    )
  const hasCompleteVerb =
    /(?:^|[^\p{L}\p{N}_])(tamamla(?:ndı)?(?:\s+olarak\s+işaretle)?|bitir\p{L}*|yapıldı\s+olarak\s+işaretle)(?=$|[^\p{L}\p{N}_])/iu.test(
      text,
    )

  const isAnalyticalQuestion =
    /(?:analiz\s+et|incele|karşılaştır|raporla|özetle|durumum\s+nedir|neler\s+var|şuan\s+öyle\s+mi)/iu.test(text) &&
    !hasTransformPhrase &&
    !hasTargetedAppend &&
    !hasRecordRef

  if (isAnalyticalQuestion) return 'analyze'
  if (hasTransformPhrase || hasTargetedAppend || (hasUpdateVerb && hasRecordRef)) return 'update'
  if (hasDeleteVerb && hasRecordRef) return 'delete'
  if (hasCompleteVerb && hasRecordRef) return 'complete'
  if (hasUpdateVerb) return 'update'
  if (hasDeleteVerb) return 'delete'
  if (CREATE_VERB_RE.test(text)) return 'create'
  return 'analyze'
}

const MODULE_DISPLAY_TR: Record<string, string> = {
  quick_notes: 'Hızlı Notlar',
  plans: 'Planlar',
  todos: 'Detaylı Notlar',
  tasks: 'Görevler',
  calendar: 'Takvim',
  periodic: 'Periyodik Rutinler',
  workout: 'Antrenman Takipçisi',
  flashcards: 'Bilgi / Çalışma Kartları',
  activities: 'Listelerim',
  finance: 'Finans',
  learning: 'Öğrenme Takipçisi',
  code: 'Kod Parçacıkları',
}

interface SearchableDigestRecord {
  id: string
  module: string
  title: string
  preview: string
  source_table?: string
  version?: number
}

function normalizeTrSearch(value: unknown): string {
  return String(value || '')
    .replace(/["'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('tr')
}

function detectExplicitTargetModule(text: string): string | null {
  if (/hızlı\s+not\p{L}*/iu.test(text)) return 'quick_notes'
  if (/detaylı\s+not\p{L}*|zengin\s+not\p{L}*/iu.test(text)) return 'todos'
  if (/periyodik\s+(?:iş\p{L}*|görev\p{L}*|rutin\p{L}*)|(?:^|[^\p{L}])rutin\p{L}*/iu.test(text)) return 'periodic'
  if (/takvim\p{L}*|randevu\p{L}*|etkinlik\p{L}*/iu.test(text)) return 'calendar'
  if (/antrenman\p{L}*|spor\s+program\p{L}*/iu.test(text)) return 'workout'
  if (/(?:bilgi|çalışma|kelime)\s+kart\p{L}*|flashcard\p{L}*/iu.test(text)) return 'flashcards'
  if (/öğrenme\s+takipçis\p{L}*|hata\s+not\p{L}*/iu.test(text)) return 'learning'
  if (/kod\s+(?:parçacığ\p{L}*|kütüphanes\p{L}*)|snippet/iu.test(text)) return 'code'
  if (/listeler\p{L}*|aktivite\p{L}*/iu.test(text)) return 'activities'
  if (/finans\p{L}*/iu.test(text)) return 'finance'
  if (/görev\p{L}*/iu.test(text)) return 'tasks'
  if (/(?:^|[^\p{L}])plan\p{L}*/iu.test(text)) return 'plans'
  return null
}

function extractQuotedSegments(text: string): string[] {
  const results: string[] = []
  const re = /"([^"\n]{1,240})"|“([^”\n]{1,240})”|(?:^|[\s(])'([^'\n]{1,240})'(?=$|[\s.,:;!?)])|(?:^|[\s(])‘([^’\n]{1,240})’(?=$|[\s.,:;!?)])/gu
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const val = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim()
    if (val) results.push(val)
  }
  return results
}

function collectSearchableRecords(digest: AiWorkspaceDigest | null | undefined, moduleFilter: string | null): SearchableDigestRecord[] {
  if (!digest) return []
  const out: SearchableDigestRecord[] = []
  const allow = (mod: string) => !moduleFilter || moduleFilter === mod

  if (allow('quick_notes')) {
    for (const q of digest.quick_notes?.recent || []) {
      if (!q?.id) continue
      out.push({
        id: String(q.id),
        module: 'quick_notes',
        title: String(q.title || q.content || ''),
        preview: String(q.notes_preview || ''),
        source_table: String(q.source_table || 'plans'),
        version: typeof q.version === 'number' ? q.version : undefined,
      })
    }
  }
  if (allow('plans')) {
    for (const p of digest.plans?.upcoming || []) {
      if (!p?.id) continue
      out.push({
        id: String(p.id),
        module: 'plans',
        title: String(p.title || ''),
        preview: String(p.notes_preview || ''),
        source_table: String(p.source_table || 'plans'),
        version: typeof p.version === 'number' ? p.version : undefined,
      })
    }
  }
  if (allow('todos')) {
    for (const t of digest.todos?.recent || []) {
      if (!t?.id) continue
      out.push({
        id: String(t.id),
        module: 'todos',
        title: String(t.title || ''),
        preview: String(t.preview || ''),
        source_table: 'todos',
        version: typeof t.version === 'number' ? t.version : undefined,
      })
    }
  }
  if (allow('tasks') || allow('calendar')) {
    for (const t of digest.tasks?.high_priority || []) {
      if (!t?.id) continue
      out.push({
        id: String(t.id),
        module: 'tasks',
        title: String(t.title || ''),
        preview: String(t.notes_preview || ''),
        source_table: 'work_tasks',
        version: typeof t.version === 'number' ? t.version : undefined,
      })
    }
    for (const b of digest.tasks?.calendar_blocks || []) {
      const bTitle = String(b?.title || '').trim()
      if (b?.task_id && bTitle) {
        const linkedTask = (digest.tasks?.high_priority || []).find(
          t => String(t?.id || '') === String(b.task_id),
        )
        out.push({
          id: String(b.task_id),
          module: 'tasks',
          title: bTitle,
          preview: String(b.task_title || linkedTask?.title || ''),
          source_table: 'work_tasks',
          version: typeof linkedTask?.version === 'number' ? linkedTask.version : undefined,
        })
      } else if (!b?.task_id && b?.id) {
        out.push({
          id: String(b.id),
          module: 'calendar',
          title: bTitle,
          preview: '',
          source_table: 'work_blocks',
          version: typeof b.version === 'number' ? b.version : undefined,
        })
      }
    }
  }
  if (allow('periodic')) {
    for (const p of digest.periodic_tasks?.items || []) {
      if (!p?.id) continue
      out.push({
        id: String(p.id),
        module: 'periodic',
        title: String(p.title || ''),
        preview: String(p.notes_preview || ''),
        source_table: 'periodic_tasks',
        version: typeof p.version === 'number' ? p.version : undefined,
      })
    }
  }
  if (allow('activities')) {
    for (const a of digest.activities?.recent_want || []) {
      if (!a?.id) continue
      out.push({
        id: String(a.id),
        module: 'activities',
        title: String(a.title || ''),
        preview: String(a.notes_preview || ''),
        source_table: 'activity_items',
        version: typeof a.version === 'number' ? a.version : undefined,
      })
    }
  }
  if (allow('workout')) {
    for (const w of digest.workouts?.items || []) {
      if (!w?.id) continue
      out.push({
        id: String(w.id),
        module: 'workout',
        title: String(w.title || ''),
        preview: String(w.day_of_week || ''),
        source_table: 'workout_routines',
        version: typeof w.version === 'number' ? w.version : undefined,
      })
    }
  }
  if (allow('flashcards')) {
    for (const f of digest.flashcards?.items || []) {
      if (!f?.id) continue
      out.push({
        id: String(f.id),
        module: 'flashcards',
        title: String(f.title || ''),
        preview: '',
        source_table: 'flashcard_decks',
        version: typeof f.version === 'number' ? f.version : undefined,
      })
    }
  }
  if (allow('code')) {
    for (const c of digest.code_snippets?.items || []) {
      if (!c?.id) continue
      out.push({
        id: String(c.id),
        module: 'code',
        title: String(c.title || ''),
        preview: String(c.language || ''),
        source_table: 'code_snippets',
        version: typeof c.version === 'number' ? c.version : undefined,
      })
    }
  }
  if (allow('learning')) {
    for (const s of digest.learning?.subjects || []) {
      if (!s?.id) continue
      const topics = Array.isArray(s.topics) ? (s.topics as Array<Record<string, unknown>>) : []
      const topicsText = topics.map(t => String(t?.title || '')).filter(Boolean).join(', ')
      out.push({
        id: String(s.id),
        module: 'learning',
        title: String(s.title || ''),
        preview: topicsText,
        source_table: 'learning_subjects',
        version: typeof s.version === 'number' ? s.version : undefined,
      })
      for (const topic of topics) {
        if (!topic?.id) continue
        out.push({
          id: String(topic.id),
          module: 'learning',
          title: String(topic.title || ''),
          preview: `${String(s.title || '')} ${String(topic.status || 'todo')}`.trim(),
          source_table: 'learning_subjects_items',
          version: typeof topic.version === 'number' ? topic.version : undefined,
        })
      }
    }
    for (const m of digest.learning?.recent_mistakes || []) {
      if (!m?.id) continue
      out.push({
        id: String(m.id),
        module: 'learning',
        title: String(m.title || m.prompt || ''),
        preview: String(m.subject_title || m.topic_title || m.solution || ''),
        source_table: 'learning_mistakes',
        version: typeof m.version === 'number' ? m.version : undefined,
      })
    }
  }
  if (allow('activities')) {
    const actBag = (digest.activities || {}) as Record<string, unknown>
    const rawActItems = [
      ...(Array.isArray(actBag.recent_items) ? (actBag.recent_items as Array<Record<string, unknown>>) : []),
      ...(Array.isArray(actBag.recent_want) ? (actBag.recent_want as Array<Record<string, unknown>>) : []),
    ]
    const seenAct = new Set<string>()
    for (const a of rawActItems) {
      const aid = String(a?.id || '')
      if (!aid || seenAct.has(aid)) continue
      seenAct.add(aid)
      out.push({
        id: aid,
        module: 'activities',
        title: String(a.title || ''),
        preview: `${String(a.type || '')} ${String(a.status || '')}`.trim(),
        source_table: 'activity_items',
        version: typeof a.version === 'number' ? a.version : undefined,
      })
    }
  }
  if (allow('finance')) {
    for (const f of digest.finance?.recent_items || []) {
      if (!f?.id) continue
      out.push({
        id: String(f.id),
        module: 'finance',
        title: String(f.title || ''),
        preview: `${String(f.kind || '')} ${String(f.amount ?? '')} ${String(f.category || '')}`.trim(),
        source_table: 'finance_transactions',
        version: typeof f.version === 'number' ? f.version : undefined,
      })
    }
    for (const pos of digest.finance?.positions || []) {
      if (!pos?.id) continue
      out.push({
        id: String(pos.id),
        module: 'finance',
        title: String(pos.title || ''),
        preview: `${String(pos.kind || '')} ${String(pos.instrument || '')} ${String(pos.quantity ?? '')}`.trim(),
        source_table: 'finance_positions',
        version: typeof pos.version === 'number' ? pos.version : undefined,
      })
    }
    for (const rec of digest.finance?.recurring || []) {
      if (!rec?.id) continue
      out.push({
        id: String(rec.id),
        module: 'finance',
        title: String(rec.title || ''),
        preview: `${String(rec.kind || '')} ${String(rec.cadence || '')} ${String(rec.amount ?? '')}`.trim(),
        source_table: 'finance_recurring',
        version: typeof rec.version === 'number' ? rec.version : undefined,
      })
    }
  }
  return out
}

function buildCodeSnippetForPrompt(prompt: string): {
  title: string
  language: string
  code: string
  description: string
} {
  const lower = prompt.toLowerCase()
  let language = 'typescript'
  if (/\bpython\b|\bpy\b|fastapi|django|pandas/iu.test(lower)) language = 'python'
  else if (/\bsql\b|postgres|postgresql|supabase\s+query|rls/iu.test(lower)) language = 'sql'
  else if (/\bvue\b|composable|pinia/iu.test(lower)) language = 'vue'
  else if (/\breact\b|\btsx\b|\bjsx\b/iu.test(lower)) language = 'tsx'
  else if (/\bjavascript\b|\bjs\b|\bnode\b/iu.test(lower)) language = 'javascript'
  else if (/\bcss\b|tailwind|grid|flexbox/iu.test(lower)) language = 'css'
  else if (/\bbash\b|\bshell\b|powershell|curl|cli/iu.test(lower)) language = 'bash'

  const fenced = prompt.match(/```(?:[a-z0-9_+-]+)?\n([\s\S]*?)```/i)
  const stripped = prompt
    .replace(/^(?:lütfen\s+|rica etsem\s+)?(?:kod\s+kütüphanesine|kod\s+parçacıklarına|kod\s+parçacığı|snippet(?:'lere|'e)?)\s*(?:yeni\s+)?(?:ekle|oluştur|yaz|kaydet)?[:\s-]*/iu, '')
    .replace(/\b(?:kod\s+parçacığı|kod\s+kütüphanesi|snippet)\b/giu, '')
    .trim()
  const title = cleanTurkishNoteTitle(stripped || prompt, 'AI Kod Parçacığı')

  if (fenced?.[1]?.trim()) {
    return { title, language, code: fenced[1].trim(), description: prompt }
  }

  let code = ''
  if (language === 'sql') {
    code = [
      `-- ${title}`,
      'SELECT id, title, created_at',
      'FROM public.items',
      'WHERE workspace_id = :workspace_id',
      'ORDER BY created_at DESC',
      'LIMIT 25;',
    ].join('\n')
  } else if (language === 'python') {
    if (/debounce|rate|retry/iu.test(lower)) {
      code = [
        'import asyncio',
        'from functools import wraps',
        '',
        'def debounce(wait_seconds: float):',
        '    def decorator(fn):',
        '        task = None',
        '        @wraps(fn)',
        '        async def wrapper(*args, **kwargs):',
        '            nonlocal task',
        '            if task and not task.done():',
        '                task.cancel()',
        '            async def _run():',
        '                await asyncio.sleep(wait_seconds)',
        '                return await fn(*args, **kwargs)',
        '            task = asyncio.create_task(_run())',
        '            return task',
        '        return wrapper',
        '    return decorator',
      ].join('\n')
    } else {
      code = [
        `# ${title}`,
        'from typing import Any',
        '',
        'def run_task(payload: dict[str, Any]) -> dict[str, Any]:',
        '    """Process incoming workspace payload cleanly."""',
        '    return {"ok": True, "received": payload}',
      ].join('\n')
    }
  } else if (language === 'vue') {
    code = [
      `<script setup lang="ts">`,
      `import { ref } from 'vue'`,
      ``,
      `// ${title}`,
      `const items = ref<string[]>([])`,
      `</script>`,
      ``,
      `<template>`,
      `  <section class="space-y-2">`,
      `    <h3>${title}</h3>`,
      `  </section>`,
      `</template>`,
    ].join('\n')
  } else if (/debounce/iu.test(lower)) {
    code = [
      `// ${title}`,
      'export function debounce<T extends (...args: unknown[]) => void>(fn: T, waitMs = 300) {',
      '  let timer: ReturnType<typeof setTimeout> | null = null',
      '  return (...args: Parameters<T>) => {',
      '    if (timer) clearTimeout(timer)',
      '    timer = setTimeout(() => fn(...args), waitMs)',
      '  }',
      '}',
    ].join('\n')
  } else if (/jwt|token|auth/iu.test(lower)) {
    code = [
      `// ${title}`,
      'export function parseBearerToken(header?: string | null): string | null {',
      '  if (!header) return null',
      '  const match = /^Bearer\\s+(.+)$/i.exec(header.trim())',
      '  return match?.[1]?.trim() || null',
      '}',
    ].join('\n')
  } else {
    code = [
      `// ${title}`,
      'export async function executeSnippet<T>(input: T): Promise<{ ok: boolean; data: T }> {',
      '  return { ok: true, data: input }',
      '}',
    ].join('\n')
  }

  return { title, language, code, description: prompt }
}

function buildLearningContentForPrompt(
  prompt: string,
  digest?: AiWorkspaceDigest | null,
): {
  kind: 'mistake' | 'subject'
  title: string
  color: string
  topics: string[]
  prompt: string
  solution: string
  subject_id: string | null
  topic_id: string | null
} {
  const isMistake = /(hata|yanlış|yanlis|çözemedi|cozemedi|hata\s+notu|mistake)/iu.test(prompt)
  const subjects = Array.isArray(digest?.learning?.subjects) ? digest!.learning!.subjects : []
  const matchedSubject = subjects.find((s) => {
    const t = String(s?.title || '').trim().toLowerCase()
    return t.length >= 3 && prompt.toLowerCase().includes(t)
  }) || subjects[0]
  const matchedTopics = Array.isArray(matchedSubject?.topics) ? (matchedSubject!.topics as Array<Record<string, unknown>>) : []

  if (isMistake) {
    const clean = cleanTurkishNoteTitle(
      prompt.replace(/^(?:öğrenme(?:\s+takipçisine|\s+takibine|ye)?|hata\s+notu)\s*(?:ekle|oluştur|kaydet)?[:\s-]*/iu, ''),
      'Yeni Öğrenme Hatası',
    )
    const parts = clean.split(/[-–:|]/).map((s) => s.trim()).filter(Boolean)
    const questionPrompt = parts[0] || clean
    const solution = parts.length > 1
      ? parts.slice(1).join(' — ')
      : 'Temel kavramı tekrar et, benzer örnek soruyu adım adım çöz.'
    return {
      kind: 'mistake',
      title: questionPrompt,
      color: '#f43f5e',
      topics: [],
      prompt: questionPrompt,
      solution,
      subject_id: matchedSubject?.id ? String(matchedSubject.id) : null,
      topic_id: matchedTopics[0]?.id ? String(matchedTopics[0].id) : null,
    }
  }

  const stripped = prompt
    .replace(/^(?:öğrenme\s+takipçisine|öğrenme\s+takibine|öğrenmeye|öğrenme\s+konularına|çalışma\s+alanına|çalışma\s+kısmına)\s*/iu, '')
    .replace(/\b(?:öğrenme\s+(?:adına|için)|seviyesinde|bir\s+müfredat|müfredat|çalışma\s+(?:kısmına|alanına|listesine)|konularıyla|konusu|konuları|planı)\b/giu, ' ')
    .replace(/\b(?:hazırla|ekle|oluştur|yaz|kaydet|ekleyebilir\s*misin)\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const rawParts = stripped
    .split(/\n|[,;•]+/g)
    .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 2)

  const lower = prompt.toLocaleLowerCase('tr')
  const levelMatch = prompt.match(/\b(A1|A2|B1|B2|C1|C2)\b/i)
  const level = levelMatch ? levelMatch[1].toUpperCase() : ''
  const isCurriculum = /(müfredat|seviye|konularıyla|roadmap|çalışma\s+planı|\b(?:A1|A2|B1|B2|C1|C2)\b)/iu.test(prompt)

  let title = cleanTurkishNoteTitle(
    rawParts[0]?.split(/\s+(?:ve|için)\s+/i)[0] || stripped || prompt,
    'Yeni Öğrenme Konusu',
  )
  if (/ispanyolca|spanish/iu.test(lower)) {
    title = level ? `İspanyolca ${level} Müfredatı` : 'İspanyolca Çalışma Planı'
  } else if (/ingilizce|english/iu.test(lower)) {
    title = level ? `İngilizce ${level} Müfredatı` : 'İngilizce Çalışma Planı'
  } else if (/almanca|german/iu.test(lower)) {
    title = level ? `Almanca ${level} Müfredatı` : 'Almanca Çalışma Planı'
  } else if (/fransızca|french/iu.test(lower)) {
    title = level ? `Fransızca ${level} Müfredatı` : 'Fransızca Çalışma Planı'
  } else if (level && !title.toUpperCase().includes(level)) {
    title = `${title} (${level})`
  }

  let topics: string[] = []
  if (rawParts.length > 1) {
    topics = rawParts.slice(0, 8)
  } else {
    const colonIdx = stripped.indexOf(':')
    if (colonIdx > 0) {
      topics = stripped
        .slice(colonIdx + 1)
        .split(/[,;]|\bve\b/iu)
        .map((t) => cleanTurkishNoteTitle(t, ''))
        .filter((t) => t.length >= 2)
        .slice(0, 8)
    } else if (/ispanyolca|spanish/iu.test(lower) && (isCurriculum || level === 'A1' || !level)) {
      topics = level && level !== 'A1'
        ? [
            `${level}: Geçmiş Zamanlar (Indefinido & Imperfecto)`,
            `${level}: Dönüşlü Fiiller ve Günlük İfadeler`,
            `${level}: Nesne Zamirleri ve Karşılaştırmalar`,
            `${level}: Gelecek Zaman ve Plan İfadeleri`,
            `${level}: Diyalog, Okuma ve Dinleme Pratiği`,
          ]
        : [
            'Alfabe, Telaffuz ve Temel Selamlaşmalar',
            'Kişi Zamirleri ve Ser / Estar Fiilleri',
            'Şimdiki Zaman (Presente) Düzenli Fiiller',
            'Sayılar, Saatler, Günler ve Alışveriş',
            'Aile, Sıfatlar ve Günlük Rutinler',
            'Yön Tarifi, Restoran ve Seyahat Kalıpları',
          ]
    } else if (/(ingilizce|almanca|fransızca|english|german|french)/iu.test(lower) && (isCurriculum || level)) {
      topics = [
        `${level || 'Temel'}: Alfabe, Telaffuz ve Tanışma Kalıpları`,
        `${level || 'Temel'}: Temel Fiil Çekimleri ve Zamirler`,
        `${level || 'Temel'}: Sayılar, Zaman İfadeleri ve Günlük Rutin`,
        `${level || 'Temel'}: Alışveriş, Yol Tarifi ve Restoran Diyalogları`,
        `${level || 'Temel'}: Kısa Okuma ve Dinleme Tekrarı`,
      ]
    } else if (isCurriculum || /çalışma|plan|konuları/iu.test(prompt)) {
      topics = [
        `${title}: Temel Kavramlar & Giriş`,
        `${title}: Çekirdek Yapılar ve Kurallar`,
        `${title}: Uygulamalı Alıştırmalar`,
        `${title}: Yaygın Hatalar & Tekrar`,
        `${title}: Mini Değerlendirme`,
      ]
    }
  }

  return {
    kind: 'subject',
    title,
    color: '#6366f1',
    topics,
    prompt,
    solution: '',
    subject_id: null,
    topic_id: null,
  }
}

function buildActivityItemForPrompt(prompt: string): {
  title: string
  type: 'book' | 'movie' | 'series' | 'place'
  status: 'want' | 'in_progress' | 'completed'
  notes: string
} {
  const lower = prompt.toLocaleLowerCase('tr')
  let type: 'book' | 'movie' | 'series' | 'place' = 'book'
  if (/(?:^|[^\p{L}])(film\p{L}*|sinema\p{L}*|movie\p{L}*|belgesel\p{L}*)/iu.test(lower)) type = 'movie'
  else if (/(?:^|[^\p{L}])(dizi\p{L}*|series|sezon\p{L}*)/iu.test(lower)) type = 'series'
  else if (/(?:^|[^\p{L}])(mekan\p{L}*|kafe\p{L}*|restoran\p{L}*|cafe|museum|müze\p{L}*)/iu.test(lower)) type = 'place'

  let status: 'want' | 'in_progress' | 'completed' = 'want'
  if (/(?:^|[^\p{L}])(okudum|izledim|bitirdim|tamamladım|gittim)/iu.test(lower)) status = 'completed'
  else if (/(?:^|[^\p{L}])(okuyorum|izliyorum|devam)/iu.test(lower)) status = 'in_progress'

  const stripped = prompt
    .replace(/^(?:aktivite\s+listelerine|aktivitelere|listelerime|izleme\s+listeme|okuma\s+listeme|aktivite)\s*/iu, '')
    .replace(/(?:^|[^\p{L}])(?:kitap\p{L}*|kitab\p{L}*|film\p{L}*|dizi\p{L}*|mekan\p{L}*|belgesel\p{L}*)\s*(?:olarak|listesine)?/giu, ' ')
    .replace(/(?:^|[^\p{L}])(?:olarak|ekle|oluştur|kaydet|izledim|okudum|gittim|izlenecek|okunacak)/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const title = cleanTurkishNoteTitle(stripped || prompt, 'Aktivite Kaydı')
  return {
    title,
    type,
    status,
    notes: prompt,
  }
}

function extractChecklistFromPrompt(prompt: string): string[] {
  const lines = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const bulletLines = lines
    .filter((line) => /^(?:[-*+•]\s+|\d+[.)]\s+|\[[ xX]\]\s+)/.test(line))
    .map((line) => line.replace(/^(?:[-*+•]\s+|\d+[.)]\s+|\[[ xX]\]\s+)/, '').trim())
    .filter((line) => line.length >= 2)
  if (bulletLines.length >= 2) return bulletLines.slice(0, 12)

  const colonIdx = prompt.indexOf(':')
  if (colonIdx > 0 && /(alt\s+madde|alt\s+görev|kontrol\s+listesi|checklist|adım|adımlar|şunları)/iu.test(prompt)) {
    const tail = prompt.slice(colonIdx + 1).trim()
    const splitItems = tail
      .split(/\n|[,;]+/g)
      .map((s) => s.replace(/^[-*+\d.)\s]+/, '').trim())
      .filter((s) => s.length >= 2)
    if (splitItems.length >= 2) return splitItems.slice(0, 12)
  }
  return []
}

function resolveExistingRecordMutation(
  prompt: string,
  digest?: AiWorkspaceDigest | null,
): { handled: boolean; actions: ProposedAiAction[]; reply: string } {
  const text = String(prompt || '').trim()
  if (/(bütçe\s+limit\p{L}*|aylık\s+limit\p{L}*|kategori\s+limit\p{L}*)/iu.test(text)) {
    return { handled: false, actions: [], reply: '' }
  }
  const intent = classifyPromptIntent(text)
  if (intent !== 'update' && intent !== 'delete' && intent !== 'complete') {
    return { handled: false, actions: [], reply: '' }
  }

  const targetModule = detectExplicitTargetModule(text)
  const moduleDisplay = targetModule ? MODULE_DISPLAY_TR[targetModule] || targetModule : 'Çalışma Alanı'
  const quoted = extractQuotedSegments(text)

  let searchTarget = ''
  let newValue = ''
  let writeMode: AiNoteWriteMode = 'replace'

  if (intent === 'update') {
    const appendMatch = text.match(/(?:sonuna|altına|başına|içine|üzerine)\s+(.+?)\s+(?:ekle|yaz)[.!?]*$/iu)
    if (appendMatch?.[1] && quoted.length >= 1) {
      writeMode = /başına/iu.test(text) ? 'prepend' : 'append'
      searchTarget = quoted[0]
      newValue = (quoted.length >= 2 ? quoted[1] : appendMatch[1]).replace(/["'“”‘’]/g, '').trim()
    } else if (quoted.length >= 2) {
      searchTarget = quoted[0]
      newValue = quoted[1]
    } else {
      const replaceMatch = text.match(
        /(?:^|.*?\b(?:yazan|olan|başlıklı|isimli|adlı)\s+|(?:hızlı|detaylı)\s+not\p{L}*\s+|plan\p{L}*\s+|görev\p{L}*\s+)(.+?)\s+(?:ifadesini|metnini|notunu|başlığını|kaydını|planını|görevini|içeriğini|adını)\s+(?:sadece\s+|yalnızca\s+)?(.+?)\s+(?:olarak\s+)?(?:güncelle\p{L}*|değiştir\p{L}*|yap\p{L}*|ayarla\p{L}*|düzenle\p{L}*|düzelt\p{L}*)[.!?]*$/iu,
      )
      if (replaceMatch) {
        searchTarget = replaceMatch[1]
          .replace(/^(?:hızlı\s+not\p{L}*|detaylı\s+not\p{L}*|plan\p{L}*|görev\p{L}*)\s+(?:yazan|olan|ki)?\s*/iu, '')
          .replace(/["'“”‘’]/g, '')
          .trim()
        newValue = replaceMatch[2]
          .replace(/^(?:sadece|yalnızca)\s+/iu, '')
          .replace(/["'“”‘’]/g, '')
          .trim()
      } else if (quoted.length === 1) {
        searchTarget = quoted[0]
      }
    }
  } else {
    if (quoted.length >= 1) {
      searchTarget = quoted[0]
    } else {
      searchTarget = text
        .replace(
          /^(?:lütfen\s+)?(?:hızlı\s+not\p{L}*|detaylı\s+not\p{L}*|plan\p{L}*|görev\p{L}*|takvim\p{L}*|periyodik\s+\p{L}*|listeler\p{L}*)\s*(?:üzerindeki|içindeki|yazan|olan)?\s*/iu,
          '',
        )
        .replace(
          /\s*(?:ifadesini|metnini|notunu|başlığını|kaydını|planını|görevini|etkinliğini)?\s*(?:sil\p{L}*|kaldır\p{L}*|çöp\s+kutusuna\s+(?:taşı\p{L}*|at\p{L}*)|tamamla\p{L}*|tamamlandı\s+olarak\s+işaretle|bitir\p{L}*|yapıldı\s+olarak\s+işaretle)[.!?]*$/iu,
          '',
        )
        .trim()
    }
  }

  const candidates = collectSearchableRecords(digest, targetModule)
  const normSearch = normalizeTrSearch(searchTarget)

  if (!normSearch || (intent === 'update' && !newValue.trim())) {
    const sampleList = candidates
      .slice(0, 5)
      .map(c => `\`${c.title}\``)
      .join(', ')
    return {
      handled: true,
      actions: [],
      reply: [
        `### Düzenleme Hedefi Netleştirilemedi`,
        `Bu komut mevcut bir kaydı düzenleme/güncelleme niyeti taşıyor; yeni not olarak eklenmedi.`,
        `Lütfen tırnak içinde hedef kayıt başlığını ve yeni değerini açıkça yazın (ör. \`hızlı notlarda yazan "test notu" ifadesini sadece "test" olarak güncelle\`).`,
        sampleList ? `**${moduleDisplay} içindeki son kayıtlar:** ${sampleList}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    }
  }

  let best: { rec: SearchableDigestRecord; score: number; matchedField: 'title' | 'notes' } | null = null
  for (const rec of candidates) {
    const normTitle = normalizeTrSearch(rec.title)
    const normPreview = normalizeTrSearch(rec.preview)
    let score = 0
    let matchedField: 'title' | 'notes' = 'title'
    if (normTitle === normSearch) {
      score = 3
    } else if (normSearch.length >= 2 && normTitle.includes(normSearch)) {
      score = 2
    } else if (normSearch.length >= 2 && normPreview.includes(normSearch)) {
      score = 1
      matchedField = 'notes'
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { rec, score, matchedField }
    }
  }

  if (!best) {
    const sampleList = candidates
      .slice(0, 5)
      .map(c => `\`${c.title}\``)
      .join(', ')
    return {
      handled: true,
      actions: [],
      reply: [
        `### Eşleşen Kayıt Bulunamadı`,
        `**${moduleDisplay}** alanında \`"${searchTarget}"\` ifadesiyle eşleşen mevcut bir kayıt bulunamadı. Yanlışlıkla yeni bir kayıt oluşturulmaması için işlem durduruldu.`,
        sampleList ? `**${moduleDisplay} içindeki son kayıtlar:** ${sampleList}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    }
  }

  const matched = best.rec
  const modDisplay = MODULE_DISPLAY_TR[matched.module] || matched.module

  if (intent === 'delete') {
    return {
      handled: true,
      actions: [
        {
          module: matched.module,
          operation: 'delete',
          target_id: matched.id,
          write_mode: 'replace',
          title: matched.title,
          summary: `${modDisplay} kaydını sil: "${matched.title}"`,
          payload: {
            id: matched.id,
            title: matched.title,
            ...(matched.source_table ? { source_table: matched.source_table } : {}),
            ...(matched.version !== undefined ? { expected_version: matched.version } : {}),
          },
        },
      ],
      reply: [
        `### Kayıt Silme Önizlemesi Hazır`,
        `- **Hedef Modül:** ${modDisplay}`,
        `- **Silinecek Kayıt:** "${matched.title}"`,
        `Onayladığınızda kayıt kaldırılacak; **Geçmiş & Geri Al** sekmesinden tek tıkla geri getirilebilir.`,
      ].join('\n'),
    }
  }

  if (intent === 'complete') {
    const learningSubject =
      matched.source_table === 'learning_subjects_items'
        ? (digest?.learning?.subjects || []).find(
            s => Array.isArray(s.topics) && s.topics.some((tp: any) => String(tp?.id || '') === matched.id),
          )
        : undefined
    return {
      handled: true,
      actions: [
        {
          module: matched.module,
          operation: 'complete',
          target_id: matched.id,
          write_mode: 'replace',
          title: matched.title,
          summary: `${modDisplay} kaydını tamamlandı işaretle: "${matched.title}"`,
          payload: {
            id: matched.id,
            title: matched.title,
            completed: true,
            status: 'done',
            ...(learningSubject?.id ? { subject_id: String(learningSubject.id) } : {}),
            ...(matched.source_table ? { source_table: matched.source_table } : {}),
            ...(matched.version !== undefined ? { expected_version: matched.version } : {}),
          },
        },
      ],
      reply: [
        `### Kayıt Tamamlama Hazırlandı`,
        `- **Hedef Modül:** ${modDisplay}`,
        `- **Kayıt:** "${matched.title}" → Tamamlandı`,
      ].join('\n'),
    }
  }

  // intent === 'update'
  const learningSubject =
    matched.source_table === 'learning_subjects_items'
      ? (digest?.learning?.subjects || []).find(
          s => Array.isArray(s.topics) && s.topics.some((tp: any) => String(tp?.id || '') === matched.id),
        )
      : undefined
  const updatePayload: Record<string, unknown> = {
    ...(learningSubject?.id ? { subject_id: String(learningSubject.id) } : {}),
    ...(matched.source_table ? { source_table: matched.source_table } : {}),
    ...(matched.version !== undefined ? { expected_version: matched.version } : {}),
  }

  if (matched.module === 'tasks' && /(alt\s*madde|alt\s*görev|checklist|altına\s+.+?\s+ekle)/iu.test(text) && writeMode !== 'replace') {
    updatePayload.checklist_append = newValue
  } else if (matched.module === 'flashcards' && (writeMode !== 'replace' || /(kart|front|back|->|:)/iu.test(text))) {
    updatePayload.card_patch = newValue
    updatePayload.card_mode = writeMode
  } else if (matched.module === 'workout' && (writeMode !== 'replace' || /(egzersiz|set|tekrar|\d+\s*[x×]\s*\d+)/iu.test(text))) {
    updatePayload.exercise_patch = newValue
    updatePayload.exercise_mode = writeMode
  } else if (writeMode !== 'replace' || best.matchedField === 'notes') {
    updatePayload.title = matched.title
    updatePayload.notes =
      matched.module === 'todos' ? structuredMarkdownToSafeHtml(newValue) : newValue
    updatePayload.description = updatePayload.notes
    updatePayload.write_mode = writeMode
  } else {
    updatePayload.title = newValue
    if (matched.module === 'quick_notes') {
      updatePayload.text = newValue
    }
  }

  return {
    handled: true,
    actions: [
      {
        module: matched.module,
        operation: 'update',
        target_id: matched.id,
        write_mode: writeMode,
        title: writeMode === 'replace' && best.matchedField === 'title' ? newValue : matched.title,
        summary:
          writeMode === 'replace' && best.matchedField === 'title'
            ? `${modDisplay} kaydını güncelle: "${matched.title}" → "${newValue}"`
            : `${modDisplay} notunu güncelle: "${matched.title}"`,
        payload: updatePayload,
      },
    ],
    reply: [
      `### Kayıt Güncelleme Hazırlandı`,
      `- **Hedef Modül:** ${modDisplay}`,
      `- **Mevcut Kayıt:** "${matched.title}"`,
      `- **Yeni Değer (${writeMode}):** "${newValue}"`,
      `Onayladığınızda mevcut kayıt doğrudan güncellenecek; dilerseniz tek tıkla geri alınabilir.`,
    ].join('\n'),
  }
}

function detectUnsupportedCapabilityReply(prompt: string): string | null {
  const text = String(prompt || '').trim()
  if (!text) return null
  if (/(çöp\s+kutusu|\btrash\b|paylaşım\s*(?:ayar|yetki)|üye\s+ekle|yetki\s+ver)/iu.test(text)) {
    return 'Çöp Kutusu yönetimi veya çalışma alanı paylaşım / üye yetkileri üzerinde AI ile doğrudan işlem yapılamıyor.'
  }
  if (/(outlook|harici\s+takvim|google\s+calendar)/iu.test(text)) {
    return 'Harici takvim (Outlook) etkinlikleri salt okunurdur; AI yalnızca çalışma alanınızdaki yerel görevleri ve takvim bloklarını yönetebilir.'
  }
  return null
}

function splitCompoundPromptClauses(prompt: string): string[] {
  const text = String(prompt || '').trim()
  if (!text) return []
  const hemMatch = text.match(/^(?:hem\s+)?(.+?)\s+hem(?:\s+de)?\s+(.+)$/iu)
  if (hemMatch?.[1] && hemMatch?.[2]) {
    return [hemMatch[1].trim(), hemMatch[2].trim()].filter(c => c.length >= 6)
  }
  const semi = text.split(/\s*;\s*/).map(s => s.trim()).filter(s => s.length >= 6)
  if (semi.length > 1) return semi
  return [text]
}

function buildFinancePositionPayload(text: string): {
  title: string
  kind: 'forex' | 'crypto' | 'metal' | 'stock' | 'other'
  instrument: string
  price_source: 'manual' | 'frankfurter' | 'coingecko' | 'market'
  quantity: number
  buy_price: number
  purchased_on: string
} {
  const lower = text.toLocaleLowerCase('tr')
  const today = new Date().toISOString().slice(0, 10)
  const nums = Array.from(text.matchAll(/(\d+(?:[.,]\d+)?)/g)).map(m => Number(m[1].replace(',', '.')))
  const quantity = nums.length >= 1 && Number.isFinite(nums[0]) && nums[0] > 0 ? nums[0] : 1
  const buyPrice = nums.length >= 2 && Number.isFinite(nums[1]) && nums[1] >= 0 ? nums[1] : 1

  let kind: 'forex' | 'crypto' | 'metal' | 'stock' | 'other' = 'other'
  let instrument = ''
  let priceSource: 'manual' | 'frankfurter' | 'coingecko' | 'market' = 'manual'

  if (/\b(usd|dolar)\b/iu.test(lower)) {
    kind = 'forex'
    instrument = 'USD'
    priceSource = 'frankfurter'
  } else if (/\b(eur|euro)\b/iu.test(lower)) {
    kind = 'forex'
    instrument = 'EUR'
    priceSource = 'frankfurter'
  } else if (/\b(gbp|sterlin)\b/iu.test(lower)) {
    kind = 'forex'
    instrument = 'GBP'
    priceSource = 'frankfurter'
  } else if (/\b(btc|bitcoin)\b/iu.test(lower)) {
    kind = 'crypto'
    instrument = 'bitcoin'
    priceSource = 'coingecko'
  } else if (/\b(eth|ethereum)\b/iu.test(lower)) {
    kind = 'crypto'
    instrument = 'ethereum'
    priceSource = 'coingecko'
  } else if (/\b(sol|solana)\b/iu.test(lower)) {
    kind = 'crypto'
    instrument = 'solana'
    priceSource = 'coingecko'
  } else if (/(altın|gram\s+altın|\bxau\b)/iu.test(lower)) {
    kind = 'metal'
    instrument = 'XAU'
    priceSource = 'market'
  } else if (/(hisse|bist|nasdaq)/iu.test(lower)) {
    kind = 'stock'
    priceSource = 'manual'
  }

  const title = cleanTurkishNoteTitle(
    text.replace(/^(?:finans(?:a|lara)?|portföy(?:e|üme)?|pozisyon(?:a|lara)?)\s*/iu, ''),
    instrument ? `${instrument} Pozisyonu` : 'AI Pozisyon Kaydı',
  )

  return {
    title,
    kind,
    instrument,
    price_source: priceSource,
    quantity,
    buy_price: buyPrice,
    purchased_on: today,
  }
}

export function buildActionFromPrompt(prompt: string, digest?: AiWorkspaceDigest | null, allowSplit = true): ProposedAiAction[] {
  const text = String(prompt || '').trim()
  if (!text) return []

  const lower = text.toLocaleLowerCase('tr')
  if (isSecureVaultPrompt(text) || lower.includes('secure')) {
    return []
  }
  if (detectUnsupportedCapabilityReply(text)) {
    return []
  }

  if (allowSplit) {
    const clauses = splitCompoundPromptClauses(text)
    if (clauses.length > 1) {
      const combined = clauses.flatMap(clause => buildActionFromPrompt(clause, digest, false))
      const distinctModules = new Set(combined.map(a => a.module))
      if (distinctModules.size >= 2) {
        return combined
      }
    }
  }

  // Handle update/delete/complete intents on existing records BEFORE any creation heuristic
  const existingResolution = resolveExistingRecordMutation(text, digest)
  if (existingResolution.handled) {
    return existingResolution.actions
  }

  const actions: ProposedAiAction[] = []
  const hasWriteVerb = CREATE_VERB_RE.test(text)
  const explicitTargetNote =
    /(detaylı\s+not\p{L}*|detaylılar\p{L}*|hızlı\s+not\p{L}*|günlük\s+plan\p{L}*|haftalık\s+plan\p{L}*|aylık\s+plan\p{L}*|yıllık\s+plan\p{L}*|bugünkü\s+plan\p{L}*)/iu.test(
      text,
    )

  // 0. Pomodoro Focus Timer control
  if (/(pomodoro|odak\s+sayac\p{L}*|zamanlayıcı\p{L}*|\btimer\b)/iu.test(text)) {
    let command: 'start' | 'pause' | 'reset' | 'mode' = 'start'
    let mode: 'focus' | 'shortBreak' | 'longBreak' | undefined
    if (/(durdur|duraklat|beklet|pause)/iu.test(lower)) command = 'pause'
    else if (/(sıfırla|iptal|bitir|reset)/iu.test(lower)) command = 'reset'
    else if (/(kısa\s+mola|short\s*break)/iu.test(lower)) {
      command = 'mode'
      mode = 'shortBreak'
    } else if (/(uzun\s+mola|long\s*break)/iu.test(lower)) {
      command = 'mode'
      mode = 'longBreak'
    } else if (/(odak\s+mod|focus\s+mode)/iu.test(lower)) {
      command = 'mode'
      mode = 'focus'
    }
    const minMatch = text.match(/(\d{1,2})\s*(?:dk|dakika)/iu)
    const minutes = minMatch ? Math.min(90, Math.max(10, Number(minMatch[1]))) : undefined
    const labelMap = {
      start: 'Pomodoro zamanlayıcısını başlat',
      pause: 'Pomodoro zamanlayıcısını duraklat',
      reset: 'Pomodoro zamanlayıcısını sıfırla',
      mode: mode === 'shortBreak' ? 'Kısa Mola moduna geç' : mode === 'longBreak' ? 'Uzun Mola moduna geç' : 'Odak moduna geç',
    }
    actions.push({
      module: 'pomodoro',
      operation: 'control',
      write_mode: 'replace',
      title: labelMap[command],
      summary: minutes ? `${labelMap[command]} (${minutes} dk)` : labelMap[command],
      payload: {
        command,
        ...(mode ? { mode } : {}),
        ...(minutes ? { minutes } : {}),
      },
    })
    return actions
  }

  // 1. Workout Tracker ("antrenman takipçisi", "sırt antrenmanı", "spor programı", ...)
  if (
    /(antrenman|egzersiz|spor\s+programı|fitness|sırt\s+antrenmanı|göğüs\s+antrenmanı|bacak\s+antrenmanı|omuz\s+antrenmanı|kol\s+antrenmanı|workout)/iu.test(
      text,
    ) &&
    hasWriteVerb
  ) {
    const program = buildWorkoutProgramForPrompt(text)
    actions.push({
      module: 'workout',
      operation: 'save_routine',
      write_mode: 'append',
      title: program.title,
      summary: `Antrenman Takipçisine program ekle: "${program.title}" (${program.exercises.length} egzersiz)`,
      payload: {
        title: program.title,
        day_of_week: program.dayOfWeek,
        exercises: program.exercises,
      },
    })
  } else if (
    // 2. Calendar / Time Block ("takvime ...", explicit date + saat, or randevu/etkinlik when not targeting another note module)
    (/(takvim|takvime|takvimde)/iu.test(text) ||
      (!explicitTargetNote &&
        (/(randevu|etkinlik)/iu.test(text) ||
          (/toplantı/iu.test(text) && !/toplantı\s+(özeti|notu|notları)/iu.test(text)) ||
          /(\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2}|\bbugün\b|\byarın\b).*?\bsaat\s*\d{1,2}/iu.test(text)))) &&
    hasWriteVerb
  ) {
    const cal = parseCalendarEventFromPrompt(text)
    actions.push({
      module: 'calendar',
      operation: 'save_event',
      write_mode: 'append',
      title: cal.title,
      summary: `Takvime etkinlik ve not ekle: "${cal.title}" (${cal.dateDisplay} · ${cal.startTimeStr}–${cal.endTimeStr})`,
      payload: {
        title: cal.title,
        description: cal.description,
        due_on: cal.dueOn,
        starts_at: cal.startsAt,
        ends_at: cal.endsAt,
        timezone: cal.timezone,
        estimate_minutes: cal.estimateMinutes,
        status: 'todo',
        priority: 'medium',
      },
    })
  } else if (
    /(bilgi\s+kart\p{L}*|çalışma\s+kart\p{L}*|kelime\s+kart\p{L}*|flashcard\p{L}*|kart\s+(?:destes\p{L}*|koleksiyon\p{L}*))/iu.test(
      text,
    ) &&
    hasWriteVerb
  ) {
    const deck = buildFlashcardDeckForPrompt(text)
    actions.push({
      module: 'flashcards',
      operation: 'save_deck',
      write_mode: 'append',
      title: deck.title,
      summary: `Bilgi Kartlarına yeni koleksiyon ekle: "${deck.title}" (${deck.cards.length} kart)`,
      payload: {
        title: deck.title,
        color: '#6366f1',
        cards: deck.cards,
      },
    })
  } else if (/(öğrenme\s+takip|öğrenme\s+konu|öğrenmeye|öğrenme\s+(?:adına|için|planı|müfredat)|müfredat|çalışma\s+(?:kısmına|alanına|listesine|konu|planı)|hata\s+notu|mistake)/iu.test(text) && hasWriteVerb) {
    const built = buildLearningContentForPrompt(text, digest)
    if (built.kind === 'mistake') {
      actions.push({
        module: 'learning',
        operation: 'mistake.create',
        write_mode: 'append',
        title: built.title,
        summary: `Öğrenme Takipçisine hata notu ekle: "${built.title}"`,
        payload: {
          entity: 'mistake',
          title: built.title,
          prompt: built.prompt,
          solution: built.solution,
          ...(built.subject_id ? { subject_id: built.subject_id } : {}),
          ...(built.topic_id ? { topic_id: built.topic_id } : {}),
        },
      })
    } else {
      actions.push({
        module: 'learning',
        operation: 'save_topic',
        write_mode: 'append',
        title: built.title,
        summary: built.topics.length
          ? `Öğrenme Takipçisine "${built.title}" konusu ve ${built.topics.length} alt başlık ekle`
          : `Öğrenme Takipçisine yeni konu ekle: "${built.title}"`,
        payload: {
          title: built.title,
          color: built.color,
          ...(built.topics.length ? { topics: built.topics } : {}),
          notes: text,
        },
      })
    }
  } else if (/(kod\s+parçacığı|kod\s+kütüphanesi|snippet|fonksiyon\s+yaz|script\s+yaz)/iu.test(text) && hasWriteVerb) {
    const snippet = buildCodeSnippetForPrompt(text)
    actions.push({
      module: 'code',
      operation: 'save_snippet',
      write_mode: 'append',
      title: snippet.title,
      summary: `Kod Parçacıklarına (${snippet.language}) kayıt ekle: "${snippet.title}"`,
      payload: {
        title: snippet.title,
        language: snippet.language,
        code: snippet.code,
        description: snippet.description,
      },
    })
  } else if (/(?:hızlı\s+not(?:a|lara|uma|u)?|quick\s*notes?)/iu.test(text) && hasWriteVerb) {
    const stripped = text.replace(/^(?:yeni\s+)?(?:bir\s+)?(?:hızlı\s+not(?:a|lara|uma|u)?|quick\s*notes?)[:\s-]*/iu, '')
    const cleanTitle = cleanTurkishNoteTitle(stripped, 'Hızlı Not')
    actions.push({
      module: 'quick_notes',
      operation: 'save_note',
      write_mode: 'append',
      title: cleanTitle,
      summary: `Hızlı Notlar alanına yeni kayıt: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        text: cleanTitle,
        period: 'timeless',
        notes: cleanTitle,
      },
    })
  } else if (/(detaylı\s+not|zengin\s+not|doküman|todo)/iu.test(text) && hasWriteVerb) {
    const stripped = text.replace(/^(?:yeni\s+)?(?:detaylı\s+not(?:a|lara)?|zengin\s+not(?:a|lara)?|doküman(?:a|lara)?|todo(?:ya|lara)?)[:\s-]*/iu, '')
    const cleanTitle = cleanTurkishNoteTitle(stripped, text.slice(0, 90))
    actions.push({
      module: 'todos',
      operation: 'save_todo',
      write_mode: 'append',
      title: cleanTitle,
      summary: `Detaylı Notlar modülüne zengin metinli kayıt: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        priority: 'medium',
        description: structuredMarkdownToSafeHtml(`## ${cleanTitle}\n\n- ${text}\n- [ ] İlk kontrol adımını tamamla`),
        notes: structuredMarkdownToSafeHtml(`## ${cleanTitle}\n\n- ${text}\n- [ ] İlk kontrol adımını tamamla`),
      },
    })
  } else if (
    /(^|\s)(plan\p{L}*|(?:günlük|haftalık|aylık|yıllık)\s+(?:plan\p{L}*|kısm\p{L}*|kısım|sekme\p{L}*|alan\p{L}*|bölüm\p{L}*))(\s|$|[.,!?:;])/iu.test(
      text,
    ) &&
    /(ekle|oluştur|yaz|kaydet|gir|not|hazırla)/iu.test(text)
  ) {
    const quotedText = extractQuotedSegments(text)[0]
    const stripped = text
      .replace(
        /^(?:yeni\s+)?(?:plan\p{L}*\s+(?:alanındaki|içindeki|üzerindeki|sekmesindeki)?\s*)?(?:(?:hızlı\s+not|günlük|haftalık|aylık|yıllık)\s+(?:plan\p{L}*|kısm\p{L}*|kısım|sekme\p{L}*|alan\p{L}*|bölüm\p{L}*)?\s*)?/iu,
        '',
      )
      .replace(/^(?:yeni\s+)?(?:günlük\s+|haftalık\s+|aylık\s+|yıllık\s+)?plan\p{L}*[:\s-]*/iu, '')
    const cleanTitle = quotedText ? quotedText.trim() : cleanTurkishNoteTitle(stripped, 'AI Plan Önerisi')
    const period: PlanPeriod = /(hızlı\s+not|timeless)/iu.test(lower)
      ? 'timeless'
      : lower.includes('haftalık')
        ? 'weekly'
        : lower.includes('aylık')
          ? 'monthly'
          : lower.includes('yıllık')
            ? 'yearly'
            : 'daily'
    actions.push({
      module: 'plans',
      operation: 'save_plan',
      write_mode: 'append',
      title: cleanTitle,
      summary: `Planlar (${period}) modülüne yeni plan kaydı: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        period,
        period_date: periodStart(period, new Date()),
        scope: period === 'weekly' ? 'weekly' : 'daily',
        priority: lower.includes('acil') || lower.includes('yüksek') ? 'high' : 'medium',
        notes: cleanTitle,
      },
    })
  } else if (/(periyodik|rutin|hatırlatma|alışkanlık)/iu.test(text) && hasWriteVerb) {
    const stripped = text.replace(/^(?:yeni\s+)?(?:periyodik\s+|rutin(?:e|lere)?\s+|hatırlatma(?:ya)?\s+)*/iu, '')
    const cleanTitle = cleanTurkishNoteTitle(stripped, 'AI Rutin Önerisi')
    actions.push({
      module: 'periodic',
      operation: 'save_task',
      write_mode: 'append',
      title: cleanTitle,
      summary: `Periyodik görevlere yeni rutin kaydı: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        category: 'habit',
        frequency: 'daily',
        notes: `AI Rutin Notu: ${text}`,
      },
    })
  } else if (/(görev|göreve|görevlere|task|yapılacak)/iu.test(text) && hasWriteVerb) {
    const checklist = extractChecklistFromPrompt(text)
    const stripped = text.replace(/^(?:yeni\s+)?(?:görev(?:e|lere)?|task|yapılacak)(?:l?a?r?a?)?\s*(?:şu\s+nottan\s+)?(?:alt\s+maddeli\s+)?(?:yeni\s+bir\s+görev\s+)?(?:ekle|oluştur|yaz|gir)?[:\s-]*/iu, '')
    const firstLine = (stripped.split(/\r?\n/)[0] || stripped).trim()
    const cleanTitle = cleanTurkishNoteTitle(
      checklist.length ? firstLine.split(':')[0] || firstLine : firstLine,
      'AI Görev Kaydı',
    )
    const descLines = [`### Görev Detayı`, `- ${firstLine || text}`]
    if (checklist.length) {
      descLines.push('', '### Alt Maddeler', ...checklist.map((item) => `- [ ] ${item}`))
    }
    actions.push({
      module: 'tasks',
      operation: 'upsert_task',
      write_mode: 'append',
      title: cleanTitle,
      summary: checklist.length
        ? `Görevler modülüne ${checklist.length} alt maddeli görev ekle: "${cleanTitle}"`
        : `Görevler modülüne açıklamalı görev kaydı: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        status: 'todo',
        priority: lower.includes('acil') || lower.includes('yüksek') ? 'high' : 'medium',
        description: descLines.join('\n'),
        ...(checklist.length ? { checklist } : {}),
      },
    })
  } else if (/(pozisyon\p{L}*|portföy\p{L}*|hisse\p{L}*|kripto\p{L}*|altın|döviz|\b(?:usd|eur|btc|eth|xau)\b)/iu.test(text) && hasWriteVerb) {
    const pos = buildFinancePositionPayload(text)
    actions.push({
      module: 'finance',
      operation: 'save_position',
      write_mode: 'append',
      title: pos.title,
      summary: `Finans Pozisyonlarına ekle: "${pos.title}" (${pos.quantity} adet @ ${pos.buy_price})`,
      payload: {
        entity: 'position',
        ...pos,
      },
    })
  } else if (/(bütçe\s+limit\p{L}*|aylık\s+limit\p{L}*|kategori\s+limit\p{L}*)/iu.test(text) && (hasWriteVerb || /ayarla|belirle|koy/iu.test(text))) {
    const amountMatch = text.match(/(\d+(?:[.,]\d+)?)/)
    const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : 1000
    const catMatch = text.match(/(?:için|kategoris\p{L}*|bütçe\s+limit\p{L}*)\s+([a-zçğıöşü0-9\s-]{2,30})/iu)
    const categoryName = cleanTurkishNoteTitle(catMatch?.[1] || text, 'Genel')
    const monthStart = `${new Date().toISOString().slice(0, 7)}-01`
    actions.push({
      module: 'finance',
      operation: 'set_budget',
      write_mode: 'replace',
      title: `${categoryName} Bütçe Limiti`,
      summary: `Finans Bütçe Limitini ayarla: ${categoryName} (${amount} TL)`,
      payload: {
        entity: 'budget',
        category: categoryName,
        amount,
        scope: /ileri|her\s+ay|sürekli/iu.test(lower) ? 'forward' : 'month',
        month: monthStart,
      },
    })
  } else if (/(tekrarlayan\s+işlem\p{L}*|otomatik\s+ödeme\p{L}*|abonelik\p{L}*|her\s+(?:ay|hafta|yıl)\s+)/iu.test(text) && hasWriteVerb) {
    const amountMatch = text.match(/(\d+(?:[.,]\d+)?)/)
    const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : 100
    const isIncome = /(gelir|maaş|tahsilat|kira\s+gelir)/iu.test(text)
    const cadence = /hafta/iu.test(lower) ? 'weekly' : /yıl/iu.test(lower) ? 'yearly' : 'monthly'
    const recTitle = cleanTurkishNoteTitle(
      text.replace(/^(?:tekrarlayan\s+işlem\p{L}*|finans(?:a|lara)?)\s*/iu, ''),
      isIncome ? 'Tekrarlayan Gelir' : 'Tekrarlayan Gider',
    )
    actions.push({
      module: 'finance',
      operation: 'save_recurring',
      write_mode: 'append',
      title: recTitle,
      summary: `Tekrarlayan Finans İşlemi ekle: "${recTitle}" (${amount} TL / ${cadence})`,
      payload: {
        entity: 'recurring',
        title: recTitle,
        kind: isIncome ? 'income' : 'expense',
        amount,
        cadence,
        starts_on: new Date().toISOString().slice(0, 10),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
      },
    })
  } else if (/(harcama|gelir|gider|finans|bütçe|fatura|işlem)/iu.test(text) && hasWriteVerb) {
    const amountMatch = text.match(/(\d+(?:[.,]\d+)?)/)
    const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : 100
    const isIncome = /(gelir|maaş|tahsilat)/iu.test(text)
    const finTitle = cleanTurkishNoteTitle(
      text
        .replace(/^(?:finans(?:a|lara)?|harcama|gelir|gider|işlem)\s*(?:olarak)?\s*/iu, '')
        .replace(/\b(?:ekle|oluştur|kaydet|gir|yaz)\b/giu, ''),
      isIncome ? 'AI Gelir Kaydı' : 'AI Gider Kaydı',
    )
    actions.push({
      module: 'finance',
      operation: 'save_transaction',
      write_mode: 'append',
      title: finTitle,
      summary: `Finans modülüne "${finTitle}" (${amount} TL, ${isIncome ? 'Gelir' : 'Gider'})`,
      payload: {
        title: finTitle,
        kind: isIncome ? 'income' : 'expense',
        amount,
        category: isIncome ? 'other_income' : 'general',
        note: text,
      },
    })
  } else if (/(film|dizi|kitap|mekan|aktivite|listelerim)/iu.test(text) && hasWriteVerb) {
    const act = buildActivityItemForPrompt(text)
    actions.push({
      module: 'activities',
      operation: 'save_item',
      write_mode: 'append',
      title: act.title,
      summary: `Listelerim modülüne (${act.type}) kayıt: "${act.title}"`,
      payload: {
        title: act.title,
        type: act.type,
        status: act.status,
        notes: act.notes,
      },
    })
  } else if (hasWriteVerb && /\bnot(?:a|lara|u|unu)?\b/iu.test(text)) {
    const cleanTitle = cleanTurkishNoteTitle(text, 'Hızlı Not')
    actions.push({
      module: 'quick_notes',
      operation: 'save_note',
      write_mode: 'append',
      title: cleanTitle,
      summary: `Hızlı Notlar alanına yeni kayıt: "${cleanTitle}"`,
      payload: {
        title: cleanTitle,
        text: cleanTitle,
        period: 'timeless',
        notes: text,
      },
    })
  }

  return actions
}

const CONVERSATIONAL_GREETING_RE =
  /(?:^|[^\p{L}\p{N}_])(merhaba|selam|slm|hey|günaydın|iyi\s+akşamlar|iyi\s+geceler|nasılsın\p{L}*|naber|ne\s+haber|iyi\s+misin|teşekkür\p{L}*|sağ\s+ol|eyvallah|kimsin|kendini\s+tanıt)(?=$|[^\p{L}\p{N}_])/iu

const CONVERSATIONAL_NEGATION_RE =
  /(?:^|[^\p{L}\p{N}_])(hiçbirine|ekleme|yazma|kaydetme|vazgeç\p{L}*|iptal\s+et|olmasın|boşver|gerek\s+yok)(?=$|[^\p{L}\p{N}_])/iu

const CONVERSATIONAL_QUESTION_RE =
  /\?|(?:^|[^\p{L}\p{N}_])(saat\s+kaç|ayın\s+kaçı|hangi\s+gün|günlerden\s+ne|tarih\s+ne\p{L}*|hava\s+durumu|nasıl|neler\p{L}*|ne\s+ekleyebilir\p{L}*|ne\s+yapabilir\p{L}*|ne\s+önerir\p{L}*|fikir\s+ver\p{L}*|ne\s+dersin|hangisi|acaba|yardım\s+et|anlat\p{L}*)(?=$|[^\p{L}\p{N}_])/iu

export function isConversationalOnlyPrompt(prompt: string): boolean {
  const text = String(prompt || '').trim()
  if (!text) return false
  if (CONVERSATIONAL_NEGATION_RE.test(text)) return true
  if (CONVERSATIONAL_QUESTION_RE.test(text)) return true
  const hasStructuredData = /\d{1,2}[:.]\d{2}|\d+\s*(?:tl|₺|lira|dolar|eur|\$|€)/iu.test(text)
  if (CONVERSATIONAL_GREETING_RE.test(text) && !hasStructuredData && text.split(/\s+/).length <= 8) {
    return true
  }
  return false
}

export function buildConversationalReply(prompt: string, digest?: AiWorkspaceDigest | null): string {
  const text = String(prompt || '').trim()
  const lower = text.toLocaleLowerCase('tr')
  const hasNegation = CONVERSATIONAL_NEGATION_RE.test(text)
  const hasQuestion = CONVERSATIONAL_QUESTION_RE.test(text)
  const pendingPlans = Number(digest?.plans?.pending_count || 0)
  const pendingTasks = Number(digest?.tasks?.pending_count || 0)

  const prefix = hasNegation ? 'Tamam, hiçbir yere eklemedim. ' : ''

  if (hasQuestion) {
    if (/(hava\s+durumu|sıcaklık|yağmur|kaç\s+derece|hava\s+nasıl)/iu.test(lower)) {
      return `${prefix}Canlı hava durumu tahmini için Edge Function + internet aracı (\`get_weather_forecast\`) gerekir; şu an çevrimdışı yerel sentez modundayım ve internete çıkamıyorum.`
    }
    if (/(saat\s+kaç|ayın\s+kaçı|hangi\s+gün|günlerden\s+ne|tarih\s+ne)/iu.test(lower)) {
      const now = new Date()
      const timeStr = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
      const dateStr = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full' }).format(now)
      if (/yarın/iu.test(lower)) {
        const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
        const tomorrowStr = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full' }).format(tomorrow)
        return `${prefix}Yarın **${tomorrowStr}**. (Şu an saat **${timeStr}** — ${dateStr})`
      }
      return `${prefix}Şu an saat **${timeStr}** — **${dateStr}**.`
    }
    if (/(takvim|tkavim|randevu|zaman\s+bloğ)/iu.test(lower)) {
      return (
        `${prefix}Takvim alanına günlük akışını netleştirecek pek çok şey ekleyebiliriz:\n` +
        `- **Saatli Zaman Blokları:** Toplantılar, randevular, odaklanma veya ders çalışma saatleri (ör. *"Yarın 14:00–15:30 proje sunumu"*)\n` +
        `- **Son Tarihli Görevler:** Takvimde tarih bazlı takip etmek istediğin işler ve alt görevleri\n` +
        `- **Periyodik Rutinler:** Her gün veya haftalık tekrar eden alışkanlıkların\n\n` +
        `İstersen aklındaki etkinliği saat/gün belirterek doğal bir cümleyle yazabilir ya da \`/Takvim\` seçip doğrudan gönderebilirsin.`
      )
    }
    if (/(plan|günlük|haftalık|aylık|yıllık|hızlı\s+not)/iu.test(lower)) {
      return (
        `${prefix}Planlar bölümünde fikirlerini zamana göre organize edebiliriz:\n` +
        `- **Hızlı Not:** Aklına gelen anlık fikir ve notlar\n` +
        `- **Günlük / Haftalık / Aylık / Yıllık:** Kısa ve uzun vadeli hedefler (ör. \`/Notlar › Planlar › Yıllık\` seçerek doğrudan ilgili sekmeye yazdırabilirsin).\n\n` +
        `Şu an **${pendingPlans}** bekleyen planın var; istersen birlikte gözden geçirebilir veya yenisini ekleyebiliriz.`
      )
    }
    if (/(finans|bütçe|harcama|gelir|gider)/iu.test(lower)) {
      return (
        `${prefix}Finans alanında gelir/gider işlemlerini, aylık kategori bütçe limitlerini, yatırım pozisyonlarını ve tekrarlayan ödemelerini takip edebiliriz. Doğal bir cümleyle (ör. *"Bugün markete 450 TL harcadım"*) yazman yeterli.`
      )
    }
    if (/(öğrenme|ders|müfredat|bilgi\s+kart)/iu.test(lower)) {
      return (
        `${prefix}Öğrenme alanında yeni konu ve müfredatlar oluşturabilir, hata notları tutabilir ve pratik yapmak için Bilgi Kartları desteleri hazırlayabiliriz. Hangi konu üzerinde çalışmak istersin?`
      )
    }
    return (
      `${prefix}Elbette! Seninle doğal şekilde sohbet edebilir, çalışma alanındaki (**${pendingPlans}** plan, **${pendingTasks}** görev) verileri analiz edebilir ya da not, takvim bloğu, görev, öğrenme konusu ve finans kaydı oluşturabilirim. Ne üzerine konuşmak veya planlamak istersin?`
    )
  }

  if (hasNegation) {
    return 'Tamam, hiçbir işlem yapmadım ve hiçbir yere eklemedim. Nasıl devam etmek istersin?'
  }

  if (CONVERSATIONAL_GREETING_RE.test(text)) {
    if (/teşekkür|sağ\s+ol|eyvallah/iu.test(lower)) {
      return 'Rica ederim! Her zaman buradayım, başka bir şey planlamak veya sormak istersen söylemen yeterli.'
    }
    if (/kimsin|kendini\s+tanıt/iu.test(lower)) {
      return 'Ben çalışma alanı asistanınım. Notlarını, planlarını, takvimini, görevlerini, öğrenme konularını ve finans takibini düzenlemene yardımcı olurum; ayrıca aklındakileri birlikte konuşup netleştirebiliriz.'
    }
    return `Selam! İyiyim, teşekkürler; seninle çalışmaya hazırım. Şu an ${pendingPlans} bekleyen planın ve ${pendingTasks} görevin görünüyor. Bugün neler yapmak istersin?`
  }

  return 'Anladım. İstediğin zaman bir soru sorabilir veya eklemek/düzenlemek istediğin bir şeyi doğal cümleyle paylaşabilirsin.'
}

/**
 * Semantic fallback scorer for local mode: when a natural-language prompt lacks
 * explicit module keywords (e.g. "yarın 14:00 dişçi", "aylık 5000 TL market",
 * "react hooks çalış"), scores plausible destination modules and returns 2-4
 * clickable clarification options instead of failing or dumping to quick_notes.
 */
export function buildClarificationForAmbiguousPrompt(
  prompt: string,
  _digest?: AiWorkspaceDigest | null,
  scope?: AiPromptScope | null,
): AiClarificationPrompt | null {
  const text = String(prompt || '').trim()
  if (!text || text.length < 2) return null
  if (scope?.module) return null
  if (isSecureVaultPrompt(text) || isConversationalOnlyPrompt(text)) return null
  if (detectUnsupportedCapabilityReply(text)) return null

  const lower = text.toLocaleLowerCase('tr')
  const cleanTitle = cleanTurkishNoteTitle(text, text.slice(0, 60))
  const todayIso = periodStart('daily', new Date())
  const options: AiClarificationOption[] = []
  const seenKeys = new Set<string>()

  const pushOption = (opt: AiClarificationOption) => {
    const key = `${opt.action.module}:${opt.action.operation}:${String(opt.action.payload?.period || opt.action.payload?.entity || '')}`
    if (seenKeys.has(key)) return
    seenKeys.add(key)
    options.push(opt)
  }

  const hasTimeOrScheduleCue =
    /(?:^|[^\p{L}\p{N}_])(?:\d{1,2}[:.]\d{2}|yarın|bugün|öbür\s+gün|haftaya|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|randevu|toplantı|buluşma|etkinlik)(?=$|[^\p{L}\p{N}_])/iu.test(
      lower,
    )
  const hasMoneyCue =
    /\d+\s*(?:tl|₺|lira|dolar|eur|euro|\$|€)(?=$|[^\p{L}\p{N}_])|(?:^|[^\p{L}\p{N}_])(?:bütçe|harcama|fatura|maaş|gelir|gider|ödeme|market|kira|sınır)(?=$|[^\p{L}\p{N}_])/iu.test(
      lower,
    )
  const hasLearningCue =
    /(?:^|[^\p{L}\p{N}_])(?:öğren\p{L}*|çalış\p{L}*|tekrar\p{L}*|konu\p{L}*|müfredat|kelime|sınav|ders|ingilizce|ispanyolca|almanca|fransızca)(?=$|[^\p{L}\p{N}_])/iu.test(
      lower,
    )
  const hasCodeCue =
    /(?:^|[^\p{L}\p{N}_])(?:kod|snippet|fonksiyon|sql|regex|script|typescript|javascript|python|vue|react|api|hata\s+çözüm)(?=$|[^\p{L}\p{N}_])/iu.test(
      lower,
    )
  const hasWorkoutCue =
    /(?:^|[^\p{L}\p{N}_])(?:spor|koşu|yürüyüş|fitness|egzersiz|antrenman|kardiyo|squat|bench|deadlift)(?=$|[^\p{L}\p{N}_])/iu.test(
      lower,
    )

  if (hasTimeOrScheduleCue) {
    const cal = parseCalendarEventFromPrompt(text)
    pushOption({
      id: 'opt-calendar',
      label: 'Takvime Zaman Bloğu Olarak Ekle',
      description: `${cal.dateDisplay} · ${cal.startTimeStr}–${cal.endTimeStr}`,
      action: {
        module: 'calendar',
        operation: 'upsert_task',
        write_mode: 'append',
        title: cal.title || cleanTitle,
        summary: `Takvime zaman bloğu ekle: "${cal.title || cleanTitle}"`,
        payload: {
          title: cal.title || cleanTitle,
          description: text,
          due_on: cal.dueOn,
          starts_at: cal.startsAt,
          ends_at: cal.endsAt,
          estimate_minutes: cal.estimateMinutes,
          status: 'todo',
          priority: 'medium',
        },
      },
    })
    pushOption({
      id: 'opt-tasks',
      label: 'Görevlere Ekle',
      description: 'Yapılacaklar listesinde takip et',
      action: {
        module: 'tasks',
        operation: 'upsert_task',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Görevler modülüne ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          description: text,
          due_on: cal.dueOn || todayIso,
          status: 'todo',
          priority: 'medium',
        },
      },
    })
    pushOption({
      id: 'opt-plans-daily',
      label: 'Günlük Plana Ekle',
      description: 'Bugünün plan akışına not düş',
      action: {
        module: 'plans',
        operation: 'save_plan',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Planlar (daily) modülüne ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          period: 'daily',
          period_date: periodStart('daily', new Date()),
          scope: 'daily',
          priority: 'medium',
          notes: text,
        },
      },
    })
  }

  if (hasMoneyCue) {
    const amountMatch = text.match(/(\d+(?:[.,]\d+)?)/)
    const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : 0
    const isIncome = /\b(?:gelir|maaş|kazanç|tahsilat|prim)\b/iu.test(lower)
    const isBudgetCue = /\b(?:bütçe|limit|sınır|aşma|aylık)\b/iu.test(lower)
    if (isBudgetCue) {
      pushOption({
        id: 'opt-finance-budget',
        label: 'Finans Bütçe Limiti Ayarla',
        description: amount ? `Aylık limit: ${amount} TL` : 'Kategori / aylık bütçe sınırı tanımla',
        action: {
          module: 'finance',
          operation: 'save_budget',
          write_mode: 'append',
          title: cleanTitle,
          summary: `Bütçe limiti ayarla: "${cleanTitle}"`,
          payload: {
            entity: 'budget',
            category: cleanTitle,
            limit_amount: amount || 1000,
            period: 'monthly',
          },
        },
      })
    }
    pushOption({
      id: 'opt-finance-tx',
      label: isIncome ? 'Finans Gelir İşlemi Kaydet' : 'Finans Gider İşlemi Kaydet',
      description: amount ? `Tutar: ${amount} TL` : 'Gelir / Gider kaydı oluştur',
      action: {
        module: 'finance',
        operation: 'save_transaction',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Finans (${isIncome ? 'Gelir' : 'Gider'}) kaydı: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          kind: isIncome ? 'income' : 'expense',
          amount,
          occurred_at: new Date().toISOString(),
        },
      },
    })
  }

  if (hasLearningCue) {
    pushOption({
      id: 'opt-learning',
      label: 'Öğrenme Takipçisine Konu Ekle',
      description: 'Konular ve ilerleme takibinde yer alır',
      action: {
        module: 'learning',
        operation: 'subject.create',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Öğrenme Takipçisine konu ekle: "${cleanTitle}"`,
        payload: {
          name: cleanTitle,
          title: cleanTitle,
          topics: [cleanTitle],
          notes: text,
        },
      },
    })
    pushOption({
      id: 'opt-flashcards',
      label: 'Bilgi Kartları Destesi Oluştur',
      description: 'Tekrar kartları olarak kaydet',
      action: {
        module: 'flashcards',
        operation: 'save_deck',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Bilgi Kartlarına deste ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          color: '#6366f1',
          cards: [{ front: cleanTitle, back: text }],
        },
      },
    })
  }

  if (hasCodeCue) {
    pushOption({
      id: 'opt-code',
      label: 'Kod Kütüphanesine Kaydet',
      description: 'Kod parçacığı ve açıklama olarak sakla',
      action: {
        module: 'code',
        operation: 'save_snippet',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Kod Kütüphanesine ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          language: 'typescript',
          code: `// ${cleanTitle}\n`,
          notes: text,
        },
      },
    })
  }

  if (hasWorkoutCue) {
    const program = buildWorkoutProgramForPrompt(text)
    pushOption({
      id: 'opt-workout',
      label: 'Antrenman Takipçisine Ekle',
      description: 'Egzersiz programı / rutin olarak kaydet',
      action: {
        module: 'workout',
        operation: 'save_routine',
        write_mode: 'append',
        title: program.title || cleanTitle,
        summary: `Antrenman Takipçisine ekle: "${program.title || cleanTitle}"`,
        payload: {
          title: program.title || cleanTitle,
          day_of_week: program.dayOfWeek || 'Any',
          exercises: program.exercises,
        },
      },
    })
  }

  // Ensure at least 2-3 clear options by rounding out with general destinations
  if (options.length < 3) {
    pushOption({
      id: 'opt-plans-daily-fallback',
      label: 'Günlük Plana Ekle',
      description: 'Planlar › Günlük sekmesine kaydeder',
      action: {
        module: 'plans',
        operation: 'save_plan',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Planlar (daily) modülüne ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          period: 'daily',
          period_date: periodStart('daily', new Date()),
          scope: 'daily',
          priority: 'medium',
          notes: text,
        },
      },
    })
  }
  if (options.length < 3) {
    pushOption({
      id: 'opt-tasks-fallback',
      label: 'Görev Olarak Ekle',
      description: 'Takvim › Görevler listesine ekler',
      action: {
        module: 'tasks',
        operation: 'upsert_task',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Görevler modülüne ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          description: text,
          status: 'todo',
          priority: 'medium',
        },
      },
    })
  }
  if (options.length < 3) {
    pushOption({
      id: 'opt-quick-notes-fallback',
      label: 'Hızlı Notlara Ekle',
      description: 'Planlar › Hızlı Not alanına ekler',
      action: {
        module: 'quick_notes',
        operation: 'create',
        write_mode: 'append',
        title: cleanTitle,
        summary: `Hızlı Notlara ekle: "${cleanTitle}"`,
        payload: {
          title: cleanTitle,
          text,
          period: 'timeless',
        },
      },
    })
  }

  const finalOptions = options.slice(0, 4)
  if (finalOptions.length < 2) return null

  return {
    question: `"${cleanTitle}" ifadesini hangi modüle uygulamamı istersiniz? Aşağıdan bir seçenek belirleyebilirsiniz:`,
    options: finalOptions,
  }
}

export function synthesizeWorkspaceAnalysis(
  digest: AiWorkspaceDigest,
  prompt = '',
  scope?: AiPromptScope | null,
): {
  reply: string
  insights: AiInsightItem[]
  recommendations: AiRecommendationItem[]
  proposed_actions: ProposedAiAction[]
  clarification?: AiClarificationPrompt | null
} {
  const pendingTasks = Number(digest.tasks?.pending_count || 0)
  const overdueTasks = Number(digest.tasks?.overdue_count || 0)
  const pendingPlans = Number(digest.plans?.pending_count || 0)
  const overduePlans = Number(digest.plans?.overdue_count || 0)
  const activeTodos = Number(digest.todos?.active_count || 0)
  const quickNotesCount = Number(digest.quick_notes?.total_count || 0)
  const unresolvedMistakes = Number(digest.learning?.unresolved_mistakes || 0)
  const activeTopics = Number(digest.learning?.active_topics || 0)
  const periodicTotal = Number(digest.periodic_tasks?.total_count || 0)
  const expense30d = Number(digest.finance?.expense_30d || 0)
  const income30d = Number(digest.finance?.income_30d || 0)
  const wantActivities = Number(digest.activities?.want_count || 0)

  const insights: AiInsightItem[] = []
  const recommendations: AiRecommendationItem[] = []

  if (overdueTasks > 0 || overduePlans > 0) {
    insights.push({
      title: 'Gecikmiş İş Yükü Tespit Edildi',
      detail: `Çalışma alanında ${overdueTasks} gecikmiş görev ve ${overduePlans} gecikmiş plan bulunuyor.`,
      severity: 'warning',
      module: overdueTasks >= overduePlans ? 'tasks' : 'plans',
    })
    recommendations.push({
      title: 'Gecikmiş Görev ve Planları Yeniden Önceliklendirin',
      reason: 'Biriken gecikmiş kayıtlar odak dağılmasına yol açar; en kritik 3 maddeyi bugünkü plana taşıyın.',
      suggested_action: {
        module: 'plans',
        operation: 'save_plan',
        write_mode: 'append',
        title: 'Gecikmiş Görev Toparlanma Oturumu',
        summary: 'Bugünkü planlara 1 odak oturumu ekle',
        payload: {
          title: 'Gecikmiş Görev Toparlanma Oturumu',
          period: 'daily',
          scope: 'daily',
          priority: 'high',
          notes: `Toparlanma Adımları: ${overdueTasks} gecikmiş görevi ve ${overduePlans} devreden planı gözden geçir.`,
        },
      },
    })
  } else {
    insights.push({
      title: 'Plan ve Görev Takvimi Dengeli',
      detail: `${pendingTasks} aktif görev ve ${pendingPlans} bekleyen plan zamanında ilerliyor.`,
      severity: 'success',
      module: 'plans',
    })
  }

  if (unresolvedMistakes > 0) {
    insights.push({
      title: 'Çözülmemiş Öğrenme Hataları Var',
      detail: `Öğrenme modülünde ${activeTopics} aktif konu ve ${unresolvedMistakes} çözülmemiş hata kaydı mevcut.`,
      severity: 'info',
      module: 'learning',
    })
    recommendations.push({
      title: 'Hata Çözüm Notlarını Zenginleştirin',
      reason: `${unresolvedMistakes} çözülmemiş hata için adım adım çözüm notu yazmak kalıcı öğrenmeyi hızlandırır.`,
      suggested_action: {
        module: 'todos',
        operation: 'save_todo',
        write_mode: 'append',
        title: 'Öğrenme Hataları Tekrar Notu',
        summary: 'Detaylı Notlar modülüne hata tekrar şablonu ekle',
        payload: {
          title: 'Öğrenme Hataları Tekrar Notu',
          priority: 'medium',
          description: structuredMarkdownToSafeHtml(
            `### Tekrar Edilecek Hatalar (${unresolvedMistakes})\n- [ ] Hata nedenini kendi cümlelerinle özetle\n- [ ] Doğru çözüm örneğini not alanına ekle`,
          ),
          notes: structuredMarkdownToSafeHtml(
            `### Tekrar Edilecek Hatalar (${unresolvedMistakes})\n- [ ] Hata nedenini kendi cümlelerinle özetle\n- [ ] Doğru çözüm örneğini not alanına ekle`,
          ),
        },
      },
    })
  }

  if (expense30d > 0 || income30d > 0) {
    const net = income30d - expense30d
    insights.push({
      title: 'Son 30 Gün Finans Özeti',
      detail: `Son 30 günde gelir: ${income30d.toFixed(2)}, gider: ${expense30d.toFixed(2)} (Net: ${net.toFixed(2)}).`,
      severity: net >= 0 ? 'info' : 'warning',
      module: 'finance',
    })
  }
  const positionCount = digest.finance?.position_count ?? digest.finance?.positions?.length ?? 0
  const recurringCount = digest.finance?.recurring_count ?? digest.finance?.recurring?.length ?? 0
  const budgetCount = digest.finance?.budgets?.length ?? 0
  if (positionCount > 0 || recurringCount > 0 || budgetCount > 0) {
    insights.push({
      title: 'Portföy ve Tekrarlayan Finans Durumu',
      detail: `${positionCount} aktif pozisyon, ${recurringCount} tekrarlayan işlem ve ${budgetCount} kategori bütçe limiti izleniyor.`,
      severity: 'info',
      module: 'finance',
    })
  }

  if (periodicTotal > 0 || wantActivities > 0 || activeTodos > 0 || quickNotesCount > 0) {
    insights.push({
      title: 'Not ve Rutin Ekosistemi Özeti',
      detail: `${activeTodos} detaylı not, ${quickNotesCount} hızlı not, ${periodicTotal} periyodik rutin ve ${wantActivities} bekleyen aktivite kaydı bulunuyor.`,
      severity: 'info',
      module: 'todos',
    })
  }

  const upcomingBlocks = digest.tasks?.calendar_blocks || []
  if (upcomingBlocks.length === 0 && pendingTasks > 0) {
    insights.push({
      title: 'Zaman Bloku Planlanmamış Görevler',
      detail: `Bekleyen ${pendingTasks} görevinize karşılık takvimde zaman bloku bulunmuyor.`,
      severity: 'info',
      module: 'calendar_blocks',
    })
    recommendations.push({
      title: 'Bekleyen Görev İçin Takvime Odak Bloku Ekle',
      reason: 'Takvim zaman blokları bekleyen görevlerin zamanında tamamlanmasını hızlandırır.',
    })
  } else if (upcomingBlocks.length > 0) {
    insights.push({
      title: 'Takvim Zaman Blokları Planlı',
      detail: `Yaklaşan ${upcomingBlocks.length} takvim zaman bloku aktif.`,
      severity: 'success',
      module: 'calendar_blocks',
    })
  }

  const workoutCount = digest.workouts?.total_count ?? digest.workouts?.items?.length ?? 0
  if (workoutCount > 0) {
    insights.push({
      title: 'Antrenman Programları Hazır',
      detail: `${workoutCount} kayıtlı antrenman rutini takip için hazır.`,
      severity: 'info',
      module: 'workouts',
    })
  }

  const deckCount = digest.flashcards?.total_count ?? digest.flashcards?.items?.length ?? 0
  if (deckCount > 0) {
    insights.push({
      title: 'Bilgi Kartı Desteleri',
      detail: `${deckCount} aktif bilgi kartı destesi çalışma için hazır.`,
      severity: 'info',
      module: 'flashcards',
    })
  }

  const scopedPrompt = applyPromptScope(prompt, scope)
  const mutationResolution = resolveExistingRecordMutation(scopedPrompt, digest)
  const rawActions = mutationResolution.handled
    ? mutationResolution.actions
    : buildActionFromPrompt(scopedPrompt, digest)
  const proposed_actions = enforceScopeOnActions(rawActions, scope, prompt)

  const summaryParts = [
    `Çalışma alanınız analiz edildi: **${pendingPlans}** bekleyen plan (${overduePlans} devreden), **${pendingTasks}** bekleyen görev (${overdueTasks} gecikmiş), **${activeTodos}** detaylı not ve **${quickNotesCount}** hızlı not bulundu.`,
  ]
  if (unresolvedMistakes > 0) {
    summaryParts.push(`Öğrenme takipçisinde **${unresolvedMistakes}** çözülmemiş hata tekrar bekliyor.`)
  }
  if (proposed_actions.length > 0) {
    summaryParts.push(
      mutationResolution.handled
        ? `İsteğinize uygun **${proposed_actions.length}** düzenleme/güncelleme aksiyonu hazırlandı.`
        : `İsteğinize uygun **${proposed_actions.length}** veri girişi/not aksiyonu hazırlandı.`,
    )
  }

  let domainReply = ''
  if (mutationResolution.handled) {
    domainReply = mutationResolution.reply
  } else if (proposed_actions[0]?.module === 'workout') {
    domainReply = buildWorkoutProgramForPrompt(prompt).researchReply
  } else if (proposed_actions[0]?.module === 'flashcards') {
    domainReply = buildFlashcardDeckForPrompt(prompt).researchReply
  } else if (proposed_actions[0]?.module === 'calendar') {
    const cal = parseCalendarEventFromPrompt(prompt)
    domainReply = [
      `### Takvim Etkinliği & Not Planlandı`,
      `- **Başlık:** ${cal.title}`,
      `- **Tarih & Saat:** ${cal.dateDisplay} · ${cal.startTimeStr}–${cal.endTimeStr} (${cal.timezone})`,
      `- **Not:** ${cal.description}`,
      `Onayladığınızda **Görevler / Takvim** modülüne zaman bloğu ve not olarak eklenecektir.`,
    ].join('\n')
  } else if (proposed_actions[0]?.module === 'code') {
    const snippet = proposed_actions[0]
    domainReply = [
      `### Kod Parçacığı Hazırlandı`,
      `- **Başlık:** \`${snippet.title}\``,
      `- **Dil:** ${String(snippet.payload?.language || 'typescript')}`,
      `Onayladığınızda **Kod Parçacıkları** kütüphanenize eklenecektir.`,
    ].join('\n')
  } else if (proposed_actions[0]?.module === 'learning') {
    const act = proposed_actions[0]
    const topics = Array.isArray(act.payload?.topics) ? act.payload.topics : []
    domainReply = [
      `### Öğrenme Kaydı Hazırlandı`,
      `- **Başlık:** \`${act.title}\``,
      topics.length ? `- **Alt Konular:** ${topics.join(', ')}` : `- **Tür:** ${act.operation === 'mistake.create' ? 'Hata Notu' : 'Konu Kaydı'}`,
      `Onayladığınızda **Öğrenme Takipçisi** modülüne eklenecektir.`,
    ].join('\n')
  } else if (proposed_actions[0]?.module === 'activities') {
    const act = proposed_actions[0]
    domainReply = [
      `### Aktivite Listesi Kaydı Hazırlandı`,
      `- **Başlık:** \`${act.title}\``,
      `- **Kategori:** ${String(act.payload?.type || 'book')}`,
      `Onayladığınızda **Aktiviteler & Listeler** modülüne eklenecektir.`,
    ].join('\n')
  } else if (proposed_actions[0]?.module === 'finance') {
    const act = proposed_actions[0]
    domainReply = [
      `### Finans İşlemi Hazırlandı`,
      `- **Başlık:** \`${act.title}\` (${String(act.payload?.amount ?? 0)} TL)`,
      `- **Tür:** ${act.payload?.kind === 'income' ? 'Gelir' : 'Gider'}`,
      `Onayladığınızda **Finans** modülüne kaydedilecektir.`,
    ].join('\n')
  }

  const isAnalysisPrompt =
    !prompt.trim() ||
    (!/(hava\s+durumu)/iu.test(prompt) &&
      /(?:^|[^\p{L}\p{N}_])(analiz|özet|rapor|durumum|durumu\s+nedir|neler\s+var|incele|istatistik|özetle|öneri\s+ver)(?=$|[^\p{L}\p{N}_])/iu.test(
        prompt,
      ))

  let clarification: AiClarificationPrompt | null = null
  let finalReply: string
  if (domainReply) {
    finalReply = proposed_actions.length > 0 ? `${domainReply}\n\n${summaryParts.join(' ')}` : domainReply
  } else if (proposed_actions.length > 0 || isAnalysisPrompt) {
    finalReply = summaryParts.join(' ')
  } else {
    const unsupportedReply = detectUnsupportedCapabilityReply(prompt)
    if (unsupportedReply) {
      finalReply = unsupportedReply
    } else if (isConversationalOnlyPrompt(prompt)) {
      finalReply = buildConversationalReply(prompt, digest)
    } else {
      clarification = buildClarificationForAmbiguousPrompt(prompt, digest, scope)
      finalReply =
        clarification?.question ||
        'Bu komut için doğrudan uygulanabilir bir işlem eşleştirilemedi veya talep ettiğiniz özellik henüz AI tarafından desteklenmiyor. Desteklenen modüllerden birini (**Görevler**, **Takvim**, **Öğrenme Konusu / Müfredat**, **Hızlı / Detaylı Notlar**, **Kod Parçacıkları**, **Finans Gelir/Gider**, **Aktiviteler**, **Bilgi Kartları**, **Antrenman**) belirterek veya `/` ile dizin seçerek komutu netleştirebilirsiniz.'
    }
  }

  return {
    reply: finalReply,
    insights,
    recommendations,
    proposed_actions,
    clarification,
  }
}

export async function fetchAiSettings(client: any = supabase): Promise<AiSettingsState> {
  clearLegacyAiLocalData()
  const { data, error } = await client.rpc('ai_settings_get')
  if (error) throw error
  return serverAiSettingsState(data)
}

// Keep old saved model IDs usable without saving or rotating the credential.
export function normalizeAiSettingsModel(provider: AiProviderId, model?: string): string {
  const value = model?.trim() || PROVIDER_MODELS[provider][0].id
  if (provider !== 'gemini') return value
  const id = value.replace(/^models\//, '')
  if (['gemini-2.5-flash','gemini-2.0-flash','gemini-2.0-flash-001','gemini-2.0-flash-lite','gemini-2.0-flash-lite-001'].includes(id)) return 'gemini-3.5-flash-lite'
  if (id === 'gemini-2.5-pro') return 'gemini-3.8-flash'
  return id
}

function serverAiSettingsState(data: any): AiSettingsState {
  const defaults = defaultAiSettings()
  const provider = (['gemini', 'openai', 'anthropic'].includes(data?.provider) ? data.provider : defaults.provider) as AiProviderId
  return {
    provider,
    model: normalizeAiSettingsModel(provider, typeof data?.model === 'string' ? data.model : undefined),
    write_mode: data?.write_mode === 'auto_apply' ? 'auto_apply' : 'ask_before_write',
    configured_providers: {
      gemini: Boolean(data?.configured_providers?.gemini),
      openai: Boolean(data?.configured_providers?.openai),
      anthropic: Boolean(data?.configured_providers?.anthropic),
    },
    key_hints: {
      gemini: data?.key_hints?.gemini || null,
      openai: data?.key_hints?.openai || null,
      anthropic: data?.key_hints?.anthropic || null,
    },
  }
}

export async function saveAiSettings(
  payload: {
    provider: AiProviderId
    model: string
    write_mode: AiWriteMode
    api_key?: string | null
    clear_key?: boolean
  },
  client: any = supabase,
): Promise<AiSettingsState> {
  clearLegacyAiLocalData()
  const key=payload.api_key?.trim()
  if (key && !payload.clear_key) {
    // A raw API key is sent only to the authenticated Edge encryption route.
    // Never retry through the browser RPC or persist it locally on failure.
    if (typeof client?.functions?.invoke !== 'function') throw new Error('AI_CREDENTIAL_ENCRYPTION_REQUIRED')
    const {data,error}=await client.functions.invoke('ai-assistant',{body:{
      kind:'credential_save',provider:payload.provider,model:normalizeAiSettingsModel(payload.provider,payload.model),write_mode:payload.write_mode,api_key:key
    }})
    if (error || !data?.ok || !data?.settings) throw new Error(data?.error || 'AI_CREDENTIAL_ENCRYPTION_REQUIRED')
    return serverAiSettingsState(data.settings)
  }
  const { data, error } = await client.rpc('ai_settings_save', {
    provider: payload.provider,
    model: normalizeAiSettingsModel(payload.provider,payload.model),
    write_mode: payload.write_mode,
    api_key: null,
    clear_provider: payload.clear_key ? payload.provider : null,
  })
  if (error) throw error
  return serverAiSettingsState(data)
}

function normalizeDigest(raw: any, workspaceId: string): AiWorkspaceDigest {
  if (!raw || typeof raw !== 'object') {
    return { workspace_id: workspaceId, generated_at: new Date().toISOString() }
  }
  const plansRaw = raw.plans || {}
  const plansItems = Array.isArray(plansRaw.items) ? plansRaw.items : Array.isArray(plansRaw.upcoming) ? plansRaw.upcoming : []
  const quickItems = plansItems.filter((p: any) => p?.period === 'timeless')

  const tasksRaw = raw.tasks || {}
  const taskCounts = tasksRaw.counts || {}
  const tasksPending =
    tasksRaw.pending_count ??
    (Number(taskCounts.todo || 0) + Number(taskCounts.doing || 0))

  const detailedRaw = raw.detailed_notes || raw.todos || {}
  const periodicRaw = raw.periodic_tasks || raw.periodic || {}
  const learningRaw = raw.learning || {}
  const financeRaw = raw.finance || {}
  const activitiesRaw = raw.activities || {}
  const quickNotesRaw = raw.quick_notes || {}
  const workoutsRaw = raw.workouts || {}
  const flashcardsRaw = raw.flashcards || {}
  const codeRaw = raw.code_snippets || raw.code || {}

  return {
    workspace_id: String(raw.workspace_id || raw.workspace?.id || workspaceId),
    generated_at: String(raw.generated_at || raw.workspace?.generated_at || new Date().toISOString()),
    plans: {
      pending_count: Number(plansRaw.pending_count ?? plansRaw.active_count ?? 0),
      completed_count: Number(plansRaw.completed_count ?? 0),
      overdue_count: Number(plansRaw.overdue_count ?? plansRaw.carried_count ?? 0),
      upcoming: plansItems,
    },
    tasks: {
      pending_count: Number(tasksPending),
      completed_count: Number(tasksRaw.completed_count ?? taskCounts.done ?? 0),
      overdue_count: Number(tasksRaw.overdue_count ?? taskCounts.overdue ?? 0),
      high_priority: Array.isArray(tasksRaw.high_priority)
        ? tasksRaw.high_priority
        : Array.isArray(tasksRaw.items)
          ? tasksRaw.items
          : [],
      calendar_blocks: Array.isArray(tasksRaw.calendar_blocks)
        ? tasksRaw.calendar_blocks
        : Array.isArray(raw.calendar?.upcoming_blocks)
          ? raw.calendar.upcoming_blocks
          : [],
    },
    quick_notes: {
      total_count: Number(quickNotesRaw.total_count ?? quickItems.length),
      recent: Array.isArray(quickNotesRaw.recent) ? quickNotesRaw.recent : quickItems,
    },
    todos: {
      active_count: Number(detailedRaw.active_count ?? detailedRaw.total_count ?? 0),
      recent: Array.isArray(detailedRaw.recent)
        ? detailedRaw.recent
        : Array.isArray(detailedRaw.recent_items)
          ? detailedRaw.recent_items
          : [],
    },
    periodic_tasks: {
      total_count: Number(periodicRaw.total_count ?? 0),
      items: Array.isArray(periodicRaw.items) ? periodicRaw.items : [],
    },
    learning: {
      active_topics: Number(learningRaw.active_topics ?? learningRaw.subjects_count ?? 0),
      unresolved_mistakes: Number(learningRaw.unresolved_mistakes ?? learningRaw.open_mistakes_count ?? 0),
      recent_mistakes: Array.isArray(learningRaw.recent_mistakes)
        ? learningRaw.recent_mistakes
        : Array.isArray(learningRaw.open_mistakes)
          ? learningRaw.open_mistakes
          : [],
      subjects: Array.isArray(learningRaw.subjects) ? learningRaw.subjects : [],
    },
    finance: {
      recent_transactions_30d: Number(
        financeRaw.recent_transactions_30d ??
          (Array.isArray(financeRaw.recent_transactions) ? financeRaw.recent_transactions.length : 0),
      ),
      expense_30d: Number(financeRaw.expense_30d ?? financeRaw.month_expense ?? 0),
      income_30d: Number(financeRaw.income_30d ?? financeRaw.month_income ?? 0),
      recent_items: Array.isArray(financeRaw.recent_items)
        ? financeRaw.recent_items
        : Array.isArray(financeRaw.recent_transactions)
          ? financeRaw.recent_transactions
          : [],
      position_count: Number(
        financeRaw.position_count ?? (Array.isArray(financeRaw.positions) ? financeRaw.positions.length : 0),
      ),
      positions: Array.isArray(financeRaw.positions) ? financeRaw.positions : [],
      budgets: Array.isArray(financeRaw.budgets) ? financeRaw.budgets : [],
      recurring_count: Number(
        financeRaw.recurring_count ?? (Array.isArray(financeRaw.recurring) ? financeRaw.recurring.length : 0),
      ),
      recurring: Array.isArray(financeRaw.recurring) ? financeRaw.recurring : [],
      categories: Array.isArray(financeRaw.categories) ? financeRaw.categories : [],
    },
    activities: {
      want_count: Number(activitiesRaw.want_count ?? 0),
      done_count: Number(activitiesRaw.done_count ?? 0),
      recent_want: Array.isArray(activitiesRaw.recent_want)
        ? activitiesRaw.recent_want
        : Array.isArray(activitiesRaw.recent_items)
          ? activitiesRaw.recent_items
          : [],
    },
    workouts: {
      total_count: Number(workoutsRaw.total_count ?? (Array.isArray(workoutsRaw.items) ? workoutsRaw.items.length : 0)),
      items: Array.isArray(workoutsRaw.items) ? workoutsRaw.items : [],
    },
    flashcards: {
      total_count: Number(flashcardsRaw.total_count ?? (Array.isArray(flashcardsRaw.items) ? flashcardsRaw.items.length : 0)),
      items: Array.isArray(flashcardsRaw.items) ? flashcardsRaw.items : [],
    },
    code_snippets: {
      total_count: Number(codeRaw.total_count ?? (Array.isArray(codeRaw.items) ? codeRaw.items.length : 0)),
      items: Array.isArray(codeRaw.items) ? codeRaw.items : [],
    },
    recommendations_signals: raw.recommendations_signals,
  }
}

async function safeSelectRows(
  client: any,
  table: string,
  workspaceId: string,
  limit = 60,
  collectionId?: string,
): Promise<any[]> {
  try {
    if (!client || typeof client.from !== 'function') return []
    let result = await client.from(table).select('*').eq('workspace_id', workspaceId).limit(limit)
    if (result?.error && isMissingSchemaRpcError(result.error)) {
      if (collectionId) {
        result = await client.from(table).select('*').eq('collection_id', collectionId).limit(limit)
      }
      if (!collectionId || (result?.error && isMissingSchemaRpcError(result.error))) {
        result = await client.from(table).select('*').limit(limit)
      }
    } else if (!result?.error && Array.isArray(result?.data) && result.data.length === 0 && collectionId) {
      const byCollection = await client.from(table).select('*').eq('collection_id', collectionId).limit(limit)
      if (!byCollection?.error && Array.isArray(byCollection?.data)) {
        result = byCollection
      }
    }
    if (result?.error || !Array.isArray(result?.data)) return []
    return result.data
      .filter((row: any) => !row?.deleted_at)
      .sort((a: any, b: any) => String(b?.created_at || '').localeCompare(String(a?.created_at || '')))
  } catch {
    return []
  }
}

async function buildDigestFromTables(workspaceId: string, client: any): Promise<AiWorkspaceDigest> {
  const todayStr = new Date().toISOString().slice(0, 10)
  const monthStart = `${todayStr.slice(0, 7)}-01`

  const bindingMap = new Map<string, string>()
  try {
    if (typeof client?.rpc === 'function') {
      const ctx = await client.rpc('sharing_context', { wid: workspaceId })
      if (Array.isArray(ctx?.data)) {
        for (const b of ctx.data) {
          if (b?.module && b?.collection_id) {
            bindingMap.set(String(b.module), String(b.collection_id))
          }
        }
      }
    }
  } catch {
    // Ignore when sharing_context is unavailable
  }

  let planEntriesFromRpc: any[] | null = null
  try {
    if (typeof client?.rpc === 'function') {
      const planRes = await client.rpc('plan_entries_load', { wid: workspaceId })
      if (!planRes?.error && Array.isArray(planRes?.data) && planRes.data.length > 0) {
        planEntriesFromRpc = planRes.data
      }
    }
  } catch {
    // Fallback to direct table selects
  }

  const [
    fallbackPlans,
    fallbackQuickNotes,
    todos,
    workTasks,
    workBlocks,
    periodic,
    subjects,
    subjectTopics,
    learningProgress,
    mistakes,
    financeTx,
    financePositions,
    financeBudgets,
    financeRecurring,
    financeCategories,
    activities,
    workouts,
    flashcards,
    codeSnippets,
  ] = await Promise.all([
    planEntriesFromRpc ? Promise.resolve([]) : safeSelectRows(client, 'plans', workspaceId, 80, bindingMap.get('plans')),
    planEntriesFromRpc
      ? Promise.resolve([])
      : safeSelectRows(client, 'quick_notes', workspaceId, 80, bindingMap.get('quick') || bindingMap.get('quick_notes')),
    safeSelectRows(client, 'todos', workspaceId, 60, bindingMap.get('detailed') || bindingMap.get('todos')),
    safeSelectRows(client, 'work_tasks', workspaceId, 60),
    safeSelectRows(client, 'work_blocks', workspaceId, 60),
    safeSelectRows(client, 'periodic_tasks', workspaceId, 50, bindingMap.get('periodic')),
    safeSelectRows(client, 'learning_subjects', workspaceId, 40, bindingMap.get('learning')),
    safeSelectRows(client, 'learning_subjects_items', workspaceId, 120, bindingMap.get('learning')),
    safeSelectRows(client, 'learning_progress', workspaceId, 120),
    safeSelectRows(client, 'learning_mistakes', workspaceId, 40),
    safeSelectRows(client, 'finance_transactions', workspaceId, 60),
    safeSelectRows(client, 'finance_positions', workspaceId, 40),
    safeSelectRows(client, 'finance_budget_limits', workspaceId, 40),
    safeSelectRows(client, 'finance_recurring', workspaceId, 40),
    safeSelectRows(client, 'finance_categories', workspaceId, 40),
    safeSelectRows(client, 'activity_items', workspaceId, 50, bindingMap.get('activities')),
    safeSelectRows(client, 'workout_routines', workspaceId, 40, bindingMap.get('workout')),
    safeSelectRows(client, 'flashcard_decks', workspaceId, 40, bindingMap.get('flashcards')),
    safeSelectRows(client, 'code_snippets', workspaceId, 40, bindingMap.get('code')),
  ])

  const plans = planEntriesFromRpc
    ? planEntriesFromRpc.filter(p => p?.source !== 'quick')
    : fallbackPlans
  const quickNotes = planEntriesFromRpc
    ? planEntriesFromRpc.filter(p => p?.source === 'quick')
    : fallbackQuickNotes

  const timelessPlans = plans.filter(p => p.period === 'timeless')
  const datedPlans = plans.filter(p => p.period !== 'timeless')
  const openPlans = plans.filter(p => !p.completed)
  const donePlans = plans.filter(p => p.completed)
  const carriedPlans = openPlans.filter(p => Array.isArray(p.history) && p.history.length > 0)

  const openTasks = workTasks.filter(t => t.status !== 'done')
  const doneTasks = workTasks.filter(t => t.status === 'done')
  const overdueTasks = openTasks.filter(t => typeof t.due_on === 'string' && t.due_on < todayStr)

  const unresolvedMistakes = mistakes.filter(m => !m.resolved)
  const monthTx = financeTx.filter(tx => typeof tx.occurred_on === 'string' && tx.occurred_on >= monthStart)
  const expense30d = monthTx
    .filter(tx => tx.kind === 'expense')
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0)
  const income30d = monthTx
    .filter(tx => tx.kind === 'income')
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0)

  const wantItems = activities.filter(a => a.status === 'want')
  const doneItems = activities.filter(a => a.status === 'done')

  const combinedQuickItems = [
    ...quickNotes.map(q => ({
      id: q.id,
      title: String(q.title || q.content || ''),
      notes_preview: notePlainTextPreview(q.notes || '', 180),
      source_table: 'quick_notes',
      version: q.version,
      created_at: q.created_at,
    })),
    ...timelessPlans.map(p => ({
      id: p.id,
      title: String(p.title || ''),
      notes_preview: notePlainTextPreview(p.notes || '', 180),
      source_table: 'plans',
      version: p.version,
      created_at: p.created_at,
    })),
  ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))

  return {
    workspace_id: workspaceId,
    generated_at: new Date().toISOString(),
    plans: {
      pending_count: openPlans.length,
      completed_count: donePlans.length,
      overdue_count: carriedPlans.length,
      upcoming: datedPlans.concat(timelessPlans).slice(0, 40).map(p => ({
        id: p.id,
        title: p.title,
        period: p.period,
        period_date: p.period_date,
        notes_preview: notePlainTextPreview(p.notes || '', 180),
        source_table: 'plans',
        version: p.version,
      })),
    },
    tasks: {
      pending_count: openTasks.length,
      completed_count: doneTasks.length,
      overdue_count: overdueTasks.length,
      high_priority: openTasks.slice(0, 40).map(t => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        due_on: t.due_on,
        checklist: Array.isArray(t.checklist) ? t.checklist : [],
        notes_preview: notePlainTextPreview(t.description || '', 180),
        version: t.version,
      })),
      calendar_blocks: workBlocks.slice(0, 30).map(b => {
        const linkedTask = b.task_id ? workTasks.find(t => String(t.id) === String(b.task_id)) : undefined
        return {
          id: String(b.id || ''),
          task_id: b.task_id ? String(b.task_id) : null,
          title: String(b.title || ''),
          task_title: linkedTask ? String(linkedTask.title || '') : '',
          starts_at: String(b.starts_at || ''),
          ends_at: String(b.ends_at || ''),
          version: typeof b.version === 'number' ? b.version : 1,
        }
      }),
    },
    quick_notes: {
      total_count: quickNotes.length + timelessPlans.length,
      recent: combinedQuickItems.slice(0, 50),
    },
    todos: {
      active_count: todos.filter(t => !t.completed).length,
      recent: todos.slice(0, 40).map(t => ({
        id: t.id,
        title: t.title,
        completed: t.completed,
        priority: t.priority,
        preview: notePlainTextPreview(t.description || '', 200),
        version: t.version,
      })),
    },
    periodic_tasks: {
      total_count: periodic.length,
      items: periodic.slice(0, 35).map(p => ({
        id: p.id,
        title: p.title,
        frequency: p.frequency,
        category: p.category,
        notes_preview: notePlainTextPreview(p.notes || '', 180),
        version: p.version,
      })),
    },
    learning: {
      active_topics: subjects.length,
      unresolved_mistakes: unresolvedMistakes.length,
      recent_mistakes: unresolvedMistakes.slice(0, 20).map(m => ({
        id: m.id,
        title: m.title,
        prompt: notePlainTextPreview(m.prompt || '', 180),
        solution: notePlainTextPreview(m.solution || '', 180),
        subject_id: m.subject_id,
        topic_id: m.topic_id,
        resolved: m.resolved,
        version: m.version,
      })),
      subjects: subjects.slice(0, 20).map(s => {
        const inlineTopics = Array.isArray(s.topics) ? s.topics : []
        const joinedTopics = subjectTopics
          .filter((item: any) => String(item.parent_id || '') === String(s.id))
          .map((item: any) => {
            const dataObj = item?.data && typeof item.data === 'object' ? item.data : {}
            const prog = learningProgress.find((p: any) => String(p.topic_id || '') === String(item.id))
            return {
              id: item.id,
              title: String(dataObj.title || item.title || ''),
              status: String(prog?.status || 'todo'),
              version: typeof prog?.version === 'number' ? prog.version : typeof item.version === 'number' ? item.version : 1,
            }
          })
        return {
          id: s.id,
          title: s.title,
          color: s.color,
          version: s.version,
          topics: joinedTopics.length > 0 ? joinedTopics : inlineTopics,
        }
      }),
    },
    finance: {
      recent_transactions_30d: monthTx.length,
      expense_30d: expense30d,
      income_30d: income30d,
      recent_items: monthTx.slice(0, 20).map(t => ({
        id: t.id,
        title: t.title,
        kind: t.kind,
        category: t.category,
        amount: t.amount,
        occurred_on: t.occurred_on,
        note: notePlainTextPreview(t.note || '', 180),
        version: t.version,
      })),
      position_count: financePositions.length,
      positions: financePositions.slice(0, 20).map(pos => ({
        id: pos.id,
        title: pos.title,
        kind: pos.kind,
        instrument: pos.instrument,
        price_source: pos.price_source,
        quantity: pos.quantity,
        buy_price: pos.buy_price,
        purchased_on: pos.purchased_on,
        manual_price: pos.manual_price,
        version: pos.version,
      })),
      budgets: financeBudgets.slice(0, 20).map(b => ({
        category_id: b.category_id,
        month: b.month,
        scope: b.scope,
        amount: b.amount,
      })),
      recurring_count: financeRecurring.length,
      recurring: financeRecurring.slice(0, 20).map(r => ({
        id: r.id,
        title: r.title,
        kind: r.kind,
        amount: r.amount,
        cadence: r.cadence,
        starts_on: r.starts_on,
        active: r.active,
        version: r.version,
      })),
      categories: financeCategories.slice(0, 20).map(c => ({
        id: c.id,
        name: c.name,
        budget_version: c.budget_version,
      })),
    },
    activities: {
      want_count: wantItems.length,
      done_count: doneItems.length,
      recent_want: wantItems.slice(0, 30).map(a => ({
        id: a.id,
        title: a.title,
        type: a.type,
        notes_preview: notePlainTextPreview(a.notes || '', 160),
        version: a.version,
      })),
    },
    workouts: {
      total_count: workouts.length,
      items: workouts.slice(0, 25).map(w => ({
        id: w.id,
        title: w.title,
        day_of_week: w.day_of_week,
        version: w.version,
      })),
    },
    flashcards: {
      total_count: flashcards.length,
      items: flashcards.slice(0, 25).map(f => ({
        id: f.id,
        title: f.title,
        version: f.version,
      })),
    },
    code_snippets: {
      total_count: codeSnippets.length,
      items: codeSnippets.slice(0, 25).map(c => ({
        id: c.id,
        title: c.title,
        language: c.language,
        version: c.version,
      })),
    },
  }
}

export async function fetchAiWorkspaceDigest(
  workspaceId: string,
  options: Record<string, unknown> = {},
  client: any = supabase,
): Promise<AiWorkspaceDigest> {
  const { data, error } = await client.rpc('ai_workspace_digest', {
    wid: workspaceId,
    options,
  })
  if (error) {
    if (isMissingSchemaRpcError(error)) {
      return await buildDigestFromTables(workspaceId, client)
    }
    throw error
  }
  return normalizeDigest(data, workspaceId)
}

export async function readAiWorkspaceRecords(
  workspaceId: string,
  targets: Array<Record<string, unknown>>,
  client: any = supabase,
): Promise<Array<Record<string, unknown>>> {
  for (const target of targets || []) {
    assertNotSecureTarget(String(target?.module || ''))
  }
  const { data, error } = await client.rpc('ai_read_records', {
    wid: workspaceId,
    targets,
  })
  if (error) {
    if (isMissingSchemaRpcError(error)) return []
    throw error
  }
  return Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : []
}

function normalizeActionForSqlRpc(action: ProposedAiAction): ProposedAiAction {
  const modRaw = String(action.module || '').trim()
  const opRaw = String(action.operation || '').trim()
  if (!opRaw) throw new Error('AI_ACTION_NOT_SUPPORTED')
  const rawPayload = { ...(action.payload || {}) }

  let mod = modRaw
  let op = opRaw
  const explicitEntity=action.entity
  // Entity-typed actions preserve precise audited contracts. Do not rewrite them
  // into generic transaction/note operations or invent their target/version.
  if ((mod==='finance'&&explicitEntity&&explicitEntity!=='transaction') ||
      ['card','exercise','topic','collection'].includes(explicitEntity||'') ||
      (mod==='activities'&&explicitEntity==='category')) {
    delete rawPayload.write_mode;delete rawPayload.section_heading
    return {...action,payload:rawPayload}
  }
  if (mod === 'todos') {
    mod = 'detailed'
  }
  if (mod === 'quick_notes') {
    if (action.target_id) {
      mod = rawPayload.source_table === 'plans' ? 'plans' : 'quick'
    } else {
      mod = 'plans'
      rawPayload.period = 'timeless'
      rawPayload.period_date = '1970-01-01'
      rawPayload.title = rawPayload.title || rawPayload.text || action.title || 'Hızlı Not'
    }
  }

  const aliases: Record<string, string[]> = {
    detailed: ['save_todo', 'save_note'], plans: ['save_plan', 'save_note'],
    quick: ['save_note'], tasks: ['save_task', 'upsert_task'], calendar: ['save_event'],
    periodic: ['save_task'], code: ['save_snippet'], learning: ['save_topic'],
    flashcards: ['save_deck'], workout: ['save_routine'], activities: ['save_item'],
    finance: ['save_transaction']
  }
  if (aliases[mod]?.includes(op)) {
    op = action.target_id ? 'update' : 'create'
  } else if (op === 'complete') {
    if (!action.target_id) throw new Error('AI_ACTION_TARGET_REQUIRED')
    op = 'update'
    if (mod === 'tasks') rawPayload.status = 'done'
    else if (['plans','quick','detailed'].includes(mod)) rawPayload.completed = true
    else throw new Error('AI_ACTION_NOT_SUPPORTED')
  }

  const creating = ['create','subject.create','item.add','mistake.create'].includes(op)
  if (mod === 'detailed') {
    if (rawPayload.notes && !rawPayload.description) {
      rawPayload.description = rawPayload.notes
    }
    if (!rawPayload.title && !action.target_id) {
      rawPayload.title = action.title || 'AI Notu'
    }
  } else if (mod === 'plans') {
    if (creating || rawPayload.period || rawPayload.scope) {
      const resolvedPeriod = String(rawPayload.period || rawPayload.scope || 'daily')
      if (!['timeless', 'daily', 'weekly', 'monthly', 'yearly'].includes(resolvedPeriod)) throw new Error('AI_ACTION_NOT_SUPPORTED')
      const period = resolvedPeriod as PlanPeriod
      rawPayload.period = period
      if (creating || rawPayload.period_date) {
        rawPayload.period_date = period === 'timeless' ? '1970-01-01' : String(rawPayload.period_date || periodStart(period, new Date()))
      }
    }
    if (!rawPayload.title && creating) rawPayload.title = action.title || 'AI Planı'
  } else if (mod === 'periodic' && creating) {
    rawPayload.frequency = rawPayload.frequency || 'daily'
    rawPayload.category = rawPayload.category || 'habit'
  } else if (mod === 'finance') {
    if (!['create', 'update', 'delete'].includes(op) || rawPayload.entity || rawPayload.position_id || rawPayload.recurring_id || rawPayload.budget_id) throw new Error('AI_ACTION_NOT_SUPPORTED')
    delete rawPayload.write_mode;delete rawPayload.section_heading
    if (creating) {
      if (!rawPayload.title) rawPayload.title = action.title || (rawPayload.kind === 'income' ? 'AI Gelir' : 'AI Gider')
      rawPayload.occurred_on = rawPayload.occurred_on || new Date().toISOString().slice(0, 10)
    }
  } else if (mod === 'activities') {
    if (op === 'create') op = 'item.add'
    else if (op === 'update' || op === 'notes') op = 'item.notes'
  } else if (mod === 'learning') {
    if (op === 'create') op = 'subject.create'
    else if (op === 'update') op = 'subject.update'
  } else if (mod === 'workout' && creating) {
    if (!rawPayload.title) {
      rawPayload.title = action.title || 'AI Antrenman Programı'
    }
    rawPayload.day_of_week = rawPayload.day_of_week || 'Any'
    if (!Array.isArray(rawPayload.exercises)) {
      rawPayload.exercises = []
    }
  } else if (mod === 'calendar' && creating) {
    if (!rawPayload.title) {
      rawPayload.title = action.title || 'Takvim Etkinliği'
    }
    if (!rawPayload.starts_at) {
      const start = new Date()
      start.setMinutes(0, 0, 0)
      rawPayload.starts_at = start.toISOString()
      rawPayload.ends_at = new Date(start.getTime() + 60 * 60000).toISOString()
    } else if (!rawPayload.ends_at) {
      const start = new Date(String(rawPayload.starts_at))
      rawPayload.ends_at = new Date(start.getTime() + 60 * 60000).toISOString()
    }
    rawPayload.timezone =
      rawPayload.timezone ||
      (typeof Intl !== 'undefined' && Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC')
  } else if (mod === 'flashcards' && creating) {
    if (!rawPayload.title) {
      rawPayload.title = action.title || 'AI Çalışma Destesi'
    }
    rawPayload.color = rawPayload.color || '#6366f1'
  }

  return {
    ...action,
    module: mod,
    operation: op,
    payload: rawPayload,
  }
}

export async function executeAiActions(
  workspaceId: string,
  actions: ProposedAiAction[],
  meta: Record<string, unknown> = {},
  client: any = supabase,
): Promise<{
  run_id: string
  status: string
  applied_count: number
  applied_changes: Array<Record<string, unknown>>
}> {
  for (const action of actions || []) {
    assertNotSecureTarget(action.module)
  }

  const normalizedActions = (actions || []).map(normalizeActionForSqlRpc)
  const normalizedMeta = {
    ...meta,
    prompt: meta.prompt || meta.prompt_summary || '',
    request_id: meta.request_id || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID() : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
  }

  const { data, error } = await client.rpc('ai_execute_actions', {
    wid: workspaceId,
    actions: normalizedActions,
    meta: normalizedMeta,
  })
  if (error) throw error
  if (!data?.run_id || data.status !== 'applied') throw new Error('AI_EXECUTION_NOT_CONFIRMED')
  return {
    run_id: data.run_id,
    status: data.status,
    applied_count: Number(data?.applied_count ?? normalizedActions.length),
    applied_changes: Array.isArray(data?.applied_changes)
      ? data.applied_changes
      : Array.isArray(data?.results)
        ? data.results
        : [],
  }
}

export async function undoAiActionRun(
  workspaceId: string,
  runId: string,
  client: any = supabase,
): Promise<{
  run_id: string
  status: string
  restored_count: number
}> {
  if (String(runId).startsWith('local-')) throw new Error('AI_UNDO_UNSUPPORTED_LEGACY')
  const { data, error } = await client.rpc('ai_undo_action_run', {
    wid: workspaceId,
    run_id: runId,
  })
  if (error) throw error
  if (data?.status !== 'undone' || !data?.run_id) throw new Error('AI_UNDO_NOT_CONFIRMED')
  return data
}

export async function fetchAiActionHistory(
  workspaceId: string,
  limit = 20,
  client: any = supabase,
): Promise<AiActionRunRecord[]> {
  clearLegacyAiLocalData()
  const { data, error } = await client.rpc('ai_action_history', {
    wid: workspaceId,
    lim: limit,
  })
  if (error) {
    throw error
  }
  const serverRows: AiActionRunRecord[] = Array.isArray(data)
    ? data.map((row: any) => ({
        id: String(row.id),
        provider: String(row.provider || 'local'),
        model: String(row.model || ''),
        mode: String(row.mode || row.write_mode || 'ask_before_write'),
        status: (row.status || 'applied') as 'applied' | 'undone' | 'failed',
        prompt_summary: String(row.prompt_summary || row.prompt || 'AI Veri Girişi'),
        target_modules: Array.isArray(row.target_modules)
          ? row.target_modules
          : Array.isArray(row.actions)
            ? row.actions.map((a: any) => String(a?.module || '')).filter(Boolean)
            : [],
        applied_changes: Array.isArray(row.applied_changes)
          ? row.applied_changes
          : Array.isArray(row.after_snapshots)
            ? row.after_snapshots
            : [],
        created_at: String(row.created_at || new Date().toISOString()),
        undone_at: row.undone_at || null,
      }))
    : []

  return serverRows.slice(0, limit)
}

export interface AiWorkspacePreferences {
  report_destination: 'auto' | 'detailed'
  answer_style: 'auto' | 'concise' | 'detailed'
}
export const defaultAiWorkspacePreferences = ():AiWorkspacePreferences => ({report_destination:'auto',answer_style:'auto'})
function safeWorkspacePreferences(raw:any):AiWorkspacePreferences {
  return {report_destination:raw?.report_destination==='detailed'?'detailed':'auto',answer_style:raw?.answer_style==='concise'||raw?.answer_style==='detailed'?raw.answer_style:'auto'}
}
export async function fetchAiWorkspacePreferences(wid:string,client:any=supabase):Promise<AiWorkspacePreferences> {
  const {data,error}=await client.rpc('ai_workspace_access',{wid})
  if(error)throw Error(String(error.message||'AI_PREFERENCES_UNAVAILABLE'))
  return safeWorkspacePreferences(data?.preferences)
}
export async function saveAiWorkspacePreferences(wid:string,prefs:AiWorkspacePreferences,client:any=supabase):Promise<AiWorkspacePreferences> {
  const {data,error}=await client.rpc('ai_set_workspace_preferences',{wid,...prefs})
  if(error)throw Error(String(error.message||'AI_PREFERENCES_UNAVAILABLE'))
  return safeWorkspacePreferences(data)
}
export function aiHistoryScopeKey(scope?:AiPromptScope|null):string {
  if(!scope)return 'global'
  if(scope.module)return (scope.module==='todos'?'detailed':scope.module)+':'+(scope.view||'')
  return (scope.path?.[0]||'')+':'
}

export async function invokeAiAssistant(
  request: AiAssistantRequest,
  client: any = supabase,
): Promise<AiAssistantResponse> {
  if (request.prompt && isSecureVaultPrompt(request.prompt)) {
    throw new Error('AI_SECURE_MODULE_FORBIDDEN')
  }
  for (const target of request.targets || []) {
    assertNotSecureTarget(target.module)
  }
  for (const action of request.actions || []) {
    assertNotSecureTarget(action.module)
  }
  if (request.note_context?.module) {
    assertNotSecureTarget(request.note_context.module)
  }

  const resolvedTimezone =
    request.timezone ||
    (typeof Intl !== 'undefined' && Intl.DateTimeFormat
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC')
  const generatedRequestId =
    request.request_id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)

  const edgePayload: AiAssistantRequest = {
    ...request,
    timezone: resolvedTimezone,
    locale: request.locale || 'tr',
    request_id: generatedRequestId,
    auto_execute: request.mode === 'write' && (request.auto_execute ?? request.write_mode === 'auto_apply'),
  }

  // Try Edge Function first when available
  if (client?.functions && typeof client.functions.invoke === 'function') {
    try {
      const { data, error } = await client.functions.invoke('ai-assistant', {
        body: edgePayload,
      })
      if (!error && data && typeof data === 'object' && data.ok !== false && !data.error) {
        const response = data as AiAssistantResponse
        if (!['chat', 'write', 'plan_actions'].includes(request.mode) || response.applied_run) {
          return { ...response, proposed_actions: [], clarification: null }
        }
        return response
      }
      let errBody: Record<string, unknown> | null =
        data && typeof data === 'object' ? (data as Record<string, unknown>) : null
      if (!errBody && error?.context && typeof error.context.json === 'function') {
        errBody = await error.context.json().catch(() => null)
      }
      const errCode = String(errBody?.error || error?.message || '')
      if (errCode.includes('AI_SECURE_MODULE_FORBIDDEN')) {
        throw new Error('AI_SECURE_MODULE_FORBIDDEN')
      }
      throw new Error(errCode || 'AI_SERVICE_UNAVAILABLE')
    } catch (err: any) {
      // An ambiguous/failed server response is never permission to retry through a different mutation route.
      throw new Error(String(err?.message || 'AI_SERVICE_UNAVAILABLE'))
    }
  }

  clearLegacyAiLocalData()
  const defaults = defaultAiSettings()
  const model = request.model || defaults.model
  const writeMode: AiWriteMode = 'ask_before_write'

  // A keyless/local synthesis is informational only. Do not turn keyword
  // guesses into actionable proposals or clarification buttons. Note
  // transformations still return editable text without writing anything.
  if (request.mode === 'transform_note' && request.note_context) {
    const ctx = request.note_context
    const targetFormat = ctx.target_format || 'html'
    const transformed = transformNoteLocally(ctx.text, ctx.instruction, targetFormat, request.prompt || '')
    return {
      ok: true, provider: 'local', model, write_mode: writeMode,
      reply: transformed.reply, insights: [], recommendations: [], proposed_actions: [],
      transformed_text: applyNoteWriteMode(ctx.text, transformed.transformed_text, ctx.write_mode || 'replace', targetFormat, ctx.section_heading),
      transformed_markdown: transformed.transformed_markdown,
    }
  }
  if (request.scope?.module) assertNotSecureTarget(request.scope.module)
  const digest = await fetchAiWorkspaceDigest(request.workspace_id, {}, client)
  const synthesis = synthesizeWorkspaceAnalysis(digest, '', request.scope)
  return {
    ok: true, provider: 'local', model, write_mode: writeMode,
    reply: (request.locale === 'en' ? 'The AI model is unavailable. This is a local workspace summary; no actions were proposed.\n\n'
      : 'AI modeli bağlı değil. Bu yalnızca yerel çalışma alanı özetidir; herhangi bir işlem önerilmedi.\n\n') + synthesis.reply,
    insights: synthesis.insights, recommendations: synthesis.recommendations.map(({ suggested_action: _suggested, ...rest }) => rest),
    proposed_actions: [], clarification: null, intent: null,
    applied_run: null, digest,
  }
}

// ---------------------------------------------------------------------------
// Hierarchical "/" scope mentions (Section › Module › View)
// ---------------------------------------------------------------------------

export interface AiScopeNode {
  id: string
  label: string
  icon?: string
  description?: string
  module?: string
  view?: string
  aliases?: string[]
  disabled?: boolean
  disabledReason?: string
  children?: AiScopeNode[]
}

export interface AiPromptScope {
  /** Node ids from the root to the selected node, e.g. ['notes','plans','yearly'] */
  path: string[]
  /** Human readable labels for the same path, e.g. ['Notlar','Planlar','Yıllık'] */
  labels: string[]
  /** Deepest selected module (aiClient module id), e.g. 'plans' */
  module?: string
  /** Deepest selected view/sub-tab, e.g. 'yearly' */
  view?: string
}

const planViews: AiScopeNode[] = [
  { id: 'timeless', label: 'Hızlı Not', icon: 'Zap', module: 'plans', view: 'timeless', aliases: ['hizli', 'quick', 'not'] },
  { id: 'daily', label: 'Günlük', icon: 'Sun', module: 'plans', view: 'daily', aliases: ['gunluk', 'daily', 'bugün'] },
  { id: 'weekly', label: 'Haftalık', icon: 'CalendarRange', module: 'plans', view: 'weekly', aliases: ['haftalik', 'weekly'] },
  { id: 'monthly', label: 'Aylık', icon: 'CalendarDays', module: 'plans', view: 'monthly', aliases: ['aylik', 'monthly'] },
  { id: 'yearly', label: 'Yıllık', icon: 'CalendarClock', module: 'plans', view: 'yearly', aliases: ['yillik', 'yearly'] },
]

export const AI_SCOPE_TREE: AiScopeNode[] = [
  {
    id: 'notes',
    label: 'Notlar',
    icon: 'NotebookPen',
    description: 'Planlar, detaylı notlar ve kod kütüphanesi',
    aliases: ['notes', 'not'],
    children: [
      { id: 'plans', label: 'Planlar', icon: 'ListChecks', module: 'plans', description: 'Hızlı not, günlük, haftalık, aylık, yıllık', aliases: ['plan'], children: planViews },
      { id: 'detailed', label: 'Detaylı Notlar', icon: 'FileText', module: 'todos', description: 'Zengin metinli notlar', aliases: ['detayli', 'todos'] },
      { id: 'code', label: 'Kod Kütüphanesi', icon: 'Code2', module: 'code', description: 'Kod parçacıkları', aliases: ['kod', 'snippet', 'code'] },
      { id: 'secure', label: 'Güvenli Kasa', icon: 'ShieldCheck', disabled: true, disabledReason: 'Uçtan uca şifreli; AI erişimine kapalı', aliases: ['kasa', 'secure'] },
    ],
  },
  {
    id: 'planning',
    label: 'Takvim',
    icon: 'CalendarDays',
    description: 'Görevler, takvim blokları ve periyodik rutinler',
    aliases: ['planning', 'calendar', 'gorev'],
    children: [
      {
        id: 'tasks',
        label: 'Görevler',
        icon: 'ListTodo',
        module: 'tasks',
        description: 'Liste, pano ve takvim görünümleri',
        aliases: ['gorev', 'task'],
        children: [
          { id: 'list', label: 'Liste', icon: 'List', module: 'tasks', view: 'list' },
          { id: 'board', label: 'Pano', icon: 'Columns3', module: 'tasks', view: 'board', aliases: ['kanban'] },
          { id: 'calendar', label: 'Takvim', icon: 'CalendarClock', module: 'calendar', view: 'calendar', aliases: ['etkinlik', 'randevu'] },
        ],
      },
      { id: 'periodic', label: 'Periyodik Rutinler', icon: 'Repeat2', module: 'periodic', description: 'Tekrarlayan rutinler', aliases: ['rutin', 'periyodik'] },
    ],
  },
  {
    id: 'learning',
    label: 'Öğrenme',
    icon: 'BookOpen',
    description: 'Öğrenme takipçisi ve bilgi kartları',
    aliases: ['ogrenme', 'learning'],
    children: [
      {
        id: 'learning',
        label: 'Öğrenme Takipçisi',
        icon: 'GraduationCap',
        module: 'learning',
        description: 'Konular / müfredat ve hata notları',
        aliases: ['takipci', 'mufredat'],
        children: [
          { id: 'topics', label: 'Konular', icon: 'BookOpen', module: 'learning', view: 'topics', aliases: ['mufredat', 'konu'] },
          { id: 'mistakes', label: 'Hata Notları', icon: 'NotebookPen', module: 'learning', view: 'mistakes', aliases: ['hata', 'mistake'] },
        ],
      },
      { id: 'flashcards', label: 'Bilgi Kartları', icon: 'Layers', module: 'flashcards', description: 'Çalışma kartı desteleri', aliases: ['kart', 'flashcard'] },
    ],
  },
  {
    id: 'life',
    label: 'Yaşam',
    icon: 'Heart',
    description: 'Antrenman ve kişisel listeler',
    aliases: ['life', 'yasam'],
    children: [
      { id: 'workout', label: 'Antrenman Takipçisi', icon: 'Dumbbell', module: 'workout', description: 'Antrenman programları', aliases: ['antrenman', 'spor', 'workout'] },
      { id: 'activities', label: 'Listelerim', icon: 'Clapperboard', module: 'activities', description: 'Film, dizi, kitap, mekan', aliases: ['liste', 'film', 'kitap'] },
    ],
  },
  {
    id: 'finance',
    label: 'Finans',
    icon: 'Wallet',
    description: 'Gelir/gider, pozisyon, bütçe ve tekrarlayan işlemler',
    aliases: ['finance', 'para'],
    children: [
      { id: 'transaction', label: 'Gelir / Gider', icon: 'ArrowLeftRight', module: 'finance', view: 'transaction', aliases: ['islem', 'harcama', 'gelir', 'gider'] },
      { id: 'position', label: 'Pozisyonlar', icon: 'TrendingUp', module: 'finance', view: 'position', aliases: ['portfoy', 'hisse', 'kripto'] },
      { id: 'budget', label: 'Bütçe Limitleri', icon: 'PiggyBank', module: 'finance', view: 'budget', aliases: ['butce', 'limit'] },
      { id: 'recurring', label: 'Tekrarlayan İşlemler', icon: 'Repeat', module: 'finance', view: 'recurring', aliases: ['abonelik', 'tekrarlayan'] },
    ],
  },
]

function foldScopeText(value: string): string {
  return String(value || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim()
}

/** Children offered after the next "/" for the current selection (roots when nothing is selected). */
export function getScopeChildren(path: AiScopeNode[]): AiScopeNode[] {
  if (!path.length) return AI_SCOPE_TREE
  return path[path.length - 1].children || []
}

/** Resolves a list of node ids to nodes, stopping at the first unknown id. */
export function resolveScopePath(ids: string[]): AiScopeNode[] {
  const out: AiScopeNode[] = []
  let level = AI_SCOPE_TREE
  for (const id of ids) {
    const node = level.find(n => n.id === id)
    if (!node) break
    out.push(node)
    level = node.children || []
  }
  return out
}

/** Filters options by label/alias using Turkish-insensitive prefix + substring matching. */
export function filterScopeOptions(options: AiScopeNode[], query: string): AiScopeNode[] {
  const q = foldScopeText(query)
  if (!q) return options
  const scored = options
    .map(node => {
      const haystack = [node.label, node.id, ...(node.aliases || [])].map(foldScopeText)
      const score = haystack.some(h => h.startsWith(q)) ? 2 : haystack.some(h => h.includes(q)) ? 1 : 0
      return { node, score }
    })
    .filter(item => item.score > 0)
  return scored.sort((a, b) => b.score - a.score).map(item => item.node)
}

/** Builds the structured scope sent with a prompt from the selected chip path. */
export function buildPromptScope(path: AiScopeNode[]): AiPromptScope | null {
  const usable = path.filter(n => !n.disabled)
  if (!usable.length) return null
  let module: string | undefined
  let view: string | undefined
  for (const node of usable) {
    if (node.module) module = node.module
    if (node.view) view = node.view
  }
  return { path: usable.map(n => n.id), labels: usable.map(n => n.label), module, view }
}

/** Section-only scopes (e.g. "Notlar") restrict the module family without forcing one module. */
function scopeModuleFamily(scope: AiPromptScope): string[] {
  if (scope.module) {
    if (scope.module === 'plans') return ['plans', 'quick_notes', 'quick']
    if (scope.module === 'tasks') return scope.view === 'calendar' ? ['calendar', 'tasks'] : ['tasks', 'calendar']
    if (scope.module === 'calendar') return ['calendar', 'tasks']
    if (scope.module === 'todos') return ['todos', 'detailed']
    return [scope.module]
  }
  const root = AI_SCOPE_TREE.find(n => n.id === scope.path[0])
  const family = new Set<string>()
  const walk = (node: AiScopeNode) => {
    if (node.module && !node.disabled) family.add(node.module)
    for (const child of node.children || []) walk(child)
  }
  if (root) walk(root)
  if (family.has('plans')) {
    family.add('quick_notes')
    family.add('quick')
  }
  if (family.has('todos')) family.add('detailed')
  return Array.from(family)
}

const SCOPE_HINTS: Record<string, string> = {
  'plans:timeless': 'hızlı nota',
  'plans:daily': 'günlük plana',
  'plans:weekly': 'haftalık plana',
  'plans:monthly': 'aylık plana',
  'plans:yearly': 'yıllık plana',
  plans: 'günlük plana',
  todos: 'detaylı notlara',
  code: 'kod parçacığı olarak',
  'tasks:list': 'görevlere',
  'tasks:board': 'görevlere',
  tasks: 'görevlere',
  'calendar:calendar': 'takvime',
  calendar: 'takvime',
  periodic: 'periyodik rutinlere',
  'learning:topics': 'öğrenme konusu olarak',
  'learning:mistakes': 'hata notu olarak',
  learning: 'öğrenme konusu olarak',
  flashcards: 'bilgi kartlarına',
  workout: 'antrenman takipçisine',
  activities: 'listelerime',
  'finance:transaction': 'finans işlemi olarak',
  'finance:position': 'portföye pozisyon olarak',
  'finance:budget': 'bütçe limiti olarak',
  'finance:recurring': 'tekrarlayan işlem olarak',
  finance: 'finans işlemi olarak',
}

export function scopeHintFor(scope: AiPromptScope | null | undefined): string {
  if (!scope?.module) return ''
  return SCOPE_HINTS[`${scope.module}:${scope.view || ''}`] || SCOPE_HINTS[scope.module] || ''
}

const SCOPE_ANALYTIC_RE = /(analiz|incele|özetle|karşılaştır|raporla|nedir|neler|kaç\s|hangi|listele|göster|\?)/iu
const SCOPE_ACTION_VERB_RE =
  /(ekle|oluştur|yaz|kaydet|gir|hazırla|planla|ayarla|güncelle|değiştir|düzenle|düzelt|sil|kaldır|tamamla|bitir|başlat|durdur|sıfırla)/iu

/**
 * Rewrites a scoped prompt into the canonical phrase the deterministic parser understands,
 * e.g. scope Notlar › Planlar › Yıllık + "selçuk" → "yıllık plana selçuk ekle".
 */
export function applyPromptScope(prompt: string, scope: AiPromptScope | null | undefined): string {
  const text = String(prompt || '').trim()
  if (!scope || !text) return text
  const hint = scopeHintFor(scope)
  if (!hint) return text
  const needsVerb = !SCOPE_ACTION_VERB_RE.test(text) && !SCOPE_ANALYTIC_RE.test(text)
  return `${hint} ${text}${needsVerb ? ' ekle' : ''}`.trim()
}

/** Directive line given to LLM providers so they operate only inside the selected directory. */
export function scopeDirectiveFor(scope: AiPromptScope | null | undefined): string {
  if (!scope) return ''
  const parts = [`module=${scope.module || scopeModuleFamily(scope).join('|')}`]
  if (scope.view) parts.push(`view=${scope.view}`)
  if (scope.module === 'plans' && scope.view) {
    parts.push(`period=${scope.view}`, `period_date=${periodStart(scope.view as PlanPeriod, new Date())}`)
  }
  return `[Hedef Dizin: ${scope.labels.join(' › ')} | ${parts.join(' | ')}] Yalnızca bu dizinde okuma/yazma yap; başka modüle kayıt önerme.`
}

/** Keeps only actions inside the scope and forces sub-tab specific fields (plan period, finance entity ...). */
export function enforceScopeOnActions(
  actions: ProposedAiAction[],
  scope: AiPromptScope | null | undefined,
  originalPrompt = '',
): ProposedAiAction[] {
  if (!scope) return actions
  const family = scopeModuleFamily(scope)
  const inScope = actions.filter(a => family.includes(String(a.module || '')))
  const result = inScope.map(action => {
    const payload = { ...(action.payload || {}) }
    let module = action.module
    if (scope.module === 'plans' && scope.view && !action.target_id) {
      const period = scope.view as PlanPeriod
      payload.period = period
      payload.period_date = periodStart(period, new Date())
      payload.scope = period === 'weekly' ? 'weekly' : 'daily'
      if (period !== 'timeless' && module === 'quick_notes') {
        module = 'plans'
        payload.title = payload.title || payload.text || action.title
      }
    }
    return { ...action, module, payload }
  })
  if (result.length > 0 || actions.length > 0) return result
  // Nothing produced: build a minimal scoped write for plan/note style directories.
  const text = String(originalPrompt || '').trim()
  if (!text || SCOPE_ANALYTIC_RE.test(text) || /(güncelle|değiştir|düzenle|sil|kaldır|tamamla)/iu.test(text)) return []
  const quoted = extractQuotedSegments(text)[0]
  const title = (quoted || cleanTurkishNoteTitle(text, 'AI Kaydı')).trim()
  if (scope.module === 'plans') {
    const period = (scope.view || 'daily') as PlanPeriod
    return [
      {
        module: 'plans',
        operation: 'save_plan',
        write_mode: 'append',
        title,
        summary: `${scope.labels.join(' › ')} alanına yeni kayıt: "${title}"`,
        payload: { title, period, period_date: periodStart(period, new Date()), notes: title },
      },
    ]
  }
  if (scope.module === 'todos') {
    return [
      {
        module: 'todos',
        operation: 'save_todo',
        write_mode: 'append',
        title,
        summary: `${scope.labels.join(' › ')} alanına yeni not: "${title}"`,
        payload: { title, priority: 'medium', description: structuredMarkdownToSafeHtml(text), notes: structuredMarkdownToSafeHtml(text) },
      },
    ]
  }
  return []
}
