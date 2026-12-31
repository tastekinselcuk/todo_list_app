const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const vue=require('vue'),pinia=require('pinia'),crypto=require('node:crypto')
const A='10000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002',C='30000000-0000-4000-8000-000000000003'
const wait=()=>new Promise(resolve=>setImmediate(resolve))
function load(file,deps={},globals={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,require:n=>deps[n]||require(n),crypto:crypto.webcrypto,TextEncoder,console,setTimeout,clearTimeout,setInterval,clearInterval,...globals})
 return exports
}
function bridge(){
 const records=new Map(),calls=[]
 const plugin={async read({accountId}){calls.push(['read',accountId]);return {value:records.get(accountId)??null}},async write({accountId,value}){calls.push(['write',accountId]);records.set(accountId,value)},async clear({accountId}){calls.push(['clear',accountId]);records.delete(accountId)}}
 const module=load('src/features/mobile/chatOutboxPersistence.ts',{'@capacitor/core':{Capacitor:{isNativePlatform:()=>true},registerPlugin:name=>{assert.equal(name,'SecureChatOutbox');return plugin}}})
 return {records,calls,plugin,module,read:(account=A)=>JSON.parse(records.get(account)||'{"entries":[]}').entries}
}
function store(b,{account=A,online=true,blocked=false,historyDenied=false,rpcSend, recovery=false}={}){
 pinia.setActivePinia(pinia.createPinia())
 const auth=vue.reactive({user:{id:account},nativeRecoveryPending:recovery,isAuthenticated:!recovery})
 const network={onLine:online},sends=[]
 const supabase={rpc:async(name,args)=>{
   if(name==='list_chat_conversations')return {data:[{id:C,kind:'dm',can_send_message:!blocked,is_peer_blocked:blocked}]}
   if(name==='list_chat_history_page')return historyDenied?{error:{message:'NOT_AUTHORIZED'}}:{data:[]}
   if(name==='send_chat_message_reliable'){sends.push(args);return rpcSend?rpcSend(args):{data:{id:crypto.randomUUID(),conversation_id:C,body:args.p_body}}}
   return {data:[]}
 }}
 const chat=load('src/stores/chat.ts',{vue,pinia,'./auth':{useAuthStore:()=>auth},'@/lib/supabase':{supabase},'@/lib/accountProfile':load('src/lib/accountProfile.ts'),'@/lib/chatQuality':load('src/lib/chatQuality.ts'),'@/features/mobile/chatOutboxPersistence':{...b.module,nativeChatOutboxPersistence:b.module.createChatOutboxPersistence(b.plugin)}},{navigator:network}).useChatStore()
 return {chat,auth,network,sends}
}
test('offline native text survives restart, does not send before fresh selected history, reuses client UUID',async()=>{
 const b=bridge(),first=store(b,{online:false})
 await first.chat.loadConversations();await first.chat.selectConversation(C)
 const queued=await first.chat.sendMessage({conversationId:C,body:'offline text'})
 assert.equal(queued.queued,true);assert.equal(first.sends.length,0)
 const disk=b.read();assert.equal(disk.length,1);assert.equal(disk[0].state,'queued');assert.equal(disk[0].offlineQueued,true)
 const second=store(b)
 await second.chat.loadConversations();await wait();assert.equal(second.sends.length,0)
 await second.chat.selectConversation(C);await wait();await wait()
 assert.equal(second.sends.length,1);assert.equal(second.sends[0].p_client_key,disk[0].key)
 assert.equal(b.read().length,0)
 second.chat.reset();await wait()
})
test('uncertain in-flight send is quarantined after restart and only explicit retry uses same key',async()=>{
 const b=bridge();let finish
 const first=store(b,{rpcSend:()=>new Promise(resolve=>finish=resolve)})
 await first.chat.loadConversations();await first.chat.selectConversation(C)
 const pending=first.chat.sendMessage({conversationId:C,body:'uncertain'})
 await wait();assert.equal(typeof finish,'function')
 const [disk]=b.read();assert.equal(disk.state,'sending')
 const second=store(b)
 await second.chat.loadConversations();await second.chat.selectConversation(C);await wait()
 assert.equal(second.sends.length,0)
 assert.equal(second.chat.selectedOutbox[0].state,'failed')
 await second.chat.retryQueued(disk.key);await wait()
 assert.equal(second.sends[0].p_client_key,disk.key)
 assert.equal(b.read().length,0)
 second.chat.reset();first.auth.user=null;await wait()
 finish({data:{id:'late',conversation_id:C,body:'uncertain'}})
 assert.equal((await pending).code,'SESSION_CHANGED')
})
test('logout, blocked permission and recovery do not auto-send or leak queued text',async()=>{
 const b=bridge(),first=store(b,{online:false})
 await first.chat.loadConversations();await first.chat.selectConversation(C)
 await first.chat.sendMessage({conversationId:C,body:'private text'})
 const second=store(b,{blocked:true})
 await second.chat.loadConversations();await second.chat.selectConversation(C);await wait();await wait()
 assert.equal(second.sends.length,0);assert.equal(b.read().length,0)
 const other=store(b,{online:false})
 await other.chat.loadConversations();await other.chat.selectConversation(C)
 await other.chat.sendMessage({conversationId:C,body:'new private text'})
 assert.equal(b.read().length,1)
 other.auth.user={id:B};await wait();await wait()
 assert.equal(b.read().length,0);assert.equal(other.chat.selectedOutbox.length,0)
 const recovery=store(b,{recovery:true})
 const result=await recovery.chat.sendMessage({conversationId:C,body:'no'})
 assert.equal(result.code,'AUTH_REQUIRED');assert.equal(recovery.sends.length,0)
})
test('cancel confirms encrypted removal; context metadata and expired or malformed records never restore',async()=>{
 const b=bridge(),first=store(b,{online:false})
 await first.chat.loadConversations();await first.chat.selectConversation(C)
 await first.chat.sendMessage({conversationId:C,body:'cancel'})
 const queued=first.chat.selectedOutbox[0];await first.chat.cancelQueued(queued.key);assert.equal(b.read().length,0)
 assert.equal(first.chat.selectedOutbox.length,0)
 const ctx=await first.chat.sendMessage({conversationId:C,body:'context',contextKind:'task',contextTitle:'Private note'})
 assert.equal(ctx.code,'OFFLINE');assert.equal(b.read().length,0)
 const now=Date.now(),p=b.module.createChatOutboxPersistence(b.plugin,()=>now)
 const entry={key:crypto.randomUUID(),input:{conversationId:C,body:'expired'},state:'queued',error:'',offlineQueued:true,createdAt:now-b.module.CHAT_OUTBOX_TTL_MS-1}
 b.records.set(A,JSON.stringify({version:1,entries:[entry]}))
 assert.equal((await p.read(A)).length,0)
 b.records.set(A,'invalid JSON')
 await assert.rejects(p.read(A),/OUTBOX_STORAGE_UNAVAILABLE/)
 await assert.rejects(p.read(A),/OUTBOX_STORAGE_UNAVAILABLE/)
 await p.clear(A);assert.equal((await p.read(A)).length,0)
})
test('explicit logout erases durable state before the account changes, and fences sends until failure recovery or reset',async()=>{
 const b=bridge(),f=store(b,{online:false})
 await f.chat.loadConversations();await f.chat.selectConversation(C)
 await f.chat.sendMessage({conversationId:C,body:'erase before logout'})
 assert.equal(b.read().length,1)
 assert.equal(await f.chat.clearNativeOutboxForLogout(),true)
 assert.equal(b.read().length,0)
 assert.equal((await f.chat.sendMessage({conversationId:C,body:'no during logout'})).code,'AUTH_REQUIRED')
 f.chat.resumeNativeOutboxAfterLogoutFailure();await wait()
 assert.equal((await f.chat.sendMessage({conversationId:C,body:'new before scope revalidation'})).queued,undefined)
 await f.chat.selectConversation(C)
 assert.equal((await f.chat.sendMessage({conversationId:C,body:'new after scope revalidation'})).queued,true)
 assert.equal(b.read().length,1)
 f.auth.user=null;await wait();assert.equal(b.read().length,0)
})
test('capacity rejection does not erase prior committed queue; bridge failure forbids plaintext fallback and subsequent sends',async()=>{
 const b=bridge(),p=b.module.createChatOutboxPersistence(b.plugin),at=Date.now()
 const make=body=>({key:crypto.randomUUID(),input:{conversationId:C,body},state:'queued',error:'',createdAt:at,offlineQueued:true})
 const first=make('saved');await p.write(A,[first])
 const oversize=Array.from({length:50},()=>make('🎉'.repeat(2000)))
 await assert.rejects(p.write(A,oversize),/OUTBOX_LIMIT/)
 assert.equal(b.read()[0].key,first.key)
 const unavailable={async read(){throw Error('locked')},async write(){throw Error('locked')},async clear(){throw Error('locked')}}
 const mocked={...b,plugin:unavailable},f=store(mocked)
 await f.chat.loadConversations();await f.chat.selectConversation(C)
 assert.equal(f.chat.outboxStorageError,'OUTBOX_STORAGE_UNAVAILABLE')
 assert.equal((await f.chat.sendMessage({conversationId:C,body:'do not send'})).success,false)
 assert.equal(f.sends.length,0)
})
