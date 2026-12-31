const {test}=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),pinia=require('pinia')
function load(path,dependencies={},globals={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,URLSearchParams,console,require:id=>dependencies[id]||require(id),...globals})
 return exports
}
const profile=load('src/lib/accountProfile.ts')
const {createNativeAuthLinks}=load('src/lib/nativeAuthLinks.ts',{'./appRouter':load('src/lib/appRouter.ts',{'./username':load('src/lib/username.ts')})})
const primary='sb-test-auth-token', flowId='abcdefgh12345678', origin='https://links.example.test', callback=origin+'/auth/mobile-callback?code=fake&sb_flow_id='+flowId
const user={id:'user-a',email:'example@example.test',created_at:'2026-01-01',user_metadata:{}}
function fixture({wrongEmail=false,wrongEvent=false,signOutFails=false,existingUser=null,authEnabled=true,webOpenFails=false}={}){
 const data=new Map(), calls=[], opens=[]
 let session=existingUser?{user:existingUser}:null, listener, confirmed=false
 const storage={async getItem(key){return data.get(key)??null},async setItem(key,value){data.set(key,value)},async removeItem(key){data.delete(key)}}
 const config={origin,authEnabled,supabaseUrl:'https://auth.example.test',storage,storageKey:primary,open:async(url)=>{if(webOpenFails)throw Error('native browser unavailable');opens.push(url)},close:async()=>{}}
 const flow=createNativeAuthLinks(config)
 const auth={
  onAuthStateChange(cb){listener=cb;return{data:{subscription:{unsubscribe(){}}}}},
  async getSession(){return {data:{session},error:null}},
  async getUser(){return {data:{user:session?.user},error:null}},
  async signUp(payload){calls.push(['signup',payload.email,payload.options.emailRedirectTo]);assert.equal(payload.password,'test-only-password');return {data:{user,session:null},error:null}},
  async signInWithPassword(){calls.push('login');if(!confirmed)return {error:Object.assign(Error('Email not confirmed'),{code:'email_not_confirmed'})};session={user:{...user,email_confirmed_at:'2026-01-01'}};listener?.('SIGNED_IN',session);return {data:{session,user:session.user},error:null}},

  async resetPasswordForEmail(email, options){calls.push('reset');assert.equal(options.redirectTo,origin+'/auth/mobile-callback');data.set(primary+'-flows-code-verifier',JSON.stringify([flowId]));return {error:null}},
  async exchangeCodeForSession(code, options){calls.push('exchange');assert.equal(options.flowId,flowId);session={user:wrongEmail?{...user,email:'wrong@example.test'}:user};listener?.(wrongEvent?'SIGNED_IN':'PASSWORD_RECOVERY',session);return {error:null,data:{session,user:session.user}}},
  async updateUser(payload){calls.push('update');assert.equal(typeof payload.password,'string');return {error:null,data:{user:session.user}}},
  async signOut(){calls.push('signout');if(signOutFails)return{error:Error('network')};session=null;listener?.('SIGNED_OUT',null);return {error:null}}
 }
 const store=()=>{
  pinia.setActivePinia(pinia.createPinia())
  return load('src/stores/auth.ts',{'@/lib/supabase':{supabase:{auth},nativeAuthFlow:flow,authSessionStorage:{persistent:true},getLoginProviders:async()=>[]},'@/lib/accountProfile':profile}).useAuthStore()
 }
 return {data,calls,opens,storage,config,store,auth,confirmEmail(){confirmed=true}}
}
test('native recovery does not publish normal authenticated user, and fresh sign-in required after update',async()=>{
 const f=fixture(), store=f.store();store.setupAuthListener();await store.initializeAuth()
 assert.equal((await store.sendPasswordReset(user.email)).success,true)
 assert.equal((await store.handleNativeUrl(callback)).kind,'auth-completed')
 assert.equal(store.nativeRecoveryPending,true);assert.equal(store.nativeRecoveryReady,true)
 assert.equal(store.isAuthenticated,false);assert.equal(store.user,null)
 assert.equal((await store.sendPasswordReset(user.email)).success,false)
 assert.equal((await store.completeNativeRecovery('short')).success,false)
 assert.equal((await store.completeNativeRecovery('synthetic-password')).success,true)
 assert.equal(store.nativeRecoveryPending,false);assert.equal(store.user,null)
 assert.deepEqual(f.calls,['reset','exchange','update','signout'])
 assert.equal(f.data.has(primary+'-native-recovery'),false)
})
test('wrong email or missing PASSWORD_RECOVERY event does not authorize a password update',async()=>{
 for(const options of [{wrongEmail:true},{wrongEvent:true}]){
  const f=fixture(options),store=f.store();store.setupAuthListener();await store.initializeAuth()
  await store.sendPasswordReset(user.email)
  assert.equal((await store.handleNativeUrl(callback)).kind,'auth-failed')
  assert.equal(store.nativeRecoveryPending,true);assert.equal(store.nativeRecoveryReady,false);assert.equal(store.user,null)
  assert.equal((await store.completeNativeRecovery('synthetic-password')).success,false)
  assert.equal((await store.cancelNativeRecovery()).success,true)
  assert.deepEqual(f.calls,['reset','exchange','signout'])
 }
})
test('recovery survives restart in recovery-only state, and signout failure cannot unlock app',async()=>{
 const f=fixture({signOutFails:true}), first=f.store();first.setupAuthListener();await first.initializeAuth()
 await first.sendPasswordReset(user.email);await first.handleNativeUrl(callback)
 first.$dispose()
 const restarted=f.store();restarted.setupAuthListener();await restarted.initializeAuth()
 assert.equal(restarted.nativeRecoveryPending,true);assert.equal(restarted.nativeRecoveryReady,true)
 assert.equal(restarted.user,null);assert.equal(restarted.isAuthenticated,false)
 assert.equal((await restarted.completeNativeRecovery('synthetic-password')).success,false)
 assert.equal(restarted.nativeRecoveryPending,true);assert.equal(restarted.user,null)
 assert.equal(f.data.has(primary+'-native-recovery'),true)
})

