import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useUIStore } from '@/stores/ui'
import {
  defaultAiSettings,
  defaultAiWorkspacePreferences,
  fetchAiWorkspacePreferences,
  saveAiWorkspacePreferences,
  aiHistoryScopeKey,
  type AiWorkspacePreferences,
  clearLegacyAiLocalData,
  fetchAiSettings,
  saveAiSettings,
  fetchAiWorkspaceDigest,
  fetchAiActionHistory,
  executeAiActions,
  undoAiActionRun,
  invokeAiAssistant,
  synthesizeWorkspaceAnalysis,
  type AiProviderId,
  type AiWriteMode,
  type AiNoteWriteMode,
  type AiTransformInstruction,
  type AiSettingsState,
  type AiWorkspaceDigest,
  type AiInsightItem,
  type AiRecommendationItem,
  type ProposedAiAction,
  type AiActionRunRecord,
  type AiPromptScope,
  type AiClarificationPrompt,
  type AiConversationTurn,
  type AiAssistantResponse,
} from '@/features/ai/lib/aiClient'

export interface AiChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  scopeLabels?: string[]
  scopeKey?: string
  contextSafe?: boolean
  actions?: ProposedAiAction[]
  clarification?: AiClarificationPrompt | null
  appliedRunId?: string | null
  workflow?: AiAssistantResponse['workflow']
}

