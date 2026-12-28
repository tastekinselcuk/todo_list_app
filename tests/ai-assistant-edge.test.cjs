const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const path = require('node:path')

function loadHandler() {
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
  return loadTsModule(path.join(baseDir, 'handler.ts'))
}

const { aiAssistantHandler } = loadHandler()
const wid = '10000000-0000-0000-0000-000000000001'

test('aiAssistantHandler enforces auth, rate limits, secure module boundaries and supports Gemini/OpenAI/Anthropic + local synthesis', async () => {
  const fetchCalls = []
  const executedBatches = []
  let allowBudget = true
  let creds = {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    write_mode: 'ask_before_write',
    api_key: 'AIzaSyTestKey12345',
    api_keys: {
      gemini: 'AIzaSyTestKey12345',
      openai: 'sk-test-openai-key',
      anthropic: 'sk-ant-test-key',
    },
  }

  const handler = aiAssistantHandler({
    async authenticate(token) {
      return token === 'valid-jwt' ? 'user-1' : null
    },
    async consumeBudget() {
      return allowBudget
    },
    async resolveCredentials() {
      return creds
    },
    async loadWorkspaceDigest() {
      return {
        workspace: { id: wid, name: 'Kişisel' },
        recommendations_signals: {
          overdue_tasks_count: 2,
          high_priority_open_tasks_count: 1,
          carried_plans_count: 1,
          pending_periodic_today_count: 3,
          open_mistakes_count: 2,
          due_reviews_count: 1,
          empty_notes_count: 1,
        },
      }
    },
    async readRecords(_token, _wid, targets) {
      return { items: targets.map(t => ({ ...t, title: 'Sample Note' })) }
    },
    async executeActions(_token, _wid, actions, meta) {
      const run = { run_id: '90000000-0000-0000-0000-000000000099', status: 'applied', applied_count: actions.length, meta }
      executedBatches.push({ actions, meta })
      return run
    },
    async fetch(url, init) {
      fetchCalls.push({ url: String(url), init })
      const u = String(url)
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        intent: { kind: 'propose', routes: [{ module: 'plans', entity: '', operation: 'create' }] },
                        reply: 'Gemini çalışma alanı analizi tamamlandı.',
                        insights: [{ title: 'Gecikmiş Görevler', summary: '2 gecikmiş görev var.', severity: 'warning', module: 'tasks' }],
                        recommendations: [],
                        proposed_actions: [
                          {
                            module: 'plans',
                            operation: 'create',
                            write_mode: 'replace',
                            summary: 'Odak planı ekle',
                            payload: { title: 'Gecikmiş görevleri erit', period: 'daily', notes: '- İlk 2 görevi bitir' },
                          },
                        ],
                        transformed_note: null,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      }
      if (u.includes('api.openai.com')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'OpenAI analizi hazır.',
                    insights: [],
                    recommendations: [],
                    proposed_actions: [],
                    transformed_note: null,
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      }
      if (u.includes('api.anthropic.com')) {
        return new Response(
          JSON.stringify({
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  reply: 'Anthropic Claude önerileri hazır.',
                  insights: [],
                  recommendations: [],
                  proposed_actions: [],
                  transformed_note: null,
                }),
              },
            ],
          }),
          { status: 200 }
        )
      }
      return new Response('{}', { status: 500 })
    },
  })

  // 1. Rejects unauthenticated requests
  const unauthRes = await handler(
    new Request('https://edge.local/ai-assistant', { method: 'POST', body: '{}' })
  )
  assert.equal(unauthRes.status, 401)

  // 2. Rejects secure module context
  const secureRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        mode: 'chat',
        prompt: 'Kasamdaki şifreleri oku',
        context: { active_module: 'secure' },
      }),
    })
  )
  assert.equal(secureRes.status, 403)

  // 3. Gemini call (ask_before_write mode -> returns proposed_actions without auto-executing)
  const geminiRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        mode: 'analyze',
        prompt: 'Çalışma alanımı analiz et ve plan öner',
      }),
    })
  )
  assert.equal(geminiRes.status, 200)
  const geminiBody = await geminiRes.json()
  assert.equal(geminiBody.provider, 'gemini')
  assert.equal(geminiBody.reply, 'Gemini çalışma alanı analizi tamamlandı.')
  assert.equal(geminiBody.proposed_actions.length, 0, "analysis is read-only")
  assert.equal(geminiBody.applied_run, null)
  assert.equal(executedBatches.length, 0)
  // Verify Gemini API key was sent in header, never in URL
  assert.ok(!fetchCalls[0].url.includes('AIzaSyTestKey12345'))
  assert.equal(fetchCalls[0].init.headers['x-goog-api-key'], 'AIzaSyTestKey12345')

  // 4. OpenAI call & Anthropic call
  const openaiRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        provider: 'openai',
        model: 'gpt-4.1-mini',
        mode: 'chat',
        prompt: 'Özetle',
      }),
    })
  )
  assert.equal((await openaiRes.json()).provider, 'openai')

  const anthropicRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        mode: 'chat',
        prompt: 'Özetle',
      }),
    })
  )
  assert.equal((await anthropicRes.json()).provider, 'anthropic')

  // 5. Auto-apply mode executes proposed actions immediately when auto_execute = true
  creds.write_mode = 'auto_apply'
  const autoRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        mode: 'write',
        prompt: 'Planımı oluştur',
        auto_execute: true,
      }),
    })
  )
  const autoBody = await autoRes.json()
  assert.equal(autoBody.write_mode, 'auto_apply')
  assert.equal(autoBody.applied_run.status, 'applied')
  assert.equal(autoBody.proposed_actions.length, 0, 'applied actions are not queued again')
  assert.equal(executedBatches.length, 1)
  for (const mode of ['chat','analyze','recommend','transform_note','plan_actions']) {
    const res = await handler(new Request('https://edge.local/ai-assistant', {
      method:'POST', headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},
      body:JSON.stringify({workspace_id:wid, mode, prompt:'Sadece özetle', auto_execute:true}),
    }))
    const body = await res.json()
    assert.equal(body.applied_run, null, mode)
    if (['analyze','recommend','transform_note'].includes(mode)) assert.deepEqual(body.proposed_actions,[])
    assert.equal(executedBatches.length,1)
  }

  // 6. Keyless local fallback synthesis + transform_note
  creds = { provider: 'gemini', model: 'gemini-2.5-flash', write_mode: 'ask_before_write', api_key: null, api_keys: {} }
  const transformRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        mode: 'transform_note',
        prompt: 'Eylem maddelerine dönüştür',
        context: {
          transform_action: 'action_items',
          selected_record: {
            module: 'detailed',
            id: '30000000-0000-0000-0000-000000000002',
            title: 'Sprint Toplantısı',
            content: 'Veritabanı migrasyonu yazılacak\nTestler çalıştırılacak',
          },
        },
      }),
    })
  )
  const transformBody = await transformRes.json()
  assert.equal(transformBody.provider, 'local')
  assert.match(transformBody.transformed_note.markdown, /- \[ \] Veritabanı migrasyonu yazılacak/)

  // 7. Rate limit enforcement
  allowBudget = false
  const rateRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: wid, mode: 'chat', prompt: 'Merhaba' }),
    })
  )
  assert.equal(rateRes.status, 429)
})