test('APK with native callback gate disabled supports email signup and explicit confirmed login, not callback ingestion',async()=>{
 const f=fixture({authEnabled:false}),store=f.store();store.setupAuthListener();await store.initializeAuth()
 assert.equal(store.nativeSignupConfirmationInBrowser,true)
 assert.equal(store.nativePasswordResetViaWeb,true)
 assert.equal(store.nativeEmailFlowsEnabled,false,'email change and native callback gates remain disabled')
 assert.equal((await store.signup(user.email,'test-only-password')).success,true)
 assert.deepEqual(f.calls,[['signup',user.email,'https://pomodolist.netlify.app/']])
 assert.equal(store.user,null);assert.equal(store.isAuthenticated,false)
 assert.equal(f.data.has(primary+'-native-pending-flow'),false)
 assert.equal((await store.handleNativeUrl(callback)).kind,'ignored')
 const early=await store.login(user.email,'test-only-password')
 assert.equal(early.success,false);assert.equal(early.message,'AUTH_EMAIL_NOT_CONFIRMED');assert.equal(store.user,null)
 f.confirmEmail()
 assert.equal((await store.login(user.email,'test-only-password')).success,true)
 assert.equal(store.user.id,user.id);assert.equal(store.user.emailVerified,true)
})
test('disabled native recovery opens only fixed web account origin and never sends reset RPC or accepts callback',async()=>{
 const f=fixture({authEnabled:false}),store=f.store();store.setupAuthListener();await store.initializeAuth()
 assert.equal((await store.sendPasswordReset(user.email)).success,false)
 assert.equal((await store.openWebPasswordRecovery()).success,true)
 assert.deepEqual(f.opens,['https://pomodolist.netlify.app/'])
 assert.deepEqual(f.calls,[])
 assert.equal((await store.handleNativeUrl(callback)).kind,'ignored')
 assert.equal(store.isAuthenticated,false)
 const broken=fixture({authEnabled:false,webOpenFails:true}),other=broken.store()
 assert.equal((await other.openWebPasswordRecovery()).success,false)
 assert.equal(other.isLoading,false)
})

test('signed-in user can open explicit fixed web account email settings handoff without updating or sending passwords',async()=>{
 const f=fixture({authEnabled:false,existingUser:user}),store=f.store()
 store.setupAuthListener();await store.initializeAuth()
 assert.equal(store.isAuthenticated,true)
 assert.equal((await store.openWebEmailSettings()).success,true)
 assert.deepEqual(f.opens,['https://pomodolist.netlify.app/'])
 assert.deepEqual(f.calls,[])
 assert.equal(store.user.id,user.id)
})

