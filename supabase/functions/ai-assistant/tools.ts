import { metricRange } from './metricRange.ts'
import { boundedData, numericSignals, publicTextSafe } from './context.ts'
import { actionContract, proposalPayloadSchema } from './capabilities.ts'
import {
  availableCapabilitySummary,
  capabilityDetails,
  isModuleAvailable,
  applyActionRiskPolicy,
  normalizeModuleId,
  isActionInScope,
  scopedModules,
} from './registry.ts'
import type {
  AiAssistantDependencies,
  AiPromptScope,
  AiTimeContext,
  AiToolCall,
  AiToolDeclaration,
  AiToolResult,
  AiWriteMode,
  ProposedAiAction,
} from './types.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_METRICS = new Set([
  'finance_monthly_comparison',
  'focus_summary',
  'task_load',
  'learning_summary',
])

export const TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: 'get_current_datetime',
    description: 'Returns authoritative current UTC and local date/time, weekday, and tomorrow date in the user timezone.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_workspace_capabilities',
    description: 'Discover available modules and semantic routes; pass module/operation/entity for exact typed action contract and fields. Never includes secure vault.',
    parameters: {type:'object',properties:{module:{type:'string'},operation:{type:'string'},entity:{type:'string'}}},
  },
  {
    name: 'get_workspace_digest',
    description: 'Returns only numeric summary signals for an explicitly chosen authorized module. For exact records use search/read, and for finance/focus metrics use query_workspace_metrics.',
    parameters: { type: 'object', properties: { module:{type:'string'} }, required:['module'] },
  },
  {
    name: 'search_workspace_records',
    description: 'Searches relevant authorized workspace records in one explicit module, by keyword/phrase and pagination.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search text (1-120 chars)' },
        module: { type: 'string', description: 'Required module filter (plans, tasks, detailed, quick, code, learning, flashcards, workout, periodic, activities, finance)' },
        page_size: { type: 'integer', description: 'Results per module (1-15)' },
        page_offset: { type: 'integer', description: 'Pagination offset (>= 0)' },
      },
      required: ['query','module'],
    },
  },
  {
    name:'find_workspace_entities',
    description:'Find exact IDs/versions for finance position, recurring, budget category; activity collection/category; calendar block. Use before proposing edits. Budget uses budget_version. Searches names/titles only.',
    parameters:{type:'object',properties:{module:{type:'string',enum:['finance','activities','calendar']},entity:{type:'string',enum:['position','recurring','budget','collection','category','block']},query:{type:'string'},limit:{type:'integer'}},required:['module','entity','query']},
  },
  {
    name: 'read_workspace_records',
    description: 'Reads full authorized details and current version numbers for up to 10 specific record IDs.',
    parameters: {
      type: 'object',
      properties: {
        targets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              module: { type: 'string' },
              id: { type: 'string' },
            },
            required: ['module', 'id'],
          },
        },
      },
      required: ['targets'],
    },
  },
  {
    name: 'query_workspace_metrics',
    description: 'Reads deterministic authorized metrics. Specify this_week (Monday through today), last_week, this_month, last_month, last_n_days, or custom dates [date_from,date_to). Finance comparison uses current month through today vs full previous month; task_load is current status of due tasks in range; focus_summary counts sessions started in range; learning_summary counts current mistake state for records created in range.',
    parameters: {
      type: 'object',
      properties: {
        metric: {
          type: 'string',
          enum: ['finance_monthly_comparison', 'focus_summary', 'task_load', 'learning_summary'],
        },
        days: { type: 'integer', description: 'Lookback days (1-365) for last_n_days only' },
        period:{type:'string',enum:['this_week','last_week','this_month','last_month','last_n_days','custom']},
        date_from:{type:'string',description:'Inclusive local YYYY-MM-DD (custom)'},
        date_to:{type:'string',description:'Exclusive local YYYY-MM-DD (custom)'},
      },
      required: ['metric'],
    },
  },
  {
    name: 'get_weather_forecast',
    description: 'Fetches live hourly and daily weather forecast from the internet (Open-Meteo) for a given city/district (e.g. "Beykoz, Istanbul") and optional target date (YYYY-MM-DD).',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City, district, or place name (e.g. "Beykoz", "Istanbul")' },
        date: { type: 'string', description: 'Optional target date YYYY-MM-DD' },
      },
      required: ['location'],
    },
  },
  {
    name: 'web_search',
    description: 'Searches the public web (Wikipedia & DuckDuckGo) for factual, up-to-date, or general knowledge information.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (1-160 chars)' },
        language: { type: 'string', enum: ['tr', 'en'], description: 'Preferred language' },
      },
      required: ['query'],
    },
  },
  {
    name: 'propose_workspace_actions',
    description: 'Stages typed actions only for a semantically intended workspace change; never for answer/read/draft/clarify. Returns exact routes to include in final intent. Does NOT write to database.',
    parameters: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              module: { type: 'string' },
              entity: { type: 'string', description: 'Operation entity returned by capability discovery' },
              section_heading: {type:'string'},
              operation: { type: 'string' },
              target_id: { type: 'string' },
              expected_version: { type: 'integer' },
              write_mode: { type: 'string', enum: ['replace', 'append', 'prepend', 'insert_section'] },
              summary: { type: 'string' },
              payload: proposalPayloadSchema(),
            },
            required: ['module', 'operation', 'payload'],
          },
        },
      },
      required: ['actions'],
    },
  },
]