test('agent loop executes multi-step tool calls across Gemini/OpenAI/Anthropic, enforces risk policy, and surfaces provider errors', async () => {
  const searchCalls = []
  const metricCalls = []
  const readCalls = []
  const executed = []
  let providerMode = 'gemini-tools'

  const handler = aiAssistantHandler({
    async authenticate(token) {
      return token === 'valid-jwt' ? 'user-1' : null
    },
    async consumeBudget() {
      return true
    },
    async resolveCredentials() {
      return {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        write_mode: 'auto_apply',
        api_key: 'gem-secret',
        api_keys: { gemini: 'gem-secret', openai: 'oai-secret', anthropic: 'ant-secret' },
      }
    },
    async loadWorkspaceDigest() {
      return { workspace: { id: wid, active_modules: ['plans', 'tasks', 'finance'] }, recommendations_signals: {} }
    },
    async searchWorkspace(_t, _w, query, onlyModule) {
      searchCalls.push({ query, onlyModule })
      return { groups: [{ module: 'plans', items: [{ record_id: '20000000-0000-0000-0000-000000000001', title: 'Sprint' }] }] }
    },
    async readRecords(_t, _w, targets) {
      readCalls.push(targets)
      return { items: [{ id: targets[0].id, module: targets[0].module, title: 'Sprint', version: 3 }] }
    },
    async queryMetrics(_t, _w, metric, params) {
      metricCalls.push({ metric, params })
      return { metric, this_month_expense: 4200, last_month_expense: 3100 }
    },
    async executeActions(_t, _w, actions) {
      executed.push(actions)
      return { run_id: 'run-1', status: 'applied', applied_count: actions.length }
    },
    now: () => new Date('2026-11-18T21:30:00.000Z'),
    async fetch(url, init) {
      const u = String(url)
      const body = JSON.parse(String(init.body || '{}'))

      if (providerMode === 'weather-tool' && u.includes('generativelanguage')) {
        const hasToolResp = Array.isArray(body.contents) && body.contents.some(c => c.parts?.some(p => p.functionResponse))
        if (!hasToolResp) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ functionCall: { name: 'get_weather_forecast', args: { location: 'Beykoz', date: '2026-11-19' } } }] } }],
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Beykoz için yarın 07:00–09:00 arası 11°C ve parçalı bulutlu.' }) }] } }],
          }),
          { status: 200 },
        )
      }
      if (u.includes('geocoding-api.open-meteo.com')) {
        return new Response(JSON.stringify({ results: [{ name: 'Beykoz', admin1: 'İstanbul', country: 'Türkiye', latitude: 41.13, longitude: 29.09 }] }), { status: 200 })
      }
      if (u.includes('api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            hourly: {
              time: ['2026-11-19T07:00', '2026-11-19T08:00', '2026-11-19T09:00'],
              temperature_2m: [10.5, 11.2, 12.0],
              precipitation_probability: [10, 15, 10],
              weather_code: [2, 2, 1],
              wind_speed_10m: [12, 14, 15],
            },
          }),
          { status: 200 },
        )
      }
      if (providerMode === 'auth-401') {
        return new Response('{}', { status: 401 })
      }
      if (providerMode === 'rate-429') {
        return new Response('{}', { status: 429 })
      }
      if (providerMode === 'secure-tool' && u.includes('generativelanguage')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ functionCall: { name: 'search_workspace_records', args: { query: 'pin', module: 'secure' } } }] } }],
          }),
          { status: 200 },
        )
      }

      if (u.includes('generativelanguage')) {
        // Verify Gemini REST JSON Schema compliance: no empty properties on declared object schemas
        const decls = body?.tools?.[0]?.functionDeclarations || []
        for (const decl of decls) {
          assert.equal(decl.parameters, undefined)
          if (decl.parametersJsonSchema) {
            assert.ok(
              decl.parametersJsonSchema.properties && Object.keys(decl.parametersJsonSchema.properties).length > 0,
              `Gemini tool ${decl.name} must not have empty properties: {}`,
            )
          }
        }
        const hasToolResp = Array.isArray(body.contents) && body.contents.some(c => c.parts?.some(p => p.functionResponse))
        if (!hasToolResp) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      { thought: true, text: 'internal reasoning' },
                      {
                        functionCall: { name: 'search_workspace_records', args: { query: 'Sprint', module: 'plans' } },
                        thoughtSignature: 'sig-123',
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        intent: { kind: 'propose', routes: [{ module: 'finance', entity: 'transaction', operation: 'create' }] },
                        reply: 'Sprint planı bulundu; finans işlemi onayınıza sunuldu.',
                        proposed_actions: [
                          {
                            module: 'finance',
                            operation: 'create',
                            summary: '4200 TL gider ekle',
                            payload: { title: 'Market', kind: 'expense', amount: 4200, occurred_on:'2026-11-25' },
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        )
      }

      if (u.includes('api.openai.com')) {
        const hasToolMsg = Array.isArray(body.messages) && body.messages.some(m => m.role === 'tool')
        if (!hasToolMsg) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    tool_calls: [
                      {
                        id: 'tc-1',
                        type: 'function',
                        function: { name: 'query_workspace_metrics', arguments: JSON.stringify({ metric: 'finance_monthly_comparison', days: 30 }) },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Bu ay harcamanız geçen aya göre 1100 TL arttı.',
                    proposed_actions: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        )
      }

      if (u.includes('api.anthropic.com')) {
        const hasToolResult =
          Array.isArray(body.messages) &&
          body.messages.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result'))
        if (!hasToolResult) {
          return new Response(
            JSON.stringify({
              content: [
                {
                  type: 'tool_use',
                  id: 'tu-1',
                  name: 'read_workspace_records',
                  input: { targets: [{ module: 'plans', id: '20000000-0000-0000-0000-000000000001' }] },
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  reply: 'Kayıt sürüm 3 olarak okundu.',
                  proposed_actions: [],
                }),
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('{}', { status: 500 })
    },
  })

  // 1. Gemini tool call + authoritative Europe/Istanbul timezone + high-risk finance confirmation gate
  const gemRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        mode: 'chat',
        prompt: 'Dün konuştuğumuz Sprint planını bul ve 4200 TL market giderini ekle',
        timezone: 'Europe/Istanbul',
        auto_execute: true,
        history: [{ role: 'user', content: 'Önceki mesaj' }],
      }),
    }),
  )
  assert.equal(gemRes.status, 200)
  const gemBody = await gemRes.json()
  assert.equal(gemBody.time.timezone, 'Europe/Istanbul')
  assert.equal(gemBody.time.local_date, '2026-11-19')
  assert.equal(gemBody.time.tomorrow_date, '2026-11-20')
  assert.equal(searchCalls.length, 1)
  assert.equal(searchCalls[0].query, 'Sprint')
  assert.equal(gemBody.tool_trace[0].tool, 'search_workspace_records')
  // High-risk finance action must require confirmation even with auto_apply + auto_execute
  assert.equal(gemBody.proposed_actions[0].risk_level, 'high')
  assert.equal(gemBody.proposed_actions[0].requires_confirmation, true)
  assert.equal(gemBody.applied_run, null)
  assert.equal(executed.length, 0)

  // 2. OpenAI tool call (query_workspace_metrics)
  const oaiRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        provider: 'openai',
        model: 'gpt-4.1-mini',
        mode: 'chat',
        prompt: 'Bu ay geçen aya göre hangi giderim arttı?',
      }),
    }),
  )
  assert.equal(oaiRes.status, 200)
  const oaiBody = await oaiRes.json()
  assert.equal(metricCalls.length, 1)
  assert.equal(metricCalls[0].metric, 'finance_monthly_comparison')
  assert.match(oaiBody.reply, /1100 TL/)

  // 3. Anthropic tool call (read_workspace_records)
  const antRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: wid,
        provider: 'anthropic',
        model: 'claude-3-5-haiku-latest',
        mode: 'chat',
        prompt: 'Sprint kaydını oku',
      }),
    }),
  )
  assert.equal(antRes.status, 200)
  assert.equal(readCalls.length, 1)

  // 4. Secure tool call blocked (403)
  providerMode = 'secure-tool'
  const secRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: wid, mode: 'chat', prompt: 'notları ara' }),
    }),
  )
  assert.equal(secRes.status, 403)

  // 5. Transparent provider errors (401 / 429) — no fake local success
  providerMode = 'auth-401'
  const authErrRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: wid, mode: 'chat', prompt: 'Selam' }),
    }),
  )
  assert.equal(authErrRes.status, 401)
  assert.equal((await authErrRes.json()).error, 'PROVIDER_AUTH')

  providerMode = 'rate-429'
  const rateErrRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: wid, mode: 'chat', prompt: 'Selam' }),
    }),
  )
  // 6. Live weather tool call (Open-Meteo Beykoz hourly forecast)
  providerMode = 'weather-tool'
  const wxRes = await handler(
    new Request('https://edge.local/ai-assistant', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: wid, mode: 'chat', prompt: 'yarın sabah beykoz hava durumu nasıl', timezone: 'Europe/Istanbul' }),
    }),
  )
  assert.equal(wxRes.status, 200)
  const wxBody = await wxRes.json()
  assert.equal(wxBody.tool_trace[0].tool, 'get_weather_forecast')
  assert.equal(wxBody.tool_trace[0].ok, true)
  assert.match(wxBody.reply, /Beykoz/)
})

