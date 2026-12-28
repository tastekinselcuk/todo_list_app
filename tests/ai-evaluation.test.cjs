const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const path = require('node:path')

function loadHandler(entry = 'handler.ts') {
  const baseDir = path.resolve('supabase/functions/ai-assistant')
  const cache = new Map()
  function loadTsModule(filePath) {
    const abs = path.resolve(filePath)
    if (cache.has(abs)) return cache.get(abs).exports
    const source = fs.readFileSync(abs, 'utf8')
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText
    const mod = { exports: {} }
    cache.set(abs, mod)
    vm.runInNewContext(
      transpiled,
      {
        exports: mod.exports,
        module: mod,
        require: id => {
          if (id.startsWith('./') || id.startsWith('../')) {
            const target = path.resolve(path.dirname(abs), id)
            return loadTsModule(target.endsWith('.ts') ? target : `${target}.ts`)
          }
          return require(id)
        },
        Response,
        Request,
        Headers,
        Error,
        AbortSignal,
      setTimeout,
      clearTimeout,
        URL,
        Intl,
        console,
      },
      { filename: abs },
    )
    return mod.exports
  }
  return loadTsModule(path.join(baseDir, entry))
}

const { aiAssistantHandler } = loadHandler()
const { resolveAuthoritativeTime } = loadHandler('time.ts')
const { metricRange } = loadHandler('metricRange.ts')
const { cases, DAY, TZ, modules, note, routes } = require('./helpers/ai-evaluation-cases.cjs')
const wid = '10000000-0000-0000-0000-000000000001'
const providers = {
  gemini: ['gemini-2.5-flash','generativelanguage.googleapis.com'],
  openai: ['gpt-4.1-mini','api.openai.com'],
  anthropic: ['claude-3-5-haiku-latest','api.anthropic.com'],
}
const payloadResponse = (provider, reply) => new Response(JSON.stringify(
  provider==='gemini' ? {candidates:[{content:{parts:[{text:reply}]}}],usageMetadata:{promptTokenCount:11,candidatesTokenCount:7,totalTokenCount:18}} :
  provider==='openai' ? {choices:[{message:{content:reply}}],usage:{prompt_tokens:11,completion_tokens:7,total_tokens:18}} :
  {content:[{type:'text',text:reply}],usage:{input_tokens:11,output_tokens:7}}
))
test('offline semantic corpus contains at least 100 unique user scenarios (not LLM accuracy)',()=>{
  assert.ok(cases.length>=100)
  assert.equal(new Set(cases.map(c=>c.prompt)).size,cases.length)
  assert.ok(new Set(cases.flatMap(c=>c.expected.map(a=>a.module+':'+a.entity))).size>=20)
})
for (const [provider,[model,host]] of Object.entries(providers)) {
  test('offline synthetic model policy: '+provider, async t => {
    for (const [i,c] of cases.entries()) await t.test(i+1+': '+c.prompt,async()=>{
      let fetchCount=0
      const writes=[]
      const handler=aiAssistantHandler({
        authenticate:async()=> 'fixture-user', consumeBudget:async()=>true,
        resolveCredentials:async()=>({provider,model,write_mode:'auto_apply',api_key:'synthetic-only'}),
        now:()=>new Date(DAY+'T09:00:00Z'),
        loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:c.active||modules,writable_modules:c.writable||modules}}),
        executeActions:async(_t,_w,actions)=>{
          writes.push(...actions)
          return {status:'applied',applied_count:actions.length,run_id:'synthetic-run'}
        },
        fetch:async(url,init)=>{
          fetchCount++
          assert.equal(new URL(String(url)).hostname,host)
          const encoded=JSON.stringify(JSON.parse(init.body))
          assert.ok(encoded.includes(c.prompt))
          assert.ok(encoded.includes('Interpret the latest user request'))
          if(c.history)assert.ok(encoded.includes(c.history[0].content))
          return payloadResponse(provider,JSON.stringify({intent:c.intent,reply:'Mock response, not actual LLM output',proposed_actions:c.actions,
            recommendations:[{id:'r',title:'Suggestion',reason:'Fixture',module:'detailed',action:note(),suggested_action:note()}]}))
        }
      })
      const res=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',
        headers:{Authorization:'Bearer synthetic','Content-Type':'application/json'},
        body:JSON.stringify({workspace_id:wid,mode:c.mode||'chat',prompt:c.prompt,scope:c.scope,history:c.history,
          conversation_id:'fixture-conv',history_context:{version:1,user_id:'fixture-user',workspace_id:wid,conversation_id:'fixture-conv',scope_key:'global'},
          auto_execute:c.auto===false&&!c.actions.some(a=>a.module==='finance')?false:true,timezone:TZ,language:'tr'})}))
      const b=await res.json()
      assert.equal(res.status,c.status||200,JSON.stringify(b))
      assert.equal(fetchCount,c.expectedFetches??1)
      assert.equal(writes.length,c.auto===true?c.actions.length:0)
      if(res.status!==200)return
      assert.equal(b.applied_run?.run_id??null,c.auto===true?'synthetic-run':null)
      assert.deepEqual(b.proposed_actions.map(a=>({module:a.module,entity:a.entity||'',operation:a.operation})),c.auto===true?[]:c.expected,JSON.stringify(b))
      assert.ok(b.proposed_actions.every(a=>a.requires_confirmation===true))
      assert.ok(b.recommendations.every(a=>!('action' in a)&&!('suggested_action' in a)))
      if(c.question){assert.equal(b.reply,c.question);assert.equal(b.clarification,null)}
      if(c.expected.length&&!c.auto) {
        for (const [j,a] of b.proposed_actions.entries()) {
          for (const k of ['target_id','expected_version']) if(c.actions[j][k]!==undefined) assert.equal(a[k],c.actions[j][k])
        }
      }
      assert.equal(b.usage.total_tokens,18)
      assert.equal(res.headers.get('cache-control'),'no-store')
    })
  })
}
test('tomorrow uses local civil dates across DST, leap days and year boundaries',()=>{
  for(const [zone,utc,today,tomorrow] of [
    ['America/New_York','2026-03-08T04:30:00Z','2026-03-07','2026-03-08'],
    ['America/New_York','2026-11-01T04:30:00Z','2026-11-01','2026-11-02'],
    ['Europe/Istanbul','2026-12-31T21:30:00Z','2027-01-01','2027-01-02'],
    ['Europe/Istanbul','2028-02-28T10:00:00Z','2028-02-28','2028-02-29'],
    ['Europe/Istanbul','2028-02-29T10:00:00Z','2028-02-29','2028-03-01'],
  ]){
    const ctx=resolveAuthoritativeTime(zone,()=>new Date(utc))
    assert.equal(ctx.local_date,today);assert.equal(ctx.tomorrow_date,tomorrow)
  }
  const ctx=resolveAuthoritativeTime('invalid/zone',()=>new Date('2026-12-31T23:30:00Z'))
  assert.equal(ctx.timezone,'UTC');assert.equal(ctx.timezone_valid,false);assert.equal(ctx.tomorrow_date,'2027-01-01')
})
test('metric periods are bounded local calendar ranges, not elapsed UTC windows',()=>{
  const ctx=resolveAuthoritativeTime(TZ,()=>new Date('2026-12-27T22:00:00Z'))
  const check=(args,from,to)=>{
    const r=metricRange(args,ctx)
    assert.equal(r.date_from,from);assert.equal(r.date_to,to)
  }
  check({period:'this_week'},'2026-12-28','2026-12-29')
  check({period:'last_week'},'2026-12-21','2026-12-28')
  check({period:'last_month'},'2026-11-01','2026-12-01')
  check({period:'last_n_days',days:1},'2026-12-28','2026-12-29')
  assert.equal(metricRange({period:'custom',date_from:'2026-02-30',date_to:DAY},ctx),null)
  assert.equal(metricRange({period:'custom',date_from:DAY,date_to:'2027-01-02'},ctx),null)
  assert.equal(metricRange({period:'last_n_days',days:366},ctx),null)
  assert.equal(metricRange({period:'unsupported'},ctx),null)
})

