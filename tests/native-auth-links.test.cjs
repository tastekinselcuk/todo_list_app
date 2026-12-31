const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
function load(path,dependencies={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,URLSearchParams,require:id=>dependencies[id]||require(id)})
 return exports
}
const username=load('src/lib/username.ts')
const router=load('src/lib/appRouter.ts',{'./username':username})
const {createNativeAuthLinks,verifiedOrigin}=load('src/lib/nativeAuthLinks.ts',{'./appRouter':router})
const primary='sb-test-auth-token', origin='https://links.example.test', callback=origin+'/auth/mobile-callback', flow='a1b2c3d4e5f6', now=100000
function fixture(options={}){
 const data=new Map(),opened=[],closed=[]
 const config={origin,authEnabled:true,supabaseUrl:'https://auth.example.test',storageKey:primary,storage:{
 async getItem(key){return data.get(key)??null},
 async setItem(key,value){data.set(key,value)},
 async removeItem(key){data.delete(key)}
 },open:async url=>opened.push(url),close:async()=>closed.push(true),now:()=>now,...options}
 return {config,data,opened,closed,service:createNativeAuthLinks(config)}
}
const authorize=(provider='google',flowId=flow)=>redirect=>{
 const target=new URL(redirect);target.searchParams.set('sb_flow_id',flowId)
 const u=new URL('https://auth.example.test/auth/v1/authorize');u.searchParams.set('provider',provider);u.searchParams.set('redirect_to',target.href)
 return Promise.resolve(u.href)
}
test('defaults fail closed without config or verified HTTPS origin; no URL is exchanged',async()=>{
 assert.equal(verifiedOrigin('http://links.example.test'),null)
 assert.equal(verifiedOrigin('https://x.example.test/redirect'),null)
 assert.equal(verifiedOrigin('https://someone@links.example.test'),null)
 assert.equal(verifiedOrigin('https://localhost'),null)
 const f=fixture({authEnabled:false})
 await assert.rejects(f.service.startProvider('google',authorize()),/OAUTH_UNAVAILABLE/)
 assert.equal((await f.service.handle(callback+'?code=fake&sb_flow_id='+flow,null,()=>{throw Error('unexpected')})).kind,'ignored')
 assert.equal(f.opened.length,0)
})
test('provider callback uses exact configured HTTPS route, flow slot, system browser, durable single-use intent',async()=>{
 const f=fixture()
 await f.service.startProvider('google',authorize())
 assert.equal(f.opened.length,1)
 assert.equal(JSON.parse(f.data.get(primary+'-native-pending-flow')).flowId,flow)
 const cold=createNativeAuthLinks(f.config),exchanges=[]
 const raw=callback+'?sb_flow_id='+flow+'&code=fake_code'
 const first=await cold.handle(raw,null,async(code,id)=>exchanges.push([code,id]))
 const second=await cold.handle(raw,null,async(code,id)=>exchanges.push([code,id]))
 assert.equal(first.kind,'auth-completed');assert.equal(second.kind,'ignored')
 assert.deepEqual(exchanges,[['fake_code',flow]]);assert.equal(f.closed.length,1)
})
test('concurrent callback events, stale flow and wrong origin cannot exchange or close pending browser',async()=>{
 const f=fixture();await f.service.startProvider('github',authorize('github'))
 let n=0,release;const pending=new Promise(resolve=>release=resolve)
 for(const raw of [
  'https://untrusted.test/auth/mobile-callback?code=fake&sb_flow_id='+flow,
  callback+'?code=fake&sb_flow_id=wrongflow',
  callback+'?code=fake&sb_flow_id='+flow+'#access_token=fake',
  callback+'?access_token=fake&sb_flow_id='+flow,
  callback+'?code=fake&code=other&sb_flow_id='+flow,
  callback+'?code=fake&sb_flow_id='+flow+'&next=/notes'
 ]) assert.equal((await f.service.handle(raw,null,async()=>n++)).kind,'ignored')
 assert.equal(f.closed.length,0);assert.equal(n,0)
 const raw=callback+'?code=fake&sb_flow_id='+flow
 const first=f.service.handle(raw,null,async()=>{n++;await pending})
 assert.equal((await f.service.handle(raw,null,async()=>n++)).kind,'duplicate')
 release();assert.equal((await first).kind,'auth-completed');assert.equal(n,1)
})
test('wrong account, cancelled login and invalidated intent do not exchange',async()=>{
 const f=fixture();await f.service.startProvider('google',authorize())
 const raw=callback+'?code=fake&sb_flow_id='+flow
 assert.equal((await f.service.handle(raw,'account-a',async()=>{throw Error('unexpected')})).kind,'ignored')
 const cancellation=callback+'?error=access_denied&error_description=private&sb_flow_id='+flow
 assert.equal((await f.service.handle(cancellation,null,async()=>{throw Error('unexpected')})).kind,'auth-cancelled')
 await f.service.startProvider('google',authorize());await f.service.invalidate()
 assert.equal((await f.service.handle(raw,null,async()=>{throw Error('unexpected')})).kind,'ignored')
})
test('known content route accepts authenticated account only, not action routes or arbitrary query/fragment',async()=>{
 const f=fixture();const run=(url,account)=>f.service.handle(url,account,async()=>{throw Error('unexpected')})
 assert.equal((await run(origin+'/notes',null)).kind,'ignored')
 assert.equal((await run(origin+'/trash','a')).kind,'ignored')
 assert.equal((await run(origin+'/notes?next=/chat','a')).kind,'ignored')
 assert.equal((await run(origin+'/unknown','a')).kind,'ignored')
 const first=await run(origin+'/plans/daily','a')
 assert.equal(first.kind,'content');assert.equal(first.route.module,'plans');assert.equal(first.route.subView,'daily')
 assert.equal((await run(origin+'/plans/daily','a')).kind,'duplicate')
 assert.equal((await run(origin+'/plans/daily','b')).kind,'content')
})
test('signup marks only one newly-created SDK flow and failure never borrows another pending flow',async()=>{
 const f=fixture(), index=primary+'-flows-code-verifier'
 f.data.set(index,JSON.stringify(['prior_flow']))
 await f.service.startSignup(async redirect=>{assert.equal(redirect,callback);f.data.set(index,JSON.stringify(['prior_flow',flow]))})
 assert.equal(JSON.parse(f.data.get(primary+'-native-pending-flow')).intent,'signup')
 await assert.rejects(f.service.startSignup(async()=>{}),/OAUTH_FAILED/)
 assert.equal(f.data.has(primary+'-native-pending-flow'),false)
})
test('provider URL outside configured authorize origin and malformed redirect cannot be opened',async()=>{
 const f=fixture()
 await assert.rejects(f.service.startProvider('google',async redirect=>'https://untrusted.test/auth/v1/authorize?redirect_to='+encodeURIComponent(redirect)),/OAUTH_FAILED/)
 assert.equal(f.opened.length,0)
})
test('installed Supabase SDK generates its scoped PKCE slot and exchanges exactly once through native adapter',async()=>{
 const {GoTrueClient}=require('@supabase/auth-js')
 const {createNativeAuthStorage}=load('src/lib/nativeAuthStorage.ts')
 const encryptedFake=new Map()
 const storage=createNativeAuthStorage({
  getItem:async({key})=>({value:encryptedFake.get(key)??null}),
  setItem:async({key,value})=>{encryptedFake.set(key,value)},
  removeItem:async({key})=>{encryptedFake.delete(key)}
 },primary)
 const requests=[]
 const user={id:'10000000-0000-0000-0000-000000000001',aud:'authenticated',email:'test@example.test',created_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'google'},user_metadata:{}}
 const auth=new GoTrueClient({url:'https://auth.example.test/auth/v1',storage,storageKey:primary,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce',experimental:{appendPkceFlowIdToRedirects:true},fetch:async(url,options)=>{
  requests.push({url,body:JSON.parse(options.body||'{}')})
  return new Response(JSON.stringify({user,access_token:'synthetic-access',refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600}),{status:200,headers:{'Content-Type':'application/json'}})
 }})
 try{
  await auth.initialize()
  const f=fixture({storage})
  await f.service.startProvider('google',async redirect=>{
   const result=await auth.signInWithOAuth({provider:'google',options:{redirectTo:redirect,skipBrowserRedirect:true}})
   assert.equal(result.error,null);return result.data.url
  })
  const returned=new URL(new URL(f.opened[0]).searchParams.get('redirect_to'))
  const flowId=returned.searchParams.get('sb_flow_id')
  assert.match(flowId,/^[a-zA-Z0-9_-]{8,64}$/)
  assert.ok(encryptedFake.has(primary+'-flow-'+flowId+'-code-verifier'))
  returned.searchParams.set('code','synthetic-code')
  const exchange=async(code,flowId)=>{const result=await auth.exchangeCodeForSession(code,{flowId});assert.equal(result.error,null)}
  assert.equal((await f.service.handle(returned.href,null,exchange)).kind,'auth-completed')
  assert.equal((await f.service.handle(returned.href,null,exchange)).kind,'ignored')
  assert.equal(requests.length,1);assert.equal(requests[0].body.auth_code,'synthetic-code');assert.ok(requests[0].body.code_verifier)
  assert.equal(encryptedFake.has(primary+'-flow-'+flowId+'-code-verifier'),false)
  assert.ok(encryptedFake.has(primary))
 }finally{auth.stopAutoRefresh()}
})
test('recovery intent is durable, restricted before exchange and bound to verified email and user',async()=>{
 const f=fixture(), index=primary+'-flows-code-verifier'
 await f.service.startRecovery(' Test@Example.test ',async redirect=>{assert.equal(redirect,callback);f.data.set(index,JSON.stringify([flow]))})
 const raw=callback+'?code=fake&sb_flow_id='+flow
 const cold=createNativeAuthLinks(f.config)
 assert.equal((await cold.handle(raw,'already-signed-in',async()=>{throw Error('unexpected')})).kind,'ignored')
 assert.equal((await cold.handle(raw,null,async(code,id,pending)=>{
  assert.equal(pending.intent,'recovery')
  const restricted=await cold.readRecovery()
  assert.equal(restricted.email,'test@example.test');assert.equal(restricted.intent,'recovery')
  assert.equal(restricted.verifiedUserId,undefined)
  await assert.rejects(cold.confirmRecovery('user','wrong@example.test'),/RECOVERY_UNAVAILABLE/)
  await cold.confirmRecovery('user','test@example.test')
 })).kind,'auth-completed')
 const restart=createNativeAuthLinks(f.config)
 assert.equal((await restart.readRecovery()).verifiedUserId,'user')
 await restart.clearRecovery()
 assert.equal(await restart.readRecovery(),null)
})
test('email-change link exchanges only for the initiating current account and creates restricted marker',async()=>{
 const f=fixture(), index=primary+'-flows-code-verifier'
 await f.service.startEmailChange('owner',async()=>{f.data.set(index,JSON.stringify([flow]))})
 const raw=callback+'?code=fake&sb_flow_id='+flow
 assert.equal((await f.service.handle(raw,null,async()=>{throw Error('unexpected')})).kind,'ignored')
 assert.equal((await f.service.handle(raw,'different',async()=>{throw Error('unexpected')})).kind,'ignored')
 assert.equal((await f.service.handle(raw,'owner',async(code,id,pending)=>{
  assert.equal(pending.accountId,'owner')
  assert.equal((await f.service.readRecovery()).intent,'email-change')
 })).kind,'auth-completed')
 assert.equal((await f.service.readRecovery()).accountId,'owner')
})
test('installed SDK recovery request sets a per-flow verifier and emits PASSWORD_RECOVERY, not ordinary SIGNED_IN',async()=>{
 const {GoTrueClient}=require('@supabase/auth-js')
 const {createNativeAuthStorage}=load('src/lib/nativeAuthStorage.ts')
 const fake=new Map()
 const storage=createNativeAuthStorage({
  getItem:async({key})=>({value:fake.get(key)??null}),
  setItem:async({key,value})=>{fake.set(key,value)},
  removeItem:async({key})=>{fake.delete(key)}
 },primary)
 const user={id:'10000000-0000-0000-0000-000000000001',email:'recovery@example.test',aud:'authenticated',created_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{}}
 let redirectUrl, recoveryEvent=false
 const sdk=new GoTrueClient({url:'https://auth.example.test/auth/v1',storage,storageKey:primary,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce',experimental:{appendPkceFlowIdToRedirects:true},fetch:async(url)=>{
  const target=new URL(url)
  if(target.pathname.endsWith('/recover')){redirectUrl=target.searchParams.get('redirect_to');return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}})}
  return new Response(JSON.stringify({user,access_token:'synthetic-access',refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600}),{status:200,headers:{'Content-Type':'application/json'}})
 }})
 const subscription=sdk.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY')recoveryEvent=true}).data.subscription
 try{
  await sdk.initialize()
  const f=fixture({storage,now:Date.now})
  await f.service.startRecovery(user.email,async redirectTo=>{
   const result=await sdk.resetPasswordForEmail(user.email,{redirectTo})
   assert.equal(result.error,null)
  })
  const returned=new URL(redirectUrl);returned.searchParams.set('code','synthetic-recovery-code')
  const flowId=returned.searchParams.get('sb_flow_id')
  assert.match(flowId,/^[a-zA-Z0-9_-]{8,64}$/)
  assert.equal((await f.service.handle(returned.href,null,async(code,id,pending)=>{
   assert.equal(pending.intent,'recovery')
   const result=await sdk.exchangeCodeForSession(code,{flowId:id})
   assert.equal(result.error,null);assert.equal(recoveryEvent,true)
   await f.service.confirmRecovery(result.data.user.id,result.data.user.email)
  })).kind,'auth-completed')
  assert.equal((await f.service.readRecovery()).verifiedUserId,user.id)
 }finally{subscription.unsubscribe();sdk.stopAutoRefresh()}
})