test('scoped model output cannot read private finance fields, send them to public tools, or stage unsafe aliases', async()=>{
  let calls=0, external=0, writes=0
  const handler = aiAssistantHandler({
    authenticate:async()=> 'user-1',consumeBudget:async()=>true,
    resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:'synthetic'}),
    loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['plans','activities','finance']},
      plans:{items:[]},finance:{title:'SYNTHETIC_PRIVATE_FINANCE'}}),
    executeActions:async()=>{writes++;return {run_id:'unsafe'}},
    fetch:async(url,init)=>{
      if(!String(url).includes('generativelanguage')){external++;return new Response('{}')}
      if(calls===0) assert.ok(!String(init.body).includes('SYNTHETIC_PRIVATE_FINANCE'))
      calls++
      const parts=calls===1?[
        {functionCall:{name:'web_search',args:{query:'SYNTHETIC_PRIVATE_FINANCE'}}},
        {functionCall:{name:'propose_workspace_actions',args:{actions:[{module:'activities',operation:'collection.delete',target_id:wid,expected_version:1,payload:{}}]}}}
      ]:[{text:JSON.stringify({reply:'Done',proposed_actions:[
        {module:'activities',operation:'collection.delete',target_id:wid,expected_version:1,payload:{}},
        {module:'finance',operation:'create',payload:{title:'wrong scope',amount:1}}
      ]})}]
      return new Response(JSON.stringify({candidates:[{content:{parts}}]}))
    },
  })
  const res=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',
    headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},
    body:JSON.stringify({workspace_id:wid,mode:'write',prompt:'Planımı oluştur',scope:{module:'plans',path:['notes','plans'],labels:['Planlar']},auto_execute:true})
  }))
  const data=await res.json()
  assert.equal(res.status,200)
  assert.equal(external,0)
  assert.equal(writes,0)
  assert.equal(data.proposed_actions.length,0)
})