export interface ToolExecutionContext {
  deps: AiAssistantDependencies
  token: string
  workspaceId: string
  timeCtx: AiTimeContext
  writeMode: AiWriteMode
  scope?: AiPromptScope | null
  activeModules?: string[]
  writableModules?: string[]
  mayPropose?: boolean
  userPrompt?: string
  digestCache?: Record<string, unknown> | null
  stagedProposals: ProposedAiAction[]
}

function maySendPublicQuery(prompt: string | undefined, query: string, weather = false): boolean {
  const fold = (value: string) => value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i')
  if(!publicTextSafe(query))return false
  const user = fold(prompt || '')
  if (!(weather ? /hava|meteoroloji|weather|forecast/ : /arastir|internette|internet|web|kaynak|guncel|research|search|look up/).test(user)) return false
  const userWords = new Set(user.match(/[\p{L}\p{N}]+/gu) || [])
  const queryWords = fold(query).match(/[\p{L}\p{N}]+/gu) || []
  return queryWords.length > 0 && queryWords.every(word => userWords.has(word)) && user.includes(fold(query))
}

export async function executeToolCall(
  call: AiToolCall,
  ctx: ToolExecutionContext,
): Promise<AiToolResult> {
  const args = call.args || {}

  try {
    if (call.name === 'get_current_datetime') {
      return { call_id: call.id, name: call.name, ok: true, data: ctx.timeCtx }
    }

    const scopeModule = ctx.scope?.module ? normalizeModuleId(ctx.scope.module) : null
    const allowedModules = scopedModules(ctx.scope)
    if (scopeModule === 'secure') throw new Error('AI_SECURE_MODULE_FORBIDDEN')

    if (call.name === 'get_workspace_capabilities') {
      const raw=typeof args.module==='string'?args.module.trim():''
      const module=raw==='pomodoro'?'pomodoro':raw?normalizeModuleId(raw):null
      if(raw&&!module)return {call_id:call.id,name:call.name,ok:false,error:'INVALID_MODULE'}
      if(module&&!isModuleAvailable(module,ctx.activeModules,ctx.scope))return {call_id:call.id,name:call.name,ok:false,error:'MODULE_UNAVAILABLE'}
      const focus=isModuleAvailable('pomodoro',ctx.activeModules,ctx.scope)&&(!module||module==='pomodoro')
      return {call_id:call.id,name:call.name,ok:true,data:{
        modules:availableCapabilitySummary(ctx.activeModules,ctx.scope,ctx.writableModules).filter(c=>!module||c.id===module),
        contracts:module?capabilityDetails(module,ctx.activeModules,ctx.scope,typeof args.operation==='string'?args.operation:undefined,typeof args.entity==='string'?args.entity:undefined,ctx.writableModules):undefined,
        read_only:focus?[{module:'pomodoro',metric:'focus_summary'}]:[],excluded:['secure'],
      }}
    }

    if (call.name === 'get_workspace_digest') {
      const module=args.module==='pomodoro'?'pomodoro':normalizeModuleId(String(args.module||''))
      if(!module||!isModuleAvailable(module,ctx.activeModules,ctx.scope))return {call_id:call.id,name:call.name,ok:false,error:'MODULE_REQUIRED_OR_UNAVAILABLE'}
      if(!ctx.digestCache)ctx.digestCache=await ctx.deps.loadWorkspaceDigest(ctx.token,ctx.workspaceId)
      return {call_id:call.id,name:call.name,ok:true,data:{module,signals:numericSignals(ctx.digestCache,ctx.scope||null,ctx.activeModules,module)}}
    }

    if (call.name === 'search_workspace_records') {
      const query = String(args.query || '').trim().slice(0, 120)
      if (!query) {
        return { call_id: call.id, name: call.name, ok: false, error: 'INVALID_QUERY' }
      }
      const rawMod = typeof args.module === 'string' && args.module.trim() ? args.module.trim() : null
      let normalizedMod: string | null = null
      if (rawMod) {
        const norm = normalizeModuleId(rawMod)
        if (norm === 'secure') {
          throw new Error('AI_SECURE_MODULE_FORBIDDEN')
        }
        if (!norm) return { call_id: call.id, name: call.name, ok: false, error: 'INVALID_MODULE' }
        normalizedMod = norm
      }
      if (normalizedMod && !isModuleAvailable(normalizedMod,ctx.activeModules,ctx.scope)) return { call_id: call.id, name: call.name, ok: false, error: 'SCOPE_MISMATCH' }
      if (allowedModules && !normalizedMod) {
        if (allowedModules.length === 1) normalizedMod = allowedModules[0]
        else return { call_id: call.id, name: call.name, ok: false, error: 'MODULE_REQUIRED_FOR_SCOPED_SEARCH' }
      }
      if (!normalizedMod)return {call_id:call.id,name:call.name,ok:false,error:'MODULE_REQUIRED_FOR_SCOPED_SEARCH'}
      if(ctx.scope?.view&&normalizedMod==='finance'&&ctx.scope.view!=='transaction')return {call_id:call.id,name:call.name,ok:false,error:'USE_FIND_WORKSPACE_ENTITIES'}
      if (ctx.scope?.module === 'secure') {
        throw new Error('AI_SECURE_MODULE_FORBIDDEN')
      }
      if (!ctx.deps.searchWorkspace) {
        return { call_id: call.id, name: call.name, ok: false, error: 'SEARCH_UNAVAILABLE' }
      }
      const pageSize = Math.min(10, Math.max(1, Number.isFinite(Number(args.page_size))?Math.trunc(Number(args.page_size)):8))
      const pageOffset = Math.min(10000,Math.max(0,Number.isFinite(Number(args.page_offset))?Math.trunc(Number(args.page_offset)):0))
      const res = await ctx.deps.searchWorkspace(ctx.token, ctx.workspaceId, query, normalizedMod, pageSize, pageOffset, ctx.scope?.view||null)
      const groups=Array.isArray(res.groups)?res.groups.flatMap(g=>{
        if(!g||typeof g!=='object'||(g as Record<string,unknown>).module!==normalizedMod)return []
        const group=g as Record<string,unknown>
        if(ctx.scope?.view&&normalizedMod==='plans'){
          const items=Array.isArray(group.items)?group.items.filter(i=>i?.meta?.period===ctx.scope?.view):[]
          return [{module:normalizedMod,items}]
        }
        if(ctx.scope?.view&&normalizedMod==='learning'){
          // Legacy unified search does not expose trustworthy topic/mistake
          // subtype on every row. Do not leak the other view.
          const items=Array.isArray(group.items)?group.items.filter(i=>i?.meta?.kind===(ctx.scope?.view==='mistakes'?'mistake':'subject')):[]
          return [{module:normalizedMod,items}]
        }
        return [group]
      }):[]
      return { call_id: call.id, name: call.name, ok: true, data: boundedData({groups}) }
    }

    if(call.name==='find_workspace_entities') {
      const module=normalizeModuleId(String(args.module||'')),entity=String(args.entity||''),query=String(args.query||'').trim()
      const combinations:Record<string,string[]>={finance:['position','recurring','budget'],activities:['collection','category'],calendar:['block']}
      if(!module||!combinations[module]?.includes(entity)||!query||query.length>120)return {call_id:call.id,name:call.name,ok:false,error:'INVALID_ENTITY_QUERY'}
      if(!isModuleAvailable(module,ctx.activeModules,ctx.scope)||(ctx.scope?.module==='finance'&&ctx.scope.view&&ctx.scope.view!==entity))return {call_id:call.id,name:call.name,ok:false,error:'MODULE_UNAVAILABLE'}
      if(!ctx.deps.findEntities)return {call_id:call.id,name:call.name,ok:false,error:'ENTITY_SEARCH_UNAVAILABLE'}
      const limit=Math.min(15,Math.max(1,Number.isFinite(Number(args.limit))?Math.trunc(Number(args.limit)):10))
      return {call_id:call.id,name:call.name,ok:true,data:boundedData(await ctx.deps.findEntities(ctx.token,ctx.workspaceId,module,entity,query,Math.min(limit,10)))}
    }

    if (call.name === 'read_workspace_records') {
      const rawTargets = Array.isArray(args.targets) ? args.targets.slice(0, 10) : []
      const targets: Array<{ module: string; id: string }> = []
      for (const item of rawTargets) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const norm = normalizeModuleId(String(rec.module || ''))
        if (norm === 'secure') throw new Error('AI_SECURE_MODULE_FORBIDDEN')
        const id = String(rec.id || '').trim()
        if(norm==='finance'&&ctx.scope?.view&&ctx.scope.view!=='transaction')continue
        if (norm && isModuleAvailable(norm,ctx.activeModules,ctx.scope) && UUID_RE.test(id)) {
          targets.push({ module: norm, id })
        }
      }
      if (!targets.length) {
        return { call_id: call.id, name: call.name, ok: false, error: 'INVALID_TARGETS' }
      }
      if (!ctx.deps.readRecords) {
        return { call_id: call.id, name: call.name, ok: false, error: 'READ_UNAVAILABLE' }
      }
      const res = await ctx.deps.readRecords(ctx.token, ctx.workspaceId, targets)
      const items=Array.isArray(res.items)?res.items.filter(item=>{if(!item||typeof item!=='object')return false;const r=item as Record<string,unknown>;const module=r.module==='learning_mistake'?'learning':normalizeModuleId(String(r.module||r.source||''));return targets.some(t=>t.module===module&&t.id===r.id)&&(!(ctx.scope?.view&&module==='plans')||r.period===ctx.scope.view)&&(!(ctx.scope?.view&&module==='learning')||((r.module==='learning_mistake')===(ctx.scope.view==='mistakes')))}):[]
      return { call_id: call.id, name: call.name, ok: true, data: boundedData({items}) }
    }

    if (call.name === 'query_workspace_metrics') {
      const metric = String(args.metric || '').trim()
      if (!ALLOWED_METRICS.has(metric)) {
        return { call_id: call.id, name: call.name, ok: false, error: 'UNSUPPORTED_METRIC' }
      }
      const metricModule: Record<string, string> = {
        finance_monthly_comparison: 'finance', focus_summary: 'pomodoro',
        task_load: 'tasks', learning_summary: 'learning'
      }
      if (!isModuleAvailable(metricModule[metric],ctx.activeModules,ctx.scope)) return { call_id: call.id, name: call.name, ok: false, error: 'SCOPE_MISMATCH' }
      const range=metricRange(args,ctx.timeCtx)
      if(!range)return {call_id:call.id,name:call.name,ok:false,error:'INVALID_METRIC_RANGE'}
      // No unrelated digest masquerading as a metric. Scope and date are
      // part of the query and the returned evidence.
      if(!ctx.deps.queryMetrics)return {call_id:call.id,name:call.name,ok:false,error:'METRIC_UNAVAILABLE'}
      const res = await ctx.deps.queryMetrics(ctx.token, ctx.workspaceId, metric, range)
      if(res.enabled===false)return {call_id:call.id,name:call.name,ok:false,error:'METRIC_UNAVAILABLE'}
      return { call_id: call.id, name: call.name, ok: true, data: boundedData({...res,query_range:range}) }
    }

    if (call.name === 'get_weather_forecast') {
      const location = String(args.location || '').trim().slice(0, 120)
      if (!location) {
        return { call_id: call.id, name: call.name, ok: false, error: 'INVALID_LOCATION' }
      }
      if (!maySendPublicQuery(ctx.userPrompt,location,true)) return {call_id:call.id,name:call.name,ok:false,error:'EXTERNAL_QUERY_REQUIRES_USER_TEXT'}
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=tr&format=json`
      const geoRes = await ctx.deps.fetch(geoUrl, { signal: AbortSignal.timeout(8_000) })
      if (!geoRes.ok) {
        return { call_id: call.id, name: call.name, ok: false, error: `GEOCODING_HTTP_${geoRes.status}` }
      }
      const geoData = (await geoRes.json()) as { results?: Array<Record<string, unknown>> }
      const place = geoData?.results?.[0]
      if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
        return { call_id: call.id, name: call.name, ok: false, error: 'LOCATION_NOT_FOUND' }
      }
      const wxUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
        `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m` +
        `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
        `&timezone=${encodeURIComponent(ctx.timeCtx.timezone || 'auto')}&forecast_days=3`
      const wxRes = await ctx.deps.fetch(wxUrl, { signal: AbortSignal.timeout(8_000) })
      if (!wxRes.ok) {
        return { call_id: call.id, name: call.name, ok: false, error: `WEATHER_HTTP_${wxRes.status}` }
      }
      const wxData = (await wxRes.json()) as Record<string, unknown>
      const targetDate = typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
        ? args.date
        : ctx.timeCtx.local_date
      const hourly = (wxData.hourly || {}) as {
        time?: string[]
        temperature_2m?: number[]
        precipitation_probability?: number[]
        weather_code?: number[]
        wind_speed_10m?: number[]
      }
      const hourlySlices: Array<Record<string, unknown>> = []
      if (Array.isArray(hourly.time)) {
        for (let i = 0; i < hourly.time.length; i += 1) {
          if (String(hourly.time[i]).startsWith(targetDate)) {
            hourlySlices.push({
              time: hourly.time[i],
              temp_c: hourly.temperature_2m?.[i],
              precip_prob: hourly.precipitation_probability?.[i],
              wind_kmh: hourly.wind_speed_10m?.[i],
              weather_code: hourly.weather_code?.[i],
            })
          }
        }
      }
      return {
        call_id: call.id,
        name: call.name,
        ok: true,
        data: {
          location: `${place.name}${place.admin1 ? `, ${place.admin1}` : ''}${place.country ? ` (${place.country})` : ''}`,
          date: targetDate,
          hourly: hourlySlices,
          daily: wxData.daily || null,
        },
      }
    }

    if (call.name === 'web_search') {
      const query = String(args.query || '').trim().slice(0, 160)
      if (!query) {
        return { call_id: call.id, name: call.name, ok: false, error: 'INVALID_QUERY' }
      }
      const lang = args.language === 'en' ? 'en' : 'tr'
      if (!maySendPublicQuery(ctx.userPrompt,query)) return {call_id:call.id,name:call.name,ok:false,error:'EXTERNAL_QUERY_REQUIRES_USER_TEXT'}
      const wikiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json`
      const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
      const [wikiRes, ddgRes] = await Promise.allSettled([
        ctx.deps.fetch(wikiUrl, { signal: AbortSignal.timeout(7_000) }),
        ctx.deps.fetch(ddgUrl, { signal: AbortSignal.timeout(7_000) }),
      ])
      const results: Array<{ source: string; title: string; snippet: string }> = []
      if (ddgRes.status === 'fulfilled' && ddgRes.value.ok) {
        const ddg = (await ddgRes.value.json()) as Record<string, unknown>
        if (typeof ddg.AbstractText === 'string' && ddg.AbstractText.trim()) {
          results.push({
            source: 'DuckDuckGo',
            title: String(ddg.Heading || query),
            snippet: ddg.AbstractText.trim().slice(0, 500),
          })
        }
      }
      if (wikiRes.status === 'fulfilled' && wikiRes.value.ok) {
        const wiki = (await wikiRes.value.json()) as { query?: { search?: Array<{ title: string; snippet: string }> } }
        for (const item of wiki?.query?.search || []) {
          results.push({
            source: `Wikipedia (${lang})`,
            title: item.title,
            snippet: String(item.snippet || '').replace(/<[^>]+>/g, '').slice(0, 400),
          })
        }
      }
      return {
        call_id: call.id,
        name: call.name,
        ok: true,
        data: { query, results },
      }
    }

    if (call.name === 'propose_workspace_actions') {
      if (ctx.mayPropose === false) return { call_id: call.id, name: call.name, ok: false, error: 'READ_ONLY_MODE' }
      const rawActions = Array.isArray(args.actions) ? args.actions.slice(0, 10) : []
      const staged: ProposedAiAction[] = []
      for (const item of rawActions) {
        if (!item || typeof item !== 'object') continue
        const candidate = item as Record<string, unknown>
        const norm = normalizeModuleId(String(candidate.module || ''))
        if (norm === 'secure') throw new Error('AI_SECURE_MODULE_FORBIDDEN')
        if (!norm) continue
        const target_id =
          typeof candidate.target_id === 'string' && UUID_RE.test(candidate.target_id)
            ? candidate.target_id
            : undefined
        staged.push({
          module: norm,
          operation: String(candidate.operation || '').trim(),
          ...(typeof candidate.entity === 'string' ? { entity: candidate.entity } : {}),
          ...(target_id ? { target_id } : {}),
          ...(typeof candidate.expected_version === 'number' ? { expected_version: candidate.expected_version } : {}),
          write_mode: (['replace', 'append', 'prepend', 'insert_section'].includes(String(candidate.write_mode))
            ? String(candidate.write_mode)
            : 'replace') as ProposedAiAction['write_mode'],
          ...(typeof candidate.section_heading==='string'?{section_heading:candidate.section_heading.slice(0,120)}:{}),
          ...(typeof candidate.summary === 'string' ? { summary: candidate.summary.slice(0, 240) } : {}),
          payload:
            candidate.payload && typeof candidate.payload === 'object' && !Array.isArray(candidate.payload)
              ? (candidate.payload as Record<string, unknown>)
              : {},
        })
      }
      const withRisk = applyActionRiskPolicy(staged.filter(a => isActionInScope(a, ctx.scope, ctx.activeModules)&&isActionInScope(a,ctx.scope,ctx.writableModules)), ctx.writeMode)
      if(withRisk.length!==rawActions.length)return {call_id:call.id,name:call.name,ok:false,error:'INVALID_ACTION_CONTRACT'}
      ctx.stagedProposals.push(...withRisk)
      const routes = withRisk.map(action => ({ module: action.module, entity: actionContract(action)!.entity, operation: action.operation }))
      return {
        call_id: call.id,
        name: call.name,
        ok: true,
        data: { staged_count: withRisk.length, actions: withRisk, routes },
      }
    }

    return { call_id: call.id, name: call.name, ok: false, error: `UNKNOWN_TOOL_${call.name}` }
  } catch (err) {
    if (String((err as any)?.message || err).includes('AI_SECURE_MODULE_FORBIDDEN')) {
      throw err
    }
    return {
      call_id: call.id,
      name: call.name,
      ok: false,
      error: err instanceof Error ? err.message : 'TOOL_EXECUTION_ERROR',
    }
  }
}