function browserRecoveryFixture({path='/reset-password?code=fixture-code',event='PASSWORD_RECOVERY',cachedUser=null,failUpdate=false}={}){
 pinia.setActivePinia(pinia.createPinia())
 const calls=[], histories=[]
 const window={location:new URL(path,'https://app.example.test'),history:{state:null,replaceState(_state,_title,p){histories.push(p);window.location=new URL(p,window.location.origin)}}}
 let listener,recoverySession=null
 const isolated={
  onAuthStateChange(cb){listener=cb;return{data:{subscription:{unsubscribe(){listener=null}}}}},
  async exchangeCodeForSession(code){calls.push(['exchange',code]);recoverySession={user};listener?.(event,recoverySession);return{data:{user,session:recoverySession},error:null}},
  async getSession(){return{data:{session:recoverySession},error:null}},
  async updateUser(payload){calls.push(['isolated-update',payload.password]);return failUpdate?{data:{user:null},error:Error('network')}:{data:{user},error:null}},
  async signOut(){calls.push('isolated-signout');recoverySession=null;return{error:null}},
 }
 const main={
  onAuthStateChange(cb){cb('INITIAL_SESSION',cachedUser?{user:cachedUser}:null);return{data:{subscription:{unsubscribe(){}}}}},
  async getSession(){return{data:{session:cachedUser?{user:cachedUser}:null},error:null}},
  async getUser(){return{data:{user:cachedUser},error:null}},
  async updateUser(){throw Error('main account update forbidden during recovery')},
  async signOut(){throw Error('main account signout forbidden during recovery')},
 }
 const store=load('src/stores/auth.ts',{'@/lib/supabase':{supabase:{auth:main},createWebPasswordRecoveryClient:async()=>{calls.push('create-isolated');return{auth:isolated}},authSessionStorage:{persistent:true},getLoginProviders:async()=>[]},'@/lib/accountProfile':profile},{window}).useAuthStore()
 return {store,window,calls,histories}
}
test('web recovery path accepts only a validated recovery event in isolated client, never publishes recovery user or changes main account',async()=>{
 const f=browserRecoveryFixture();f.store.setupAuthListener();await f.store.initializeAuth()
 assert.equal(f.store.nativeRecoveryPending,true);assert.equal(f.store.nativeRecoveryReady,true)
 assert.equal(f.store.isAuthenticated,false);assert.equal(f.store.user,null)
 assert.deepEqual(f.histories,['/reset-password']);assert.deepEqual(f.calls,['create-isolated',['exchange','fixture-code']])
 assert.equal((await f.store.completeNativeRecovery('test-only-password')).success,true)
 assert.equal(f.store.nativeRecoveryPending,false);assert.equal(f.store.user,null);assert.equal(f.window.location.pathname,'/')
 assert.deepEqual(f.calls,['create-isolated',['exchange','fixture-code'],['isolated-update','test-only-password'],'isolated-signout'])
})
test('web recovery rejects wrong event, malformed/duplicated/absent code and refuses to replace a prior browser account',async()=>{
 for(const options of [{event:'SIGNED_IN'},{path:'/reset-password?code=one&code=two'},{path:'/reset-password'},{path:'/reset-password?code=abc#access_token=untrusted'}]){
  const f=browserRecoveryFixture(options);f.store.setupAuthListener();await f.store.initializeAuth()
  assert.equal(f.store.nativeRecoveryPending,true);assert.equal(f.store.nativeRecoveryReady,false);assert.equal(f.store.user,null)
  assert.equal((await f.store.completeNativeRecovery('test-only-password')).success,false)
  assert.equal((await f.store.cancelNativeRecovery()).success,true)
  assert.equal(f.store.user,null);assert.equal(f.window.location.pathname,'/')
 }
 const f=browserRecoveryFixture({cachedUser:{...user,id:'prior-user'}});f.store.setupAuthListener();await f.store.initializeAuth()
 assert.equal(f.store.nativeRecoveryPending,true);assert.equal(f.store.nativeRecoveryReady,false);assert.deepEqual(f.calls,[])
 assert.equal((await f.store.cancelNativeRecovery()).success,true)
 assert.equal(f.store.user.id,'prior-user')
})