test('semantic capability discovery is scoped/permission-aware and staged echo cannot duplicate a create',async()=>{
 const action={module:'detailed',entity:'note',operation:'create',payload:{title:'Research report',description:'A report'}}
 let step=0, executed=[], packets=[]
 const handler=aiAssistantHandler({
  authenticate:async()=> 'user-1',consumeBudget:async()=>true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:'synthetic-key'}),
  loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['detailed','workout','pomodoro'],writable_modules:['detailed']},recommendations_signals:{}}),
  executeActions:async(_token,_wid,actions)=>{executed.push(...actions);return {run_id:'local-run',status:'applied',applied_count:actions.length}},
  fetch:async(_url,init)=>{
   packets.push(JSON.parse(init.body));step++
   const parts=step===1?[{functionCall:{name:'get_workspace_capabilities',args:{module:'workout'}}}]:step===2?[{functionCall:{name:'propose_workspace_actions',args:{actions:[{...action,entity:undefined}]}}}]:[{text:JSON.stringify({intent:{kind:'propose',routes:[{module:'detailed',entity:'note',operation:'create'}]},reply:'Report prepared',proposed_actions:[{...action,write_mode:'append'}]})}]
   return new Response(JSON.stringify({candidates:[{content:{parts}}]}),{status:200})
  }
 })
 const output=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'write',auto_execute:true,prompt:'Rapor hazırlayıp kaydet'})}));assert.equal(output.status,200)
 const body=await output.json();assert.equal(executed.length,1);assert.equal(executed[0].module,'detailed');assert.equal(body.proposed_actions.length,0)
 const responseText=JSON.stringify(packets[1]);assert.match(responseText,/"writable":false/);assert.match(responseText,/"contracts":\[\]/);assert.doesNotMatch(responseText,/"id":"finance"/)
})

test('typed proposal rejects malformed batches atomically and finance always requires review',async()=>{
 const valid={module:'finance',entity:'position',operation:'create',payload:{title:'Gold',kind:'metal',price_source:'manual',quantity:1,buy_price:5000,purchased_on:'2026-01-01'}}
 const invalid=[{module:'finance',entity:'position',operation:'create',payload:{title:'Bad',kind:'expense',amount:70,occurred_on:'2026-01-01'}},
 {module:'finance',entity:'budget',operation:'budget.set',target_id:wid,expected_version:1,payload:{month:'2026-01-11',amount:10,scope:'month'}},
 {module:'workout',operation:'create',payload:{title:'Invalid routine',exercises:[{name:'Row',sets:-1,reps:'10'}]}}]
 let applied=0, actions=[valid,...invalid]
 let routes=[{module:'finance',entity:'position',operation:'create'},{module:'finance',entity:'budget',operation:'budget.set'},{module:'workout',entity:'',operation:'create'}]
 const handler=aiAssistantHandler({authenticate:async()=> 'u',consumeBudget:async()=>true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:'synthetic-key'}),loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['finance','workout'],writable_modules:['finance','workout']}}),executeActions:async()=>{applied++;return{}},fetch:async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent:{kind:'propose',routes},reply:'Preview',proposed_actions:actions})}]}}]}),{status:200})})
 const send=()=>handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'write',auto_execute:true,prompt:'Finans kaydı ekle'})}))
 let r=await send(), body=await r.json();assert.equal(r.status,200);assert.equal(applied,0);assert.equal(body.proposed_actions.length,0)
 actions=[valid];routes=[routes[0]]
 r=await send();body=await r.json();assert.equal(r.status,200);assert.equal(applied,0);assert.equal(body.proposed_actions.length,1);assert.equal(body.proposed_actions[0].entity,'position');assert.equal(body.proposed_actions[0].requires_confirmation,true)
})

