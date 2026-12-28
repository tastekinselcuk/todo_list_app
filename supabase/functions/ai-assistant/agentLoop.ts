import { extractJsonObject, getProviderAdapter } from './adapters.ts'
import { executeToolCall, TOOL_DECLARATIONS, type ToolExecutionContext } from './tools.ts'
import { createWorkflowPlan, recordWorkflowRead, WORKFLOW_PLAN_TOOL, type WorkflowPlan } from './workflow.ts'
import { AiProviderError } from './types.ts'
import type {
  AiAdapterMessage,
  AiProviderId,
  AiToolTraceItem,
  ProposedAiAction,
} from './types.ts'

export interface AgentLoopInput {
  fetchFn: typeof fetch
  provider: AiProviderId
  model: string
  apiKey: string
  systemPrompt: string
  initialMessages: AiAdapterMessage[]
  toolCtx: ToolExecutionContext
  enableTools: boolean
  maxSteps?: number
  totalBudgetMs?: number
}

export interface AgentLoopOutput {
  status: 'complete' | 'incomplete' | 'budget'
  plan: WorkflowPlan | null
  planInvalid: boolean
  rawText: string
  parsed: Record<string, unknown> | null
  stagedProposals: ProposedAiAction[]
  toolTrace: AiToolTraceItem[]
  usage: {
    input_tokens: number
    output_tokens: number
    total_tokens: number
  }
}

export async function runAgentLoop(input: AgentLoopInput): Promise<AgentLoopOutput> {
  const adapter = getProviderAdapter(input.provider)
  const maxSteps = Math.max(1, Math.min(5,input.maxSteps ?? 5))
  const totalBudgetMs = Math.min(24_000,input.totalBudgetMs ?? 24_000)
  const startedAt = Date.now()
  const deadline = startedAt + totalBudgetMs
  const timeout = () => new AiProviderError('PROVIDER_TIMEOUT',input.provider,'AI request deadline exceeded',504)
  async function withinDeadline<T>(operation: Promise<T>): Promise<T> {
    const ms = deadline - Date.now()
    if (ms <= 0) throw timeout()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([operation,new Promise<never>((_,reject) => { timer=setTimeout(() => reject(timeout()),ms) })])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }
  const messages: AiAdapterMessage[] = [...input.initialMessages]
  const toolTrace: AiToolTraceItem[] = []
  const seenSignatures = new Set<string>()
  let plan: WorkflowPlan | null = null
  let planInvalid = false
  let planAttempted = false
  let executed = 0
  const canonical = (value:unknown):unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])) : value
  const tokenCount=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?Math.floor(n):0
  const usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 }

  const stopped=(status:'budget'|'incomplete'):AgentLoopOutput=>({status,plan,planInvalid,rawText:'',parsed:null,stagedProposals:[],toolTrace,usage})
  const tools = [...TOOL_DECLARATIONS,WORKFLOW_PLAN_TOOL].filter(tool => input.toolCtx.mayPropose !== false || tool.name !== 'propose_workspace_actions')
  for (let step = 1; step <= maxSteps; step += 1) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) throw timeout()
    const isLastStep = step === maxSteps
    if (usage.total_tokens>=80_000 || usage.output_tokens>=12_000 || JSON.stringify([input.systemPrompt,messages,tools]).length>180_000) return stopped('budget')

    const result = await withinDeadline(adapter.generate(input.fetchFn, {
      model: input.model,
      apiKey: input.apiKey,
      systemPrompt: input.systemPrompt,
      messages,
      tools: input.enableTools && !isLastStep ? tools : undefined,
      temperature: 0.45,
      timeoutMs: Math.min(20_000, remainingMs),
      maxOutputTokens: Math.min(3072,12_000-usage.output_tokens),
      forceJsonResponse: !input.enableTools || isLastStep,
    }))

    if (result.usage) {
      usage.input_tokens += tokenCount(result.usage.input_tokens)
      usage.output_tokens += tokenCount(result.usage.output_tokens)
      usage.total_tokens += Math.max(tokenCount(result.usage.total_tokens),tokenCount(result.usage.input_tokens)+tokenCount(result.usage.output_tokens))
    }

    if (usage.total_tokens>80_000||usage.output_tokens>12_000||result.rawText.length>40_000) return stopped('budget')
    if (result.toolCalls.length && (!input.enableTools||isLastStep)) return stopped('incomplete')
    if (!result.toolCalls.length) {
      return {
        status: planInvalid ? 'incomplete' : 'complete',plan,planInvalid,
        rawText: result.rawText,
        parsed: result.parsed || (result.rawText ? extractJsonObject(result.rawText) : null),
        stagedProposals: input.toolCtx.stagedProposals,
        toolTrace,
        usage,
      }
    }

    if (result.toolCalls.length>16 || JSON.stringify(result.toolCalls).length>32_000 || JSON.stringify(result.geminiParts||[]).length>120_000) return stopped('budget')
    messages.push({
      role: 'assistant',
      content: result.rawText || undefined,
      toolCalls: result.toolCalls,
      ...(result.geminiParts ? { geminiParts: result.geminiParts } : {}),
    })

    const toolResults = []
    for (const [index,call] of result.toolCalls.entries()) {
      const sig = `${call.name}:${JSON.stringify(canonical(call.args || {}))}`
      const t0 = Date.now()
      if(index>=4||executed>=10){
        toolResults.push({call_id:call.id,name:call.name,ok:false,error:'TOOL_CALL_LIMIT'})
        toolTrace.push({step,tool:call.name,ok:false,duration_ms:0})
        planInvalid=true
        continue
      }
      if (seenSignatures.has(sig)) {
        toolResults.push({
          call_id: call.id,
          name: call.name,
          ok: false,
          error: 'DUPLICATE_TOOL_CALL_SKIPPED',
        })
        toolTrace.push({ step, tool: call.name, ok: false, duration_ms: Date.now() - t0 })
        continue
      }
      seenSignatures.add(sig)
      if (deadline <= Date.now()) throw timeout()
      executed++
      const res = call.name==='plan_workspace_steps' ? (() => {
        const next=!planAttempted?createWorkflowPlan(call.args,input.toolCtx):null
        planAttempted=true
        if(!next){planInvalid=true;return {call_id:call.id,name:call.name,ok:false,error:'INVALID_WORKFLOW_PLAN'}}
        plan=next
        return {call_id:call.id,name:call.name,ok:true,data:{accepted:true,write_authorized:false,reads:next.reads,routes:next.routes}}
      })() : call.name==='propose_workspace_actions' && plan && plan.reads.some(r=>r.status!=='completed') ?
        {call_id:call.id,name:call.name,ok:false,error:'WORKFLOW_READS_INCOMPLETE'} : await withinDeadline(executeToolCall(call, input.toolCtx))
      if(plan&&call.name!=='plan_workspace_steps')recordWorkflowRead(plan,call,res)
      toolResults.push(res)
      toolTrace.push({ step, tool: call.name, ok: res.ok, duration_ms: Date.now() - t0 })
    }

    messages.push({ role: 'tool', toolResults })
  }

  return stopped('incomplete')
}
