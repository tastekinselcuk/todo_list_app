const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const exportsController={}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/features/mobile/nativePushController.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exportsController,setTimeout,clearTimeout})
const {createPushController,parsePushInstallation,validPushToken}=exportsController
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',installation='20000000-0000-4000-8000-000000000001'
const token='mock-provider-token-exclusively-for-tests'
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve}}
function fixture(opts={}){
 let raw=opts.raw??null,permission=opts.permission??'granted',state='disabled'
 const calls=[],signals=[],saveHold=opts.saveHold
 const controller=createPushController({
  read:async()=>raw,write:async value=>{if(opts.writeFails)throw Error('test-only');raw=value},randomId:()=>installation,
  permission:async()=>permission,requestPermission:async()=>{calls.push(['prompt']);return permission=opts.requestResult??permission},
  register:async()=>{calls.push(['register'])},unregister:async()=>{calls.push(['unregister'])},
  save:async(owner,id,generation,received)=>{calls.push(['save',owner,id,generation,received]);if(saveHold)await saveHold.promise;return opts.saveAccepted!==false},
  revoke:async(owner,id,generation)=>{calls.push(['revoke',owner,id,generation]);return opts.revokeAccepted!==false},
  state:value=>{state=value},signal:value=>signals.push(value),
 })
 return{controller,calls,signals,get raw(){return raw},get state(){return state},set permission(value){permission=value}}
}
test('startup/account readiness never requests permission or registers; explicit denial does not register',async()=>{
 const f=fixture({permission:'prompt',requestResult:'denied'})
 await f.controller.setAccount(a);assert.equal(f.calls.length,0)
 await f.controller.enable();assert.deepEqual(f.calls,[['prompt']]);assert.equal(f.state,'denied')
 await f.controller.onToken(token);assert.equal(f.calls.length,1)
})
test('explicit opt-in registers; tokens never persist; rotations increment installation generation',async()=>{
 const f=fixture({permission:'prompt',requestResult:'granted'})
 await f.controller.setAccount(a);await f.controller.enable()
 assert.equal(f.state,'registering');assert.deepEqual(f.calls,[['prompt'],['register']])
 await f.controller.onToken(token);assert.equal(f.state,'registered')
 assert.equal(JSON.parse(f.raw).generation,2);assert.ok(!f.raw.includes(token))
 await f.controller.onToken(token+'2');assert.equal(JSON.parse(f.raw).generation,3)
 assert.deepEqual(f.calls.filter(c=>c[0]==='save').map(c=>c[3]),[2,3])
 f.controller.onSignal(true);f.controller.onSignal(false);assert.deepEqual(f.signals,[true,false])
 await f.controller.disable();assert.equal(f.state,'disabled');assert.equal(JSON.parse(f.raw).owner,null)
 assert.deepEqual(f.calls.at(-1),['revoke',a,installation,4]);f.controller.onSignal(true);assert.equal(f.signals.length,2)
})
test('old account in-flight registration cannot update new account UI, nor transfer consent',async()=>{
 const wait=deferred(),f=fixture({saveHold:wait})
 await f.controller.setAccount(a);await f.controller.enable()
 const pending=f.controller.onToken(token)
 while(!f.calls.some(c=>c[0]==='save'))await new Promise(setImmediate)
 const switching=f.controller.setAccount(b)
 wait.resolve();await Promise.all([pending,switching])
 assert.equal(f.state,'disabled');assert.equal(JSON.parse(f.raw).owner,null)
 await f.controller.onToken(token+'stale');assert.equal(f.calls.filter(c=>c[0]==='save').length,1)
 assert.ok(f.calls.some(c=>c[0]==='unregister'))
 await f.controller.enable();await f.controller.onToken(token+'new')
 const saves=f.calls.filter(c=>c[0]==='save')
 assert.equal(saves[1][1],b);assert.ok(saves[1][3]>saves[0][3]);assert.equal(saves[1][2],saves[0][2])
 await f.controller.disable()
})
test('stored consent permits permission recheck but never silent register; denied permission removes old device association',async()=>{
 const raw=JSON.stringify({id:installation,generation:7,owner:a,consenting:true,registered:true})
 const f=fixture({raw})
 await f.controller.setAccount(a);assert.equal(f.state,'previously-registered');assert.equal(f.calls.length,0)
 f.permission='denied';await f.controller.recheck()
 assert.deepEqual(f.calls,[['unregister'],['revoke',a,installation,8]])
 assert.equal(JSON.parse(f.raw).consenting,false)
})
test('server refusal or secure persistence failure cannot show registered and no failure logs expose tokens',async()=>{
 const f=fixture({saveAccepted:false});await f.controller.setAccount(a);await f.controller.enable();await f.controller.onToken(token)
 assert.equal(f.state,'error');assert.equal(JSON.parse(f.raw).registered,false);assert.ok(!f.raw.includes(token))
 await f.controller.disable()
 const broken=fixture({writeFails:true});await broken.controller.setAccount(a);await broken.controller.enable()
 assert.equal(broken.state,'error');assert.equal(broken.calls.length,0)
 assert.equal(validPushToken('too-short'),false);assert.equal(validPushToken(token+'\n'),false)
 assert.throws(()=>parsePushInstallation(JSON.stringify({id:installation,generation:-1,owner:a,consenting:true,registered:true})),/PUSH_STORAGE_UNAVAILABLE/)
})
test('native bridge configured explicitly and notification taps ignore untrusted payload',()=>{
 const src=fs.readFileSync('src/features/mobile/nativePush.ts','utf8')
 assert.match(src,/VITE_NATIVE_PUSH_ENABLED==='true'/)
 assert.match(src,/pushNotificationActionPerformed',\(\)=>controller.onSignal\(true\)/)
 assert.match(src,/pushNotificationReceived',\(\)=>controller.onSignal\(false\)/)
 assert.doesNotMatch(src,/console\.|location\.href|window\.open/)
 assert.match(src,/p_expected_user_id:owner/)
})
test('native auth installation record allowlist restricted to this one named metadata key',async()=>{
 const exp={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/nativeAuthStorage.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exp})
 const storage=new Map()
 const adapter=exp.createNativeAuthStorage({getItem:async({key})=>({value:storage.get(key)??null}),setItem:async({key,value})=>storage.set(key,value),removeItem:async({key})=>storage.delete(key)},'sb-test-auth-token')
 await adapter.setItem('sb-test-auth-token-native-push','metadata')
 assert.equal(await adapter.getItem('sb-test-auth-token-native-push'),'metadata')
 await assert.rejects(adapter.setItem('sb-test-auth-token-native-push-token','secret'),/AUTH_STORAGE_KEY_INVALID/)
})