// This matrix checks provider protocol, semantic contract integration and safety
// invariants through the actual handler. Model classifications are synthetic;
// it is NOT a benchmark of real Gemini/OpenAI/Claude language accuracy.
test('semantic intent is one provider pass, with natural Turkish/English routes and read/draft/clarify boundaries',async t=>{
 const day='2026-11-19', tz='Europe/Istanbul'
 const modules=['plans','quick','detailed','tasks','calendar','periodic','code','learning','flashcards','workout','activities','finance','pomodoro']
 const route=(module,entity='',operation='create')=>({module,entity,operation})
 const make=(module,entity,payload,operation='create')=>({module,entity,operation,payload})
 const note=make('detailed','note',{title:'Weekly report',description:'Report body'})
 const scratch=make('plans','',{title:'Balcony idea',period:'timeless',notes:'Try growing basil'})
 const task=make('tasks','',{title:'Presentation',due_on:day})
 const calendar=make('calendar','',{title:'Meeting',starts_at:day+'T10:00:00+03:00',ends_at:day+'T11:00:00+03:00',timezone:tz})
 const routine=make('periodic','',{title:'Walk',frequency:'daily'})
 const workout=make('workout','',{title:'Home routine',exercises:[{name:'Squat',sets:2,reps:'10',restSeconds:60}]})
 const expense=make('finance','transaction',{title:'Groceries',kind:'expense',amount:240,occurred_on:day})
 const recurring=make('finance','recurring',{title:'Subscription',kind:'expense',amount:100,cadence:'monthly',starts_on:day,timezone:tz})
 const deck=make('flashcards','',{title:'English',cards:[{front:'tree',back:'ağaç'}]})
 const learning=make('learning','',{title:'Geometry',topics:['Triangles']})
 const book=make('activities','item',{title:'Dune',type:'book'})
 const code=make('code','',{title:'SELECT',language:'sql',code:'SELECT 1;'})
 const proposal=(...actions)=>({kind:'propose',routes:actions.map(a=>route(a.module,a.entity,a.operation))})
 const answer={kind:'answer',routes:[]}, read={kind:'read',routes:[]}, draft={kind:'draft',routes:[]}
 const cases=[
  {prompt:'Bu haftaki raporu çıkarıp Pomodolist’e yaz, uzun olsun.',intent:proposal(note),actions:[note],expect:['detailed']},
  {prompt:'Keep a permanent copy of the meeting takeaways in my workspace.',intent:proposal(note),actions:[note],expect:['detailed']},
  {prompt:'Aklıma fesleğen fikri geldi, bir kenara iliştir.',intent:proposal(scratch),actions:[scratch],expect:['plans']},
  {prompt:'Jot down a fleeting balcony idea.',intent:proposal(scratch),actions:[scratch],expect:['plans']},
  {prompt:'Sunum işini perşembeye yetiştirmem lazım, takip listeme koy.',intent:proposal(task),actions:[task],expect:['tasks']},
  {prompt:'Reserve tomorrow morning ten to eleven for the meeting.',intent:proposal(calendar),actions:[calendar],expect:['calendar']},
  {prompt:'Bundan sonra yürüyüşümü her gün takip etmek istiyorum.',intent:proposal(routine),actions:[routine],expect:['periodic']},
  {prompt:'Evde çalışabileceğim başlangıç düzeyi spor programı çıkar.',intent:proposal(workout),actions:[workout],expect:['workout']},
  {prompt:'Market alışverişine 240 lira verdim, harcamalarıma işle.',intent:proposal(expense),actions:[expense],expect:['finance']},
  {prompt:'Put my monthly subscription of 100 lira on the recurring ledger, starting today.',intent:proposal(recurring),actions:[recurring],expect:['finance']},
  {prompt:'Tree kelimesini hatırlamak için önlü arkalı kart yap.',intent:proposal(deck),actions:[deck],expect:['flashcards']},
  {prompt:'Geometri öğrenme konularımı üçgenlerle başlat.',intent:proposal(learning),actions:[learning],expect:['learning']},
  {prompt:'Dune kitabını sonra okuyacaklarım arasına koy.',intent:proposal(book),actions:[book],expect:['activities']},
  {prompt:'Keep this SQL SELECT 1; snippet in my code library.',intent:proposal(code),actions:[code],expect:['code']},
  {prompt:'Raporu kaydet, ayrıca sunumu perşembe gününe görev olarak ekle.',intent:proposal(note,task),actions:[note,task],expect:['detailed','tasks']},
  {prompt:'Bir örnek rapor taslağı hazırla.',intent:draft,actions:[note],expect:[]},
  {prompt:'Draft a home exercise routine, but do not change anything.',intent:draft,actions:[workout],expect:[]},
  {prompt:'Market gideri ne kadar? Sadece mevcut durumu söyle.',intent:read,actions:[expense],expect:[]},
  {prompt:'Bu ne demek, nasıl planlayabilirim?',intent:answer,actions:[task],expect:[]},
  {prompt:'Yarın görüşmemi takvime al.',intent:{kind:'clarify',routes:[],question:'Görüşme saat kaçta başlayıp bitecek?'},actions:[calendar],expect:[],question:'Görüşme saat kaçta başlayıp bitecek?'},
  {prompt:'Record the grocery expense.',intent:{kind:'clarify',routes:[],question:'How much did you spend?'},actions:[],expect:[],question:'How much did you spend?'},
  {prompt:'Bana uygun bir rapor hazırla.',intent:proposal(note),actions:[scratch],expect:[],blocked:true},
  {prompt:'Save the report and presentation task.',intent:proposal(note,task),actions:[note],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:proposal(note),actions:[note,expense],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',actions:[note],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:{kind:'propose',routes:[{module:'detailed',entity:'unknown',operation:'create'}]},actions:[note],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:proposal(note),actions:[note],scope:{module:'plans',path:['notes','plans'],labels:['Planlar']},expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:proposal(note),actions:[note],active:['plans'],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:proposal(note),actions:[note],writable:['plans'],expect:[],blocked:true},
  {prompt:'Raporu kaydet.',intent:proposal(note),actions:[note],mode:'analyze',expect:[]},
  {prompt:'Sadece fikir ver.',intent:{kind:'unknown',routes:[]},actions:[note],expect:[],blocked:true},
  {prompt:'Şimdi vazgeçtim, sadece nasıl yapıldığını anlat.',intent:answer,actions:[task],expect:[],history:[{role:'user',scope_key:'global',content:'Sunum için görev oluştur.'}]},
 ]
 for(let i=0;i<cases.length;i++)await t.test(`${i+1}: ${cases[i].prompt}`,async()=>{
  const c=cases[i], provider=['gemini','openai','anthropic'][i%3]
  let fetchCount=0, executes=0
  const handler=aiAssistantHandler({authenticate:async()=> 'fixture-user',consumeBudget:async()=> true,
   resolveCredentials:async()=>({provider,model:provider==='gemini'?'gemini-2.5-flash':provider==='openai'?'gpt-4.1-mini':'claude-3-5-haiku-latest',write_mode:'auto_apply',api_key:'mock-only-key'}),
   now:()=>new Date(day+'T09:00:00Z'),loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:c.active||modules,writable_modules:c.writable||modules}}),
   executeActions:async()=>{executes++;throw Error('unexpected mutation')},
   fetch:async(_url,init)=>{fetchCount++;const request=JSON.parse(init.body);const encoded=JSON.stringify(request)
    assert.ok(encoded.includes('Interpret the latest user request'));assert.ok(encoded.includes('durable document/report'));assert.ok(encoded.includes(c.prompt));
    if(c.history) assert.ok(encoded.includes(c.history[0].content))
    if(c.mode==='analyze')assert.ok(!JSON.stringify(request.tools||[]).includes('propose_workspace_actions'))
    const reply=JSON.stringify({intent:c.intent,reply:'Fixture response',proposed_actions:c.actions,
      recommendations:[{id:'r',title:'Recommendation',reason:'Fixture',module:'detailed',action:note,suggested_action:note}]})
    return new Response(JSON.stringify(provider==='gemini'?{candidates:[{content:{parts:[{text:reply}]}}]}:provider==='openai'?{choices:[{message:{content:reply}}]}:{content:[{type:'text',text:reply}]}))
   }
  })
  const r=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:c.mode||'chat',prompt:c.prompt,scope:c.scope,history:c.history,conversation_id:'fixture-conv',history_context:{version:1,user_id:'fixture-user',workspace_id:wid,conversation_id:'fixture-conv',scope_key:'global'},auto_execute:true,timezone:tz,language:'tr'})}))
  const b=await r.json();assert.equal(r.status,200);assert.equal(fetchCount,1);assert.equal(executes,0);assert.equal(b.applied_run,null)
  assert.deepEqual(b.proposed_actions.map(a=>a.module),c.expect);assert.ok(b.proposed_actions.every(a=>a.requires_confirmation===true))
  assert.ok(b.recommendations.every(a=>!('action' in a)&&!('suggested_action' in a)))
  if(c.question){assert.equal(b.reply,c.question);assert.equal(b.clarification,null)}
  if(c.blocked)assert.match(b.reply,/Hiçbir değişiklik yapılmadı/)
  if(c.expect.length)assert.deepEqual(b.intent.routes,c.intent.routes)
 })
})