const toolResponse=(provider,calls)=>new Response(JSON.stringify(
  provider==='gemini'?{candidates:[{content:{parts:calls.map(([name,args])=>({functionCall:{name,args}}))}}]}:
  provider==='openai'?{choices:[{message:{content:'',tool_calls:calls.map(([name,args],i)=>({id:'mock-'+i,type:'function',function:{name,arguments:JSON.stringify(args)}}))}}]}:
  {content:calls.map(([name,args],i)=>({type:'tool_use',id:'mock-'+i,name,input:args}))}
))
for(const [provider,[model]] of Object.entries(providers)){
  for(const variant of ['complete','missing','unavailable','duplicate','mismatch','overlimit','draft']){
    test('read-then-report workflow '+provider+' '+variant,async()=>{
      const action=note('Öğrenme raporu','Sentetik veriler: 2 görev, 2 oturum')
      const route=routes([action])[0]
      const reads=[{tool:'query_workspace_metrics',module:'tasks',metric:'task_load'},{tool:'query_workspace_metrics',module:'pomodoro',metric:'focus_summary'}]
      const plan=['plan_workspace_steps',{reads,routes:[route]}]
      const task=['query_workspace_metrics',{metric:'task_load',period:'last_week'}]
      const focus=['query_workspace_metrics',{metric:'focus_summary',period:'last_week'}]
      let step=0,writes=0
      const metrics=[]
      const handler=aiAssistantHandler({
        authenticate:async()=> 'fixture-user',consumeBudget:async()=>true,
        resolveCredentials:async()=>({provider,model,write_mode:'ask_before_write',api_key:'synthetic'}),
        now:()=>new Date(DAY+'T09:00Z'),
        loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['tasks','pomodoro','detailed'],writable_modules:['detailed']}}),
        queryMetrics:async(_t,_w,metric,params)=>{
          metrics.push({metric,params})
          return variant==='unavailable'&&metric==='focus_summary'?{enabled:false}:{count:2}
        },
        executeActions:async()=>{writes++;throw Error('unexpected mutation')},
        fetch:async(_url,init)=>{
          step++
          if(step===1) {
            let calls=[plan,task,focus]
            if(variant==='missing')calls.pop()
            if(variant==='duplicate')calls=[plan,task,task,focus]
            if(variant==='overlimit')calls.push(['get_time_context',{}],['get_workspace_capabilities',{}])
            return toolResponse(provider,calls)
          }
          const final=variant==='mismatch'?{...action,module:'plans',entity:'',payload:{title:'Wrong destination',period:'daily'}}:action
          if(variant==='duplicate')assert.match(String(init.body),/DUPLICATE_TOOL_CALL_SKIPPED/)
          return payloadResponse(provider,JSON.stringify({intent:{kind:variant==='draft'?'draft':'propose',routes:variant==='draft'?[]:routes([final])},reply:'Synthetic report',proposed_actions:[final]}))
        }
      })
      const res=await handler(new Request('https://edge.local',{method:'POST',headers:{Authorization:'Bearer synthetic'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Geçen haftaki görev ve odak oturumlarımı incele, raporu detaylı notlarıma kaydet.',timezone:TZ})}))
      const b=await res.json()
      assert.equal(res.status,200,JSON.stringify(b));assert.equal(writes,0)
      const valid=variant==='complete'||variant==='duplicate'
      assert.equal(b.workflow.status,valid?'review':'incomplete',JSON.stringify(b))
      assert.equal(b.proposed_actions.length,valid?1:0)
      assert.equal(metrics.length,variant==='missing'?1:2)
      assert.ok(metrics.every(x=>x.params.date_from==='2026-12-21'&&x.params.date_to==='2026-12-28'))
    })
  }
}
test('mocked provider budget excess discards staged proposals, no usage claim for real models',async()=>{
  let calls=0,writes=0
  const action=note(),r=routes([action])
  const handler=aiAssistantHandler({
    authenticate:async()=> 'fixture-user',consumeBudget:async()=>true,
    resolveCredentials:async()=>({provider:'gemini',model:providers.gemini[0],write_mode:'auto_apply',api_key:'synthetic'}),
    loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['detailed'],writable_modules:['detailed']}}),
    executeActions:async()=>{writes++;throw Error('unexpected mutation')},
    fetch:async()=>{
      calls++
      return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent:{kind:'propose',routes:r},reply:'Budget exceeded',proposed_actions:[action]})}]}}],usageMetadata:{promptTokenCount:80001,candidatesTokenCount:1,totalTokenCount:80002}}))
    }
  })
  const res=await handler(new Request('https://edge.local',{method:'POST',headers:{Authorization:'Bearer synthetic'},body:JSON.stringify({workspace_id:wid,mode:'write',prompt:'Raporu kaydet.',auto_execute:true})}))
  const b=await res.json()
  assert.equal(res.status,200);assert.equal(writes,0);assert.equal(calls,1);assert.deepEqual(b.proposed_actions,[]);assert.equal(b.applied_run,null)
})
