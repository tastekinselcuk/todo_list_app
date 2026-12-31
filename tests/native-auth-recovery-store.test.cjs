const {test}=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),pinia=require('pinia')
function load(path,dependencies={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,URLSearchParams,console,require:id=>dependencies[id]||require(id)})
 return exports
}
const profile=load('src/lib/accountProfile.ts')
const {createNativeAuthLinks}=load('src/lib/nativeAuthLinks.ts',{'./appRouter':load('src/lib/appRouter.ts',{'./username':load('src/lib/username.ts')})})
const primary='sb-test-auth-token', flowId='abcdefgh12345678', origin='https://links.example.test', callback=origin+'/auth/mobile-callback?code=fake&sb_flow_id='+flowId
const user={id:'user-a',email:'example@example.test',created_at:'2026-01-01',user_metadata:{}}
function fixture({wrongEmail=false,wrongEvent=false,signOutFails=false,existingUser=null}={}){
 const data=new Map(), calls=[]
 let session=existingUser?{user:existingUser}:null, listener
 const storage={async getItem(key){return data.get(key)??null},async setItem(key,value){data.set(key,value)},async removeItem(key){data.delete(key)}}
 const config={origin,authEnabled:true,supabaseUrl:'https://auth.example.test',storage,storageKey:primary,open:async()=>{},close:async()=>{}}
 const flow=createNativeAuthLinks(config)
 const auth={
  onAuthStateChange(cb){listener=cb;return{data:{subscription:{unsubscribe(){}}}}},
  async getSession(){return {data:{session},error:null}},
  async getUser(){return {data:{user:session?.user},error:null}},
  async resetPasswordForEmail(email, options){calls.push('reset');assert.equal(options.redirectTo,origin+'/auth/mobile-callback');data.set(primary+'-flows-code-verifier',JSON.stringify([flowId]));return {error:null}},
  async exchangeCodeForSession(code, options){calls.push('exchange');assert.equal(options.flowId,flowId);session={user:wrongEmail?{...user,email:'wrong@example.test'}:user};listener?.(wrongEvent?'SIGNED_IN':'PASSWORD_RECOVERY',session);return {error:null,data:{session,user:session.user}}},
  async updateUser(payload){calls.push('update');assert.equal(typeof payload.password,'string');return {error:null,data:{user:session.user}}},
  async signOut(){calls.push('signout');if(signOutFails)return{error:Error('network')};session=null;listener?.('SIGNED_OUT',null);return {error:null}}
 }
 const store=()=>{
  pinia.setActivePinia(pinia.createPinia())
  return load('src/stores/auth.ts',{'@/lib/supabase':{supabase:{auth},nativeAuthFlow:flow,authSessionStorage:{persistent:true},getLoginProviders:async()=>[]},'@/lib/accountProfile':profile}).useAuthStore()
 }
 return {data,calls,storage,config,store,auth}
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