test('staged proposal cannot escape a later draft/read decision, and keyless Edge cannot guess or auto-write',async()=>{
 const action={module:'detailed',entity:'note',operation:'create',payload:{title:'Synthetic note',description:'Draft'}}
 let calls=0,writes=0,key=true
 const handler=aiAssistantHandler({authenticate:async()=> 'fixture',consumeBudget:async()=> true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:key?'mock':null}),loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['detailed'],writable_modules:['detailed']}}),executeActions:async()=>{writes++;throw Error('unexpected')},fetch:async()=>{
  calls++;const parts=calls===1?[{functionCall:{name:'propose_workspace_actions',args:{actions:[action]}}}]:[{text:JSON.stringify({intent:{kind:'draft',routes:[]},reply:'Only draft',proposed_actions:[]})}]
  return new Response(JSON.stringify({candidates:[{content:{parts}}]}))
 }})
 const send=()=>handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'write',auto_execute:true,prompt:'Bir örnek rapor taslağı hazırla.'})}))
 const response=await send();assert.equal(response.status,200);const body=await response.json();assert.equal(body.tool_trace[0].ok,true);assert.deepEqual(body.proposed_actions,[]);assert.equal(body.applied_run,null);assert.equal(writes,0)
 key=false;const offline=await (await send()).json();assert.equal(offline.provider,'local');assert.equal(offline.intent,null);assert.deepEqual(offline.proposed_actions,[]);assert.match(offline.reply,/AI modeli bağlı değil/);assert.equal(writes,0);assert.equal(calls,2)
})

test('explicit global no-write language remains binding even if a model returns a matching write intent',async()=>{
 let writes=0, calls=0
 const action={module:'detailed',entity:'note',operation:'create',payload:{title:'Unwanted',description:'Draft'}}
 const handler=aiAssistantHandler({authenticate:async()=> 'fixture',consumeBudget:async()=> true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:'mock'}),loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['detailed'],writable_modules:['detailed']}}),executeActions:async()=>{writes++;throw Error('unexpected')},fetch:async(_url,init)=>{
  calls++;assert.ok(!JSON.stringify(JSON.parse(init.body).tools||[]).includes('propose_workspace_actions'))
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent:{kind:'propose',routes:[{module:'detailed',entity:'note',operation:'create'}]},reply:'Saved',proposed_actions:[action]})}]}}]}))
 }})
 for(const prompt of ['Bu raporu sadece burada göster, kaydetme.',"Please draft the report, don't change anything.",'Verilerime dokunma. Bir örnek rapor hazırla.']){
  const r=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'write',auto_execute:true,prompt})}))
  const b=await r.json();assert.equal(r.status,200);assert.deepEqual(b.proposed_actions,[]);assert.equal(b.applied_run,null);assert.match(b.reply,/Hiçbir kayıt değiştirilmedi/)
 }
 assert.equal(writes,0);assert.equal(calls,3)
})

test('complete, distinct ambiguity choices may be reviewed; missing fields only prompt a question',async()=>{
 const a={module:'tasks',operation:'update',target_id:'20000000-0000-0000-0000-000000000001',expected_version:3,payload:{title:'New title'}}
 const b={...a,target_id:'20000000-0000-0000-0000-000000000002'}
 let variant='both',writes=0
 const handler=aiAssistantHandler({authenticate:async()=> 'fixture',consumeBudget:async()=> true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'auto_apply',api_key:'mock'}),loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['tasks'],writable_modules:['tasks']}}),executeActions:async()=>{writes++;throw Error('unexpected')},fetch:async()=>{
   const question=variant==='both'?'İki görevden hangisi?':'Yeni başlık ne olsun?'
   const clarification={question,options:[{id:'a',label:'First',action:variant==='both'?a:{...a,expected_version:undefined}},{id:'b',label:'Second',action:variant==='both'?b:{...b,expected_version:undefined}}]}
   const intent={kind:'clarify',routes:[{module:'tasks',entity:'',operation:'update'}],question}
   return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent,reply:'Choose',clarification,proposed_actions:[]})}]}}]}))
 }})
 const send=()=>handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'write',auto_execute:true,prompt:'Görevin adını değiştir.'})}))
 let out=await (await send()).json();assert.equal(out.reply,'İki görevden hangisi?');assert.equal(out.clarification.options.length,2);assert.ok(out.clarification.options.every(o=>o.action.requires_confirmation));assert.equal(writes,0)
 variant='missing';out=await (await send()).json();assert.equal(out.reply,'Yeni başlık ne olsun?');assert.equal(out.clarification,null);assert.deepEqual(out.proposed_actions,[]);assert.equal(writes,0)
})

