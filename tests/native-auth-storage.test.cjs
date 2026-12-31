const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript')
const exportsAdapter={}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/nativeAuthStorage.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exportsAdapter})
const {createNativeAuthStorage}=exportsAdapter
const primary='sb-test-auth-token'
const pkce=primary+'-code-verifier'
const user=primary+'-user'
function fake(){
 const data=new Map();const calls=[];const failures=new Set()
 return {data,calls,failures,plugin:{
  async getItem({key}){calls.push(['get',key]);if(failures.has('get')) throw Error('fake sensitive fault');return {value:data.get(key)??null}},
  async setItem({key,value}){calls.push(['set',key]);if(failures.has('set'))throw Error('fake sensitive fault');data.set(key,value)},
  async removeItem({key}){calls.push(['remove',key]);if(failures.has('remove'))throw Error('fake sensitive fault');data.delete(key)}
 }}
}
test('secure SDK session, PKCE and user storage survive adapter recreation and logout removes only requested keys',async()=>{
 const f=fake(), first=createNativeAuthStorage(f.plugin,primary)
 assert.equal(first.persistent,false);assert.equal(await first.getItem(primary),null);assert.equal(first.persistent,true)
 await first.setItem(primary,'fake-session-a');await first.setItem(pkce,'fake-pkce');await first.setItem(user,'fake-user')
 const reloaded=createNativeAuthStorage(f.plugin,primary)
 assert.equal(await reloaded.getItem(primary),'fake-session-a');assert.equal(await reloaded.getItem(pkce),'fake-pkce')
 await Promise.all([reloaded.removeItem(primary),reloaded.removeItem(pkce),reloaded.removeItem(user)])
 assert.equal(await first.getItem(primary),null);assert.equal(f.data.size,0)
 await first.setItem(primary,'fake-session-b');assert.equal(await reloaded.getItem(primary),'fake-session-b')
})
test('failed mutations fence stale data and surface sanitized errors, never falling back',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 await adapter.setItem(primary,'fake-old')
 f.failures.add('set');f.failures.add('remove')
 await assert.rejects(adapter.setItem(primary,'fake-new'),/AUTH_STORAGE_UNAVAILABLE/)
 assert.equal(adapter.persistent,false);assert.equal(f.data.get(primary),'fake-old')
 const callsBefore=f.calls.length
 await assert.rejects(adapter.getItem(primary),/AUTH_STORAGE_UNAVAILABLE/)
 assert.equal(f.calls.length,callsBefore,'stale session never restored via this adapter')
 f.failures.clear()
 await adapter.removeItem(primary);assert.equal(await adapter.getItem(primary),null)
 f.failures.add('get');await assert.rejects(adapter.getItem(primary),/AUTH_STORAGE_UNAVAILABLE/);assert.equal(adapter.persistent,false)
})
test('failed deletion does not subsequently expose old data from this adapter',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 await adapter.setItem(primary,'fake-old')
 f.failures.add('remove')
 await assert.rejects(adapter.removeItem(primary),/AUTH_STORAGE_UNAVAILABLE/)
 await assert.rejects(adapter.getItem(primary),/AUTH_STORAGE_UNAVAILABLE/)
})
test('invalid key denied before bridge and malformed native result denied',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 await assert.rejects(adapter.setItem('unrelated-key','fake'),/AUTH_STORAGE_KEY_INVALID/)
 await assert.rejects(adapter.getItem('sb-another-auth-token'),/AUTH_STORAGE_KEY_INVALID/)
 assert.equal(f.calls.length,0)
 const broken=createNativeAuthStorage({...f.plugin,getItem:async()=>({value:42})},primary)
 await assert.rejects(broken.getItem(primary),/AUTH_STORAGE_UNAVAILABLE/)
})
test('storage operations serialize through async bridge in request order',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 let finish;const pending=new Promise(resolve=>finish=resolve)
 const wrapper=createNativeAuthStorage({...f.plugin,setItem:async opts=>{await pending;return f.plugin.setItem(opts)}},primary)
 const a=wrapper.setItem(primary,'fake-a'), b=wrapper.removeItem(primary), c=wrapper.getItem(primary)
 assert.equal(f.calls.length,0);finish()
 await Promise.all([a,b]);assert.equal(await c,null)
 assert.deepEqual(f.calls,[['set',primary],['remove',primary],['get',primary]])
 await adapter.setItem(primary,'fake-b');assert.equal(await wrapper.getItem(primary),'fake-b')
})
test('successful helper writes do not hide failed primary session durability',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 await adapter.setItem(primary,'fake-old')
 f.failures.add('set');await assert.rejects(adapter.setItem(primary,'fake-new'),/AUTH_STORAGE_UNAVAILABLE/)
 f.failures.clear()
 await adapter.setItem(pkce,'fake-pkce')
 assert.equal(adapter.persistent,false)
 await adapter.setItem(primary,'fake-new')
 assert.equal(adapter.persistent,true)
})
test('SDK per-flow verifier slots, flow index, and native pending marker are scoped to the primary auth key',async()=>{
 const f=fake(), adapter=createNativeAuthStorage(f.plugin,primary)
 const keys=[primary+'-flow-abcd1234-code-verifier',primary+'-flows-code-verifier',primary+'-native-pending-flow']
 for(const key of keys){await adapter.setItem(key,'fake');assert.equal(await adapter.getItem(key),'fake')}
 await assert.rejects(adapter.setItem(primary+'-flow-../evil-code-verifier','fake'),/AUTH_STORAGE_KEY_INVALID/)
 await assert.rejects(adapter.setItem('other-flow-abcd1234-code-verifier','fake'),/AUTH_STORAGE_KEY_INVALID/)
})