export const useAiAssistantStore = defineStore('aiAssistant', () => {
  const isOpen = ref(false)
  const activeTab = ref<'chat' | 'insights' | 'history' | 'settings'>('chat')
  const busy = ref(false)
  const error = ref('')

  const settings = ref<AiSettingsState>(defaultAiSettings())
  const preferences = ref<AiWorkspacePreferences>(defaultAiWorkspacePreferences())
  const preferencesLoaded=ref(false)
  const preferencesBusy=ref(false)
  const digest = ref<AiWorkspaceDigest | null>(null)
  const insights = ref<AiInsightItem[]>([])
  const recommendations = ref<AiRecommendationItem[]>([])
  const messages = ref<AiChatMessage[]>([])
  const conversationId = ref<string>('')
  const pendingActions = ref<ProposedAiAction[]>([])
  const actionHistory = ref<AiActionRunRecord[]>([])
  const lastTransformResult = ref<{ text: string; markdown: string; reply: string } | null>(null)

  const hasActiveProviderKey = computed(() =>
    Boolean(settings.value.configured_providers?.[settings.value.provider]),
  )

  let generation = 0
  let pendingOrigin = ''
  let pendingRequestId = ''
  const clarificationOrigins = new Map<string, string>()
  // Transcript is session-only. Keep same-account workspace history in memory;
  // old browser caches may hold sensitive tool-derived text, so retire them.
  const conversations=new Map<string,{conversationId:string;messages:AiChatMessage[]}>()
  try {
    const storage = globalThis.localStorage
    for (const key of Object.keys(storage || {})) {
      if (key.startsWith('pomodolist_ai_chat_v1:')||key.startsWith('pomodolist_ai_chat_v2:')) storage.removeItem(key)
    }
  } catch { /* storage disabled */ }
  clearLegacyAiLocalData()

  function newId(prefix: string): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`
    }
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  }

  function activeWorkspaceId(): string {
    return useWorkspacesStore().activeId || ''
  }
  function sessionKey(): string {
    const ws = useWorkspacesStore()
    return ws.sessionKey || ws.activeId || ''
  }
  function historyKey(): string {
    const ws = useWorkspacesStore()
    return ws.userId && ws.activeId ? `${ws.userId}:${ws.activeId}` : ''
  }
  function origin(): string {
    return `${sessionKey()}:${generation}:${conversationId.value}`
  }
  function persistWorkspaceSession(key: string) {
    if (!key) return
    // Store only user-authored turns and plain conversational answers across
    // workspace switches. Retrieved record text and approval previews expire.
    conversations.set(key,{conversationId:conversationId.value,messages:messages.value.slice(-40)
      .filter(m=>m.role==='user'||m.contextSafe===true)
      .map(({id,role,content,createdAt,scopeLabels,scopeKey,contextSafe})=>({id,role,content,createdAt,scopeLabels,scopeKey,contextSafe}))})
    while(conversations.size>12)conversations.delete(conversations.keys().next().value!)
  }
  function restoreWorkspaceSession(key: string) {
    pendingActions.value = []
    pendingOrigin = ''
    pendingRequestId = ''
    clarificationOrigins.clear()
    error.value = ''
    conversationId.value = newId('conv')
    messages.value = []
    const saved=conversations.get(key)
    if(saved){conversationId.value=saved.conversationId;messages.value=saved.messages.map(m=>({...m}))}
  }
  function newConversation() {
    generation += 1
    busy.value = false
    conversations.delete(historyKey())
    restoreWorkspaceSession('')
  }

  let previousHistoryKey=''
  let previousUser=''
  watch(sessionKey, () => {
    const nextKey=historyKey()
    const nextUser=useWorkspacesStore().userId||''
    if(previousUser!==nextUser)conversations.clear()
    else if(previousHistoryKey&&previousHistoryKey!==nextKey)persistWorkspaceSession(previousHistoryKey)
    else if(previousHistoryKey===nextKey)conversations.delete(nextKey) // changed bindings/revision
    generation += 1
    busy.value = false
    preferencesBusy.value=false
    preferencesLoaded.value=false
    preferences.value=defaultAiWorkspacePreferences()
    digest.value = null
    insights.value = []
    recommendations.value = []
    actionHistory.value = []
    lastTransformResult.value = null
    previousHistoryKey=nextKey
    previousUser=nextUser
    restoreWorkspaceSession(nextKey)
    if(isOpen.value&&activeTab.value==='settings')void loadPreferences()
  }, { immediate: true, flush: 'sync' })

  function requiresIndividualApproval(action: ProposedAiAction): boolean {
    return ['finance','calendar'].includes(String(action.module)) ||
      (action.module==='workout'&&action.operation==='create') ||
      ['card','exercise','topic','collection'].includes(action.entity||'') ||
      (action.module==='activities'&&action.entity==='category') ||
      /(?:^|\.)(delete|remove|archive|move|purge|restore)(?:$|\.)/.test(String(action.operation))
  }
  const canApproveAll = computed(() => pendingActions.value.length > 1 &&
    !pendingActions.value.some(requiresIndividualApproval))
  function queueActions(actions: ProposedAiAction[]) {
    pendingActions.value = [...actions]
    pendingOrigin = origin()
    pendingRequestId = newId('ai-request')
  }
  async function open(tab: 'chat' | 'insights' | 'history' | 'settings' = 'chat') {
    activeTab.value = tab
    isOpen.value = true
    error.value = ''
    const wid = activeWorkspaceId()
    if (wid && !conversationId.value) {
      restoreWorkspaceSession(historyKey())
    }
    await Promise.allSettled([loadSettings(), ...(tab==='insights'?[refreshWorkspaceAnalysis()]:[]), ...(tab==='settings'?[loadPreferences()]:[]), ...(tab==='history'?[loadHistory()]:[])])
  }

  watch(activeTab, tab => {
    if(!isOpen.value)return
    if(tab==='insights')void refreshWorkspaceAnalysis()
    if(tab==='history')void loadHistory()
    if(tab==='settings')void loadPreferences()
  })
  async function loadPreferences() {
    const wid=activeWorkspaceId(),requestedOrigin=sessionKey()
    if(!wid||preferencesBusy.value)return
    preferencesBusy.value=true
    try {
      const value=await fetchAiWorkspacePreferences(wid)
      if(sessionKey()===requestedOrigin){preferences.value=value;preferencesLoaded.value=true}
    }catch{if(sessionKey()===requestedOrigin)preferencesLoaded.value=false}
    finally{if(sessionKey()===requestedOrigin)preferencesBusy.value=false}
  }
  async function updatePreferences(payload:AiWorkspacePreferences) {
    const wid=activeWorkspaceId(),requestedOrigin=sessionKey()
    if(!wid||preferencesBusy.value||!preferencesLoaded.value)return
    preferencesBusy.value=true
    try {
      const value=await saveAiWorkspacePreferences(wid,payload)
      if(sessionKey()===requestedOrigin){preferences.value=value;useUIStore().addToast('AI tercihleri kaydedildi.','success')}
    }catch(err:any){if(sessionKey()===requestedOrigin)error.value=String(err.message||'AI tercihleri kaydedilemedi.')}
    finally{if(sessionKey()===requestedOrigin)preferencesBusy.value=false}
  }
  function close() {
    isOpen.value = false
  }

  async function loadSettings() {
    try {
      const session = sessionKey()
      const value = await fetchAiSettings()
      if (session === sessionKey()) settings.value = value
    } catch {
      // Keep default settings if RPC isn't reachable yet
    }
  }

  async function updateSettings(payload: {
    provider: AiProviderId
    model: string
    write_mode: AiWriteMode
    api_key?: string | null
    clear_key?: boolean
  }) {
    busy.value = true
    error.value = ''
    try {
      const session = sessionKey()
      const value = await saveAiSettings(payload)
      if (session !== sessionKey()) return value
      settings.value = value
      const ui = useUIStore()
      ui.addToast('AI ayarları kaydedildi.', 'success')
      return settings.value
    } catch (err: any) {
      error.value = String(err?.message || 'AI ayarları kaydedilemedi.')
      throw err
    } finally {
      busy.value = false
    }
  }

  async function refreshWorkspaceAnalysis() {
    const wid = activeWorkspaceId()
    if (!wid) return null
    try {
      const requestedOrigin = origin()
      const data = await fetchAiWorkspaceDigest(wid)
      if (origin() !== requestedOrigin) return null
      digest.value = data
      const synthesis = synthesizeWorkspaceAnalysis(data, '')
      insights.value = synthesis.insights
      recommendations.value = synthesis.recommendations.map(({ suggested_action: _suggested, ...rest }) => rest)
      return data
    } catch (err: any) {
      error.value = String(err?.message || 'Çalışma alanı analizi alınamadı.')
      return null
    }
  }

  async function invalidateWorkspaceAnalysis() {
    digest.value = null
    insights.value = []
    recommendations.value = []
    if (isOpen.value && activeTab.value === 'insights') await refreshWorkspaceAnalysis()
  }

  async function refreshAffectedModuleStores(modules: string[]) {
    const targets = new Set(modules.map(m => String(m || '').toLowerCase()).filter(Boolean))
    const tasks: Array<Promise<unknown>> = []

    if (targets.has('plans') || targets.has('quick') || targets.has('quick_notes')) {
      tasks.push(import('@/features/plans/stores/plans').then(m => m.usePlansStore().load()))
    }
    if (targets.has('tasks') || targets.has('calendar')) {
      tasks.push(
        import('@/features/tasks/stores/tasks').then(async m => {
          const store = m.useTasksStore()
          await Promise.allSettled([store.load(), store.loadCalendar()])
        }),
      )
    }
    if (targets.has('todos') || targets.has('detailed')) {
      tasks.push(
        import('@/features/todos/stores/todo').then(async m => {
          const store = m.useTodoStore()
          await Promise.allSettled([store.fetchCategories(), store.fetchTodos()])
        }),
      )
    }
    if (targets.has('code')) {
      tasks.push(import('@/features/todos/stores/todo').then(m => m.useTodoStore().fetchCodeSnippets()))
    }
    if (targets.has('periodic')) {
      tasks.push(import('@/features/PeriodicTasks/stores/periodicTasks').then(m => m.usePeriodicTasksStore().loadTasks()))
    }
    if (targets.has('learning')) {
      tasks.push(
        import('@/features/learning/stores/learning').then(async m => {
          const store = m.useLearningStore()
          await Promise.allSettled([store.fetchSubjects(), store.fetchMistakes()])
        }),
      )
    }
    if (targets.has('flashcards')) {
      tasks.push(import('@/features/flashcards/stores/flashcards').then(m => m.useFlashcardStore().fetchDecks()))
    }
    if (targets.has('workout')) {
      tasks.push(import('@/features/workout/stores/workout').then(m => m.useWorkoutStore().fetchRoutines()))
    }
    if (targets.has('activities')) {
      tasks.push(import('@/features/activity_lists/stores/activityLists').then(m => m.useActivityListsStore().loadItems()))
    }
    if (targets.has('finance')) {
      tasks.push(import('@/features/finance/stores/finance').then(m => m.useFinanceStore().load()))
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks)
    }
  }

  async function loadHistory() {
    const wid = activeWorkspaceId()
    if (!wid) return []
    try {
      const requestedOrigin = origin()
      const rows = await fetchAiActionHistory(wid, 25)
      if (origin() !== requestedOrigin) return []
      actionHistory.value = rows
      return rows
    } catch {
      return []
    }
  }

  async function sendPrompt(
    promptText: string,
    mode: 'chat' | 'analyze' | 'recommend' | 'write' = 'chat',
    scope?: AiPromptScope | null,
  ) {
    const cleanPrompt = String(promptText || '').trim()
    if ((!cleanPrompt && mode === 'chat') || busy.value) return null
    const wid = activeWorkspaceId()
    if (!wid) {
      error.value = 'Aktif çalışma alanı bulunamadı.'
      return null
    }

    busy.value = true
    error.value = ''

    const requestedOrigin = origin()
    queueActions([])
    clarificationOrigins.clear()

    const selectedScopeKey=aiHistoryScopeKey(scope)
    let contextBudget=6000
    const conversationHistory: AiConversationTurn[] = []
    for(const m of messages.value.slice(-8).reverse()){
      if(m.scopeKey!==selectedScopeKey||(m.role==='assistant'&&m.contextSafe!==true))continue
      const content=m.content.slice(0,Math.min(contextBudget,1500))
      if(!content)continue
      conversationHistory.unshift({role:m.role,content,scope_key:selectedScopeKey,context_safe:m.contextSafe===true})
      contextBudget-=content.length
      if(contextBudget<=0)break
    }

    if (cleanPrompt) {
      messages.value.push({
        id: `user-${Date.now()}`,
        role: 'user',
        content: cleanPrompt,
        createdAt: new Date().toISOString(),
        scopeLabels: scope?.labels?.length ? [...scope.labels] : undefined,
        scopeKey: selectedScopeKey,
      })
    }

    try {
      const response = await invokeAiAssistant({
        workspace_id: wid,
        mode,
        prompt: cleanPrompt,
        scope: scope || undefined,
        history: conversationHistory,
        conversation_id:conversationId.value,
        history_context:{version:1,user_id:useWorkspacesStore().userId||'',workspace_id:wid,conversation_id:conversationId.value,scope_key:selectedScopeKey},
        provider: settings.value.provider,
        model: settings.value.model,
        write_mode: settings.value.write_mode,
      })

      if (origin() !== requestedOrigin) return null
      if (response.digest) {
        digest.value = response.digest
      }
      if (response.insights?.length) {
        insights.value = response.insights
      }
      if (response.recommendations?.length) {
        recommendations.value = response.recommendations
      }
      if (response.proposed_actions?.length && !response.applied_run) {
        queueActions(response.proposed_actions)
      }
      if (response.applied_run?.run_id) {
        const touchedModules = (response.applied_run.applied_changes || []).map((c: any) => String(c?.module || ''))
        await Promise.allSettled([loadHistory(), refreshAffectedModuleStores(touchedModules)])
        if (origin() !== requestedOrigin) return null
        window.dispatchEvent(
          new CustomEvent('workspace-ai-mutated', {
            detail: { runId: response.applied_run.run_id, changes: response.applied_run.applied_changes },
          }),
        )
      }

      const assistantMessageId = newId('assistant')
      if (response.clarification && !response.applied_run) clarificationOrigins.set(assistantMessageId, requestedOrigin)
      messages.value.push({
        id: assistantMessageId,
        role: 'assistant',
        content: response.reply,
        scopeKey:selectedScopeKey,
        // Only plain answer/draft text with no retrieval, proposals or live
        // clarification is eligible for a later provider context.
        contextSafe:(response.intent?.kind==='answer'||response.intent?.kind==='draft')&&!response.tool_trace?.length&&!response.proposed_actions?.length&&!response.applied_run&&!response.clarification,
        createdAt: new Date().toISOString(),
        actions: response.applied_run ? [] : response.proposed_actions || [],
        clarification: response.applied_run ? null : response.clarification || null,
        appliedRunId: response.applied_run?.run_id || null,
        workflow: response.workflow,
      })

      return response
    } catch (err: any) {
      if (origin() !== requestedOrigin) return null
      const code = String(err?.message || 'AI_ERROR')
      if (code === 'AI_SECURE_MODULE_FORBIDDEN') {
        const refusalMessage =
          'Güvenli Notlar (Kasa) modülündeki veriler uçtan uca şifrelidir. Gizlilik ve güvenlik kuralları gereği yapay zeka bu alanda okuma, analiz veya veri girişi işlemi yapamaz.'
        error.value =
          'Güvenli Notlar (Kasa) modülü gizlilik kuralları gereği yapay zeka erişimine kapalıdır.'
        messages.value.push({
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: refusalMessage,
          createdAt: new Date().toISOString(),
        })
      } else {
        const errorMap: Record<string, string> = {
          PROVIDER_AUTH: 'Sağlayıcı API anahtarı geçersiz veya yetkisiz (401/403). Lütfen AI Ayarlarından anahtarınızı kontrol edin.',
          PROVIDER_RATE_LIMIT: 'AI istek sınırı aşıldı (429). Lütfen kısa bir süre bekleyip tekrar deneyin.',
          RATE_LIMITED: 'Çok sık istek gönderildi (429). Lütfen biraz bekleyin.',
          PROVIDER_TIMEOUT: 'AI sağlayıcısı zaman aşımına uğradı. Lütfen tekrar deneyin.',
          PROVIDER_UNAVAILABLE: 'AI sağlayıcısına şu anda ulaşılamıyor.',
          PROVIDER_INVALID_JSON: 'AI sağlayıcısı beklenmeyen bir yanıt formatı döndürdü.',
          AUTH_REQUIRED: 'Oturum veya MFA doğrulaması gerekli. Lütfen yeniden giriş yapın.',
          AI_CREDENTIAL_ENCRYPTION_REQUIRED: 'AI sağlayıcı anahtarları için sunucu şifrelemesi hazırlanmalı.',
          AI_CREDENTIAL_DECRYPTION_FAILED: 'AI anahtarı güvenli biçimde açılamadı. Ayarları yeniden yapılandırın.',
          AI_CREDENTIAL_MIGRATION_REQUIRED: 'AI anahtarlarının güvenli depolama geçişi tamamlanmalı.',
          AI_CREDENTIAL_MIGRATION_CONFLICT: 'AI anahtar ayarı değişti. Lütfen yeniden deneyin.',
          AI_SERVICE_UNAVAILABLE: 'Edge Function sunucu servisine veya veritabanı RPC fonksiyonlarına ulaşılamadı.',
        }
        error.value = errorMap[code] || code
      }
      return null
    } finally {
      if (origin() === requestedOrigin) busy.value = false
    }
  }

  async function approvePendingAction(action: ProposedAiAction, index?: number) {
    const wid = activeWorkspaceId()
    if (!wid || busy.value || pendingOrigin !== origin()) return null
    const expected = typeof index === 'number' ? pendingActions.value[index] : pendingActions.value.find(a => a === action)
    if (!expected || expected.module !== action.module || expected.operation !== action.operation ||
        expected.target_id !== action.target_id || expected.expected_version !== action.expected_version) return null
    const requestedOrigin = origin()
    const approvalId = `${pendingRequestId}:${typeof index === 'number' ? index : pendingActions.value.indexOf(expected)}`
    busy.value = true
    error.value = ''
    try {
      const result = await executeAiActions(wid, [action], {
        provider: settings.value.provider,
        model: settings.value.model,
        mode: 'ask_before_write',
        request_id: approvalId,
        prompt_summary: action.summary || action.title || `${action.module}:${action.operation}`,
      })
      if (origin() !== requestedOrigin) return null
      pendingRequestId = newId('ai-request')
      if (typeof index === 'number' && index >= 0 && index < pendingActions.value.length) {
        pendingActions.value.splice(index, 1)
      } else {
        pendingActions.value = pendingActions.value.filter(item => item !== action)
      }
      const touchedModules = [action.module, ...(result.applied_changes || []).map((c: any) => String(c?.module || ''))]
      await Promise.allSettled([loadHistory(), invalidateWorkspaceAnalysis(), refreshAffectedModuleStores(touchedModules)])
      if (origin() !== requestedOrigin) return null
      window.dispatchEvent(
        new CustomEvent('workspace-ai-mutated', {
          detail: { runId: result.run_id, changes: result.applied_changes },
        }),
      )
      const ui = useUIStore()
      ui.addToast('AI veri girişi uygulandı.', 'success')
      return result
    } catch (err: any) {
      if (origin() !== requestedOrigin) return null
      error.value = String(err?.message || 'Aksiyon uygulanamadı.')
      throw err
    } finally {
      if (origin() === requestedOrigin) busy.value = false
    }
  }

  async function approveAllPendingActions() {
    const wid = activeWorkspaceId()
    if (!wid || busy.value || pendingOrigin !== origin() || !pendingActions.value.length) return null
    if (pendingActions.value.some(requiresIndividualApproval)) {
      error.value = 'Silme ve hassas finans/takvim işlemlerini ayrı ayrı onaylayın.'
      return null
    }
    const requestedOrigin = origin()
    busy.value = true
    error.value = ''
    try {
      const actionsBatch = [...pendingActions.value]
      const result = await executeAiActions(wid, actionsBatch, {
        provider: settings.value.provider,
        model: settings.value.model,
        mode: 'ask_before_write',
        request_id: `${pendingRequestId}:batch`,
        prompt_summary: `${actionsBatch.length} AI veri girişi onaylandı`,
      })
      if (origin() !== requestedOrigin) return null
      queueActions([])
      const touchedModules = [
        ...actionsBatch.map(a => a.module),
        ...(result.applied_changes || []).map((c: any) => String(c?.module || '')),
      ]
      await Promise.allSettled([loadHistory(), invalidateWorkspaceAnalysis(), refreshAffectedModuleStores(touchedModules)])
      if (origin() !== requestedOrigin) return null
      window.dispatchEvent(
        new CustomEvent('workspace-ai-mutated', {
          detail: { runId: result.run_id, changes: result.applied_changes },
        }),
      )
      const ui = useUIStore()
      ui.addToast(`${result.applied_count} AI işlemi uygulandı.`, 'success')
      return result
    } catch (err: any) {
      if (origin() !== requestedOrigin) return null
      error.value = String(err?.message || 'Aksiyonlar uygulanamadı.')
      throw err
    } finally {
      if (origin() === requestedOrigin) busy.value = false
    }
  }

  function rejectPendingAction(index: number) {
    if (index >= 0 && index < pendingActions.value.length) {
      pendingActions.value.splice(index, 1)
    }
  }

  function clearPendingActions() {
    pendingActions.value = []
  }

  async function undoActionRun(runId: string) {
    const wid = activeWorkspaceId()
    if (!wid || !runId || busy.value) return null
    const requestedOrigin = origin()
    busy.value = true
    error.value = ''
    try {
      const runEntry = actionHistory.value.find(h => h.id === runId)
      const touchedModules = Array.isArray(runEntry?.applied_changes)
        ? runEntry.applied_changes.map((c: any) => String(c?.module || ''))
        : ['plans', 'tasks', 'todos', 'periodic', 'learning', 'flashcards', 'workout', 'activities', 'finance', 'code']
      const result = await undoAiActionRun(wid, runId)
      if (origin() !== requestedOrigin) return null
      await Promise.allSettled([loadHistory(), invalidateWorkspaceAnalysis(), refreshAffectedModuleStores(touchedModules)])
      if (origin() !== requestedOrigin) return null
      window.dispatchEvent(
        new CustomEvent('workspace-ai-mutated', {
          detail: { runId, undone: true },
        }),
      )
      const ui = useUIStore()
      ui.addToast('AI işlemi geri alındı.', 'info')
      return result
    } catch (err: any) {
      if (origin() === requestedOrigin) error.value = String(err?.message || 'Geri alma işlemi başarısız oldu.')
      throw err
    } finally {
      if (origin() === requestedOrigin) busy.value = false
    }
  }

  async function transformNote(payload: {
    text: string
    instruction: AiTransformInstruction
    targetFormat?: 'html' | 'markdown' | 'plain'
    writeMode?: AiNoteWriteMode
    sectionHeading?: string
    module?: string
    targetId?: string
  }) {
    const wid = activeWorkspaceId()
    const requestedOrigin = origin()
    busy.value = true
    error.value = ''
    try {
      const response = await invokeAiAssistant({
        workspace_id: wid || 'local',
        mode: 'transform_note',
        provider: settings.value.provider,
        model: settings.value.model,
        write_mode: settings.value.write_mode,
        note_context: {
          module: payload.module,
          target_id: payload.targetId,
          text: payload.text,
          instruction: payload.instruction,
          target_format: payload.targetFormat || 'html',
          write_mode: payload.writeMode || 'replace',
          section_heading: payload.sectionHeading,
        },
      })
      if (origin() !== requestedOrigin) throw new Error('AI_WORKSPACE_CHANGED')
      const result = {
        text: response.transformed_text || payload.text,
        markdown: response.transformed_markdown || '',
        reply: response.reply || '',
      }
      lastTransformResult.value = result
      return result
    } catch (err: any) {
      if (origin() === requestedOrigin) error.value = String(err?.message || 'Not dönüştürülemedi.')
      throw err
    } finally {
      if (origin() === requestedOrigin) busy.value = false
    }
  }

  async function selectClarificationOption(messageId: string, optionId: string) {
    if (busy.value || clarificationOrigins.get(messageId) !== origin()) return
    const msg = messages.value.find(m => m.id === messageId)
    const clarification = msg?.clarification
    const opt = clarification?.options.find(o => o.id === optionId)
    if (!msg || !clarification || !opt || clarification.resolvedOptionId) return

    clarificationOrigins.delete(messageId)
    clarification.resolvedOptionId = optionId
    messages.value.push({
      id: newId('user'),
      role: 'user',
      content: `Seçim: ${opt.label}`,
      createdAt: new Date().toISOString(),
    })

    // A choice resolves ambiguity; it never authorizes a database write.
    const action = { ...opt.action, requires_confirmation: true }
    queueActions([action])
    messages.value.push({
      id: newId('assistant'),
      role: 'assistant',
      content: `Anlaşıldı, **${opt.label}** için işlem hazırlandı. Aşağıdan onaylayarak uygulayabilirsiniz.`,
      createdAt: new Date().toISOString(),
      actions: [action],
    })
  }

  return {
    isOpen,
    activeTab,
    busy,
    error,
    settings,
    preferences,
    preferencesLoaded,
    preferencesBusy,
    loadPreferences,
    updatePreferences,
    digest,
    insights,
    recommendations,
    messages,
    conversationId,
    pendingActions,
    canApproveAll,
    actionHistory,
    lastTransformResult,
    hasActiveProviderKey,
    open,
    close,
    newConversation,
    loadSettings,
    updateSettings,
    refreshWorkspaceAnalysis,
    loadHistory,
    sendPrompt,
    selectClarificationOption,
    approvePendingAction,
    approveAllPendingActions,
    rejectPendingAction,
    clearPendingActions,
    undoActionRun,
    transformNote,
  }
})