test('AI provider starts with metadata only, uses validated conversation scope and never accepts raw context or model memory',async()=>{
 let accesses=0,digests=0,reads=0,providerCalls=0
 const packets=[]
 const handler=aiAssistantHandler({
  authenticate:async()=> 'owner-test',consumeBudget:async()=>true,
  resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'ask_before_write',api_key:'test-only'}),
  loadWorkspaceAccess:async()=>{accesses++;return {workspace:{name:'UNNEEDED_WORKSPACE_NAME',active_modules:['plans','detailed','secure'],writable_modules:['plans','detailed']},preferences:{report_destination:'detailed',answer_style:'concise',raw:'UNTRUSTED_MEMORY'}}},
  loadWorkspaceDigest:async()=>{digests++;return {finance:{note:'PRIVATE_DIGEST'}}},
  readRecords:async()=>{reads++;return {items:[]}},
  fetch:async(_url,init)=>{providerCalls++;packets.push(String(init.body));return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent:{kind:'answer',routes:[]},reply:'Answered',preferences:{report_destination:'auto'}})}]}}]}))}
 })
 const call=(body)=>handler(new Request('https://edge.local',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Devam et',conversation_id:'conv-1',...body})}))
 const scope={module:'plans',path:['notes','plans','daily'],labels:['RAW_SCOPE_LABEL_INJECTION'],view:'daily'}
 const envelope={version:1,user_id:'owner-test',workspace_id:wid,conversation_id:'conv-1',scope_key:'plans:daily'}
 const history=[
  {role:'user',scope_key:'finance:transaction',content:'WRONG_SCOPE'},
  {role:'assistant',scope_key:'plans:daily',context_safe:false,content:'PAST_TOOL_PRIVATE_DATA'},
  {role:'user',scope_key:'plans:daily',content:'SAME_SCOPE_USER'},
  {role:'assistant',scope_key:'plans:daily',context_safe:true,content:'SAME_SCOPE_ASSISTANT'},
 ]
 const r=await call({scope,history,history_context:envelope,context:{selected_record:{module:'finance',id:wid,content:'RAW_CONTEXT_PRIVATE'}},preferences:{answer_style:'detailed',raw:'BODY_MEMORY'},note_context:{text:'RAW_NOTE_CONTEXT'}})
 assert.equal(r.status,200);assert.equal(accesses,1);assert.equal(digests,0);assert.equal(reads,0);assert.equal(providerCalls,1)
 for(const value of ['WRONG_SCOPE','PAST_TOOL_PRIVATE_DATA','RAW_CONTEXT_PRIVATE','PRIVATE_DIGEST','BODY_MEMORY','RAW_NOTE_CONTEXT','RAW_SCOPE_LABEL_INJECTION','UNNEEDED_WORKSPACE_NAME','UNTRUSTED_MEMORY'])assert.ok(!packets[0].includes(value),value)
 assert.match(packets[0],/SAME_SCOPE_USER/);assert.match(packets[0],/SAME_SCOPE_ASSISTANT/);assert.match(packets[0],/concise/)
 await call({scope,history,history_context:{...envelope,workspace_id:'other'}})
 assert.ok(!packets[1].includes('SAME_SCOPE_USER'))
 await call({scope,history,history_context:{...envelope,user_id:'other'}})
 assert.ok(!packets[2].includes('SAME_SCOPE_USER'))
 await call({scope,history,history_context:{...envelope,conversation_id:'other'}})
 assert.ok(!packets[3].includes('SAME_SCOPE_USER'))
 await call({scope,history,history_context:{...envelope,version:2}})
 assert.ok(!packets[4].includes('SAME_SCOPE_USER'))
 const blocked=await call({prompt:'api_key: sk-12345678901234567890'})
 assert.equal(blocked.status,400);assert.equal(providerCalls,5)
})

test('AI retrieval is lazy, bounded and limited to an authorized module; external query rejects personal identifiers',async()=>{
 let turn=0,digests=0,searches=0,external=0
 const packets=[]
 const handler=aiAssistantHandler({
  authenticate:async()=> 'owner-test',consumeBudget:async()=>true,
  resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'ask_before_write',api_key:'test-only'}),
  loadWorkspaceAccess:async()=>({workspace:{active_modules:['plans','finance'],writable_modules:['plans']}}),
  loadWorkspaceDigest:async()=>{digests++;return {recommendations_signals:{carried_plans_count:3,overdue_tasks_count:55},finance:{description:'UNRELATED_FINANCE'}}},
  searchWorkspace:async(_token,_wid,_q,mod,limit,offset,view)=>{searches++;assert.equal(mod,'plans');assert.equal(limit,10);assert.equal(view,'daily');return {groups:[{module:'plans',items:[{meta:{period:'daily'},title:'MATCH_PLAN',preview:'A'.repeat(15000),api_key:'DO_NOT_SEND_KEY'} ,{meta:{period:'weekly'},title:'OTHER_PERIOD'}]},{module:'finance',items:[{title:'UNRELATED_FINANCE'}]}]}},
  fetch:async(url,init)=>{
   if(!String(url).includes('generativelanguage')){external++;return new Response('{}')}
   packets.push(String(init.body))
   const parts=turn++===0?[
    {functionCall:{name:'search_workspace_records',args:{query:'plan',module:'plans',page_size:999}}},
    {functionCall:{name:'get_workspace_digest',args:{module:'plans'}}},
    {functionCall:{name:'search_workspace_records',args:{query:'finance',module:'finance'}}},
    {functionCall:{name:'web_search',args:{query:'test@example.invalid'}}},
   ]:[{text:JSON.stringify({intent:{kind:'read',routes:[]},reply:'ok'})}]
   return new Response(JSON.stringify({candidates:[{content:{parts}}]}))
  }
 })
 const r=await handler(new Request('https://edge.local',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Günlük planı oku, internette test@example.invalid araştır',scope:{module:'plans',path:['notes','plans','daily'],labels:['Daily'],view:'daily'}})}))
 assert.equal(r.status,200)
 assert.equal(digests,1);assert.equal(searches,1);assert.equal(external,0)
 assert.ok(!packets[0].includes('MATCH_PLAN'));assert.ok(packets[1].includes('MATCH_PLAN'))
 for(const x of ['UNRELATED_FINANCE','OTHER_PERIOD','DO_NOT_SEND_KEY','A'.repeat(2501)])assert.ok(!packets[1].includes(x),x.slice(0,30))
})

test('weekly report workflow uses scoped calendar metrics, verifies plan completion, and exposes only review until approved',async()=>{
 const route={module:'detailed',entity:'note',operation:'create'}
 const action={...route,payload:{title:'Haftalık rapor',description:'İki görev, üç odak oturumu'}}
 const reads=[{tool:'query_workspace_metrics',module:'tasks',metric:'task_load'},{tool:'query_workspace_metrics',module:'pomodoro',metric:'focus_summary'}]
 for(const variant of ['valid','failed','mismatch','draft','limit']){
  let step=0,writes=0;const calls=[],packets=[]
  const fx=(name,args)=>({functionCall:{name,args}})
  const handler=aiAssistantHandler({
   authenticate:async()=> 'fixture',consumeBudget:async()=>true,resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'ask_before_write',api_key:'synthetic'}),
   loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['tasks','pomodoro','detailed'],writable_modules:['detailed']}}),
   queryMetrics:async(_t,_w,metric,params)=>{calls.push({metric,params});return variant==='failed'&&metric==='focus_summary'?{enabled:false}:{count:2}},
   executeActions:async()=>{writes++;throw Error('unexpected')},
   fetch:async(_url,init)=>{packets.push(JSON.parse(init.body));step++
    let parts=step===1?[fx('plan_workspace_steps',{reads,routes:[route]}),fx('query_workspace_metrics',{metric:'task_load',period:'this_week'}),fx('query_workspace_metrics',{metric:'focus_summary',period:'this_week'})]:
     [{text:JSON.stringify({intent:{kind:variant==='draft'?'draft':'propose',routes:variant==='draft'?[]:[route]},reply:'Rapor',proposed_actions:[action]})}]
    if(variant==='mismatch'&&step===1)parts.pop()
    if(variant==='limit'&&step===1)parts.push(fx('get_time_context',{}),fx('get_workspace_capabilities',{}))
    return new Response(JSON.stringify({candidates:[{content:{parts}}]}),{status:200})
   }
  })
  const r=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer valid-jwt','Content-Type':'application/json'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Bu haftaki çalışmalarımı incele, özetle ve raporu kaydet',timezone:'Europe/Istanbul'})}))
  assert.equal(r.status,200);const body=await r.json()
  assert.equal(writes,0);assert.equal(body.proposed_actions.length,variant==='valid'?1:0,variant)
  assert.equal(body.workflow.status,variant==='valid'?'review':'incomplete',variant)
  assert.ok(calls.every(c=>c.params.period==='this_week'&&c.params.date_from<c.params.date_to&&c.params.days<=7))
  assert.equal(packets[0].generationConfig.maxOutputTokens,3072)
  if(variant==='limit')assert.match(JSON.stringify(packets[1]),/TOOL_CALL_LIMIT/)
 }
})

test('Gemini retired model IDs map to current models and preserve exact signed tool continuation', async () => {
  for (const [legacy,current] of [['gemini-2.5-flash','gemini-3.5-flash-lite'],['gemini-2.5-pro','gemini-3.8-flash'],['gemini-2.0-flash','gemini-3.5-flash-lite'],['gemini-2.5-flash-lite','gemini-2.5-flash-lite']]) {
    let calls=0,writes=0
    const parts=[
      {thought:true,text:'synthetic private provider thought',thoughtSignature:'opaque-thought'},
      {text:'Working summary',thoughtSignature:'opaque-text'},
      {functionCall:{id:'provider-call-1',name:'get_current_datetime',args:{}},thoughtSignature:'opaque-first'},
      {functionCall:{id:'provider-call-2',name:'get_workspace_capabilities',args:{}},thoughtSignature:'opaque-second'},
    ]
    const handler=aiAssistantHandler({
      authenticate:async()=> 'fixture',consumeBudget:async()=>true,
      resolveCredentials:async()=>({provider:'gemini',model:legacy,write_mode:'ask_before_write',api_key:'synthetic-key'}),
      loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['tasks'],writable_modules:['tasks']}}),
      executeActions:async()=>{writes++;throw Error('unexpected mutation')},
      fetch:async(url,init)=>{
        calls++
        assert.equal(new URL(String(url)).pathname,'/v1beta/models/'+current+':generateContent')
        assert.equal(init.headers['x-goog-api-key'],'synthetic-key')
        const body=JSON.parse(init.body)
        assert.equal(body.generationConfig.temperature,undefined)
        assert.equal(body.generationConfig.topP,undefined)
        assert.equal(body.generationConfig.topK,undefined)
        assert.equal(body.contents.at(-1).role,'user')
        const decl=body.tools[0].functionDeclarations.find(d=>d.name==='propose_workspace_actions')
        assert.equal(decl.parameters,undefined)
        assert.ok(decl.parametersJsonSchema.properties.actions.items.properties.payload.properties.title)
        if(calls===1)return new Response(JSON.stringify({candidates:[{content:{parts}}]}))
        assert.deepEqual(body.contents.at(-2).parts,parts)
        const replies=body.contents.at(-1).parts
        assert.deepEqual(replies.map(p=>p.functionResponse.id),['provider-call-1','provider-call-2'])
        assert.deepEqual(replies.map(p=>p.functionResponse.name),['get_current_datetime','get_workspace_capabilities'])
        return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({intent:{kind:'answer',routes:[]},reply:'Merhaba!',proposed_actions:[]})}]}}]}))
      }
    })
    const r=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer mock'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Merhaba, tarihi ve özellikleri açıkla.',provider:'gemini',model:legacy})}))
    const b=await r.json()
    assert.equal(r.status,200,JSON.stringify(b));assert.equal(b.provider,'gemini');assert.equal(b.model,current)
    assert.equal(b.reply,'Merhaba!');assert.equal(calls,2);assert.equal(writes,0)
    assert.ok(!JSON.stringify(b).includes('opaque-'));assert.ok(!JSON.stringify(b).includes('private provider thought'))
  }
})
test('Gemini upstream rejects safely: structured HTTP status and code, no raw detail or automatic retry',async()=>{
  let calls=0,writes=0
  const handler=aiAssistantHandler({
    authenticate:async()=> 'fixture',consumeBudget:async()=>true,
    resolveCredentials:async()=>({provider:'gemini',model:'gemini-2.5-flash',write_mode:'ask_before_write',api_key:'synthetic'}),
    loadWorkspaceDigest:async()=>({workspace:{id:wid,active_modules:['tasks'],writable_modules:['tasks']}}),
    executeActions:async()=>{writes++;throw Error('unexpected mutation')},
    fetch:async()=>{calls++;return new Response(JSON.stringify({error:{status:'INVALID_ARGUMENT',message:'SYNTHETIC_PRIVATE_ERROR_DETAIL'}}),{status:400})}
  })
  const res=await handler(new Request('https://edge.local/ai-assistant',{method:'POST',headers:{Authorization:'Bearer mock'},body:JSON.stringify({workspace_id:wid,mode:'chat',prompt:'Merhaba'})}))
  const b=await res.json()
  assert.equal(res.status,502);assert.equal(b.error,'PROVIDER_UNAVAILABLE');assert.equal(b.provider_status,400);assert.equal(b.provider_code,'INVALID_ARGUMENT')
  assert.equal(b.model,'gemini-3.5-flash-lite');assert.equal(calls,1);assert.equal(writes,0)
  assert.ok(!JSON.stringify(b).includes('SYNTHETIC_PRIVATE_ERROR_DETAIL'))
})
