const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
function load(path,deps={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,
 {exports,URL,Response,Request,TextEncoder,TextDecoder,AbortSignal,crypto:require('node:crypto').webcrypto,fetch:async()=>{throw Error('Unexpected external call')},require:id=>deps[id]||require(id)})
 return exports
}
const handler=load('supabase/functions/mobile-push/handler.ts')
const providers=load('supabase/functions/mobile-push/providers.ts',{'./handler.ts':handler})
const {mobilePushConfig}=load('supabase/functions/mobile-push/config.ts',{'./handler.ts':handler,'./providers.ts':providers})
const {mobilePushHandler}=handler
const {fcmProvider,apnsSandboxProvider}=providers
const serviceKey='synthetic-service-key-at-least-32-characters', cronSecret='synthetic-cron-key-at-least-32-characters'
const did='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',lid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',iid='cccccccc-cccc-4ccc-8ccc-cccccccccccc',nid='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const item={delivery_id:did,lease_id:lid,installation_id:iid,platform:'android',token:'synthetic-device-token-not-real',payload:{notification_id:nid}}
function fixture(extra={}){
 const calls=[]
 const dependencies={enabled:true,serviceKey,cronSecret,installations:new Set([iid]),providers:{
  android:async claim=>{calls.push(['send',claim.payload.notification_id]);return 'sent'}
 },claim:async(limit,platform,installations)=>{calls.push(['claim',limit,platform,...installations]);return[item]},
 authorize:async(id,lease)=>{calls.push(['authorize',id,lease]);return true},
 finish:async(id,lease,result)=>{calls.push(['finish',id,lease,result]);return true},...extra}
 return {calls,run:mobilePushHandler(dependencies)}
}
function request({method='POST',body,query='',service=serviceKey,cron=cronSecret}={}){
 return new Request('https://staging.example.test/functions/v1/mobile-push'+query,{method,headers:{Authorization:'Bearer '+service,'x-mobile-push-cron-secret':cron},...(body!==undefined?{body}:{})})
}
test('staging and both server-only credentials are required before any claim or provider side effect',async()=>{
 for(const [config,req,status] of [
  [{enabled:false},request(),503],[{cronSecret:''},request(),503],
  [{},request({method:'GET'}),405],[{},request({service:'browser-token'}),401],
  [{},request({cron:'wrong-cron-secret'}),401],[{},request({body:'{"recipient":"bad"}'}),400],
  [{},request({query:'?target=bad'}),400],[{providers:{}},request(),503],
 ]){
  const f=fixture(config),response=await f.run(req);assert.equal(response.status,status);assert.equal(f.calls.length,0)
 }
})
test('claims are test-installation filtered, reauthorized immediately and finished using fenced lease',async()=>{
 const f=fixture(),response=await f.run(request({body:'{}'}))
 assert.equal(response.status,200)
 assert.deepEqual(f.calls,[['claim',2,'android',iid],['authorize',did,lid],['send',nid],['finish',did,lid,'sent']])
 const body=await response.json();assert.equal(body.sent,1);assert.equal(body.claimed,1)
 assert.equal(JSON.stringify(body).includes(item.token),false)
})
test('denied or failed authorization never sends',async()=>{
 let sends=0,finishes=[]
 for(const authorize of [async()=>false,async()=>{throw Error('private failure')}]) {
  const f=fixture({providers:{android:async()=>{sends++;return'sent'}},authorize,finish:async(id,lease,result)=>{finishes.push(result);return true}})
  await f.run(request())
 }
 assert.equal(sends,0);assert.deepEqual(finishes,['cancelled'])
})
test('out-of-scope claims or extra sensitive payload are never delivered or echoed',async()=>{
 for(const invalid of [{...item,installation_id:nid},{...item,platform:'ios'},{...item,payload:{notification_id:nid,message:'sensitive'}}]){
  const f=fixture({claim:async()=>[invalid]})
  const response=await f.run(request());assert.equal(response.status,503);assert.equal(f.calls.length,0)
  assert.equal((await response.text()).includes('sensitive'),false)
 }
})
test('transport failure becomes retry; finish failure never claims accepted delivery as sent',async()=>{
 let finished
 const f=fixture({providers:{android:async()=>{throw Error('private token')}} ,finish:async(id,lease,result)=>{finished=result;return true}})
 const response=await f.run(request());assert.equal(response.status,503);assert.equal(finished,'retry')
 const failed=fixture({finish:async()=>false}), result=await failed.run(request())
 assert.equal(result.status,503);assert.equal((await result.json()).sent,0)
})
test('configuration stays disabled unless a single explicit staging DB, test allowlist, secrets and provider are present',()=>{
 assert.equal(mobilePushConfig({}).enabled,false)
 const ref='abcdefghijklmnopqrst'
 const config={MOBILE_PUSH_MODE:'staging',MOBILE_PUSH_STAGING_PROJECT_REF:ref,SUPABASE_URL:'https://'+ref+'.supabase.co',MOBILE_PUSH_STAGING_INSTALLATIONS:iid,
 SUPABASE_SERVICE_ROLE_KEY:serviceKey,MOBILE_PUSH_CRON_SECRET:cronSecret,MOBILE_PUSH_FCM_STAGING_PROJECT:'staging-only-test',MOBILE_PUSH_FCM_BEARER:'synthetic-provider-key-at-least-twenty'}
 assert.equal(mobilePushConfig(config).enabled,true)
 assert.equal(mobilePushConfig({...config,MOBILE_PUSH_MODE:'production'}).enabled,false)
 assert.equal(mobilePushConfig({...config,SUPABASE_URL:'https://different.example.test'}).enabled,false)
 assert.equal(mobilePushConfig({...config,MOBILE_PUSH_STAGING_INSTALLATIONS:'*'}).enabled,false)
 assert.equal(mobilePushConfig({...config,MOBILE_PUSH_FCM_BEARER:''}).enabled,false)
 assert.equal(mobilePushConfig({...config,MOBILE_PUSH_CRON_SECRET:serviceKey}).enabled,false)
})
test('FCM HTTP v1 sends only generic visible text and notification ID, never private content or IDs',async()=>{
 const requests=[]
 const send=fcmProvider({project:'staging-only-test',bearer:'synthetic-provider-key-at-least-twenty'},async(url,init)=>{requests.push({url,init});return Response.json({name:'accepted'})})
 assert.equal(await send({...item,message:'never send me'}),'sent')
 assert.equal(requests[0].url,'https://fcm.googleapis.com/v1/projects/staging-only-test/messages:send')
 const message=JSON.parse(requests[0].init.body).message
 assert.equal(message.token,item.token);assert.deepEqual(message.data,{notification_id:nid});assert.equal(message.notification.title,'Pomodolist')
 assert.equal(JSON.stringify(message).includes('never send me'),false);assert.equal(JSON.stringify(message).includes(iid),false)
 assert.equal(requests[0].init.redirect,'error')
})
test('FCM only invalidates explicit UNREGISTERED device response, not auth/project errors',async()=>{
 const config={project:'staging-only-test',bearer:'synthetic-provider-key-at-least-twenty'}
 const invalid=fcmProvider(config,async()=>Response.json({error:{details:[{'@type':'type.googleapis.com/google.firebase.fcm.v1.FcmError',errorCode:'UNREGISTERED'}]}},{status:404}))
 assert.equal(await invalid(item),'invalid')
 const generic=fcmProvider(config,async()=>Response.json({error:{status:'PERMISSION_DENIED'}},{status:403}))
 assert.equal(await generic(item),'retry')
})
test('APNs uses fixed sandbox only, generic alert, notification ID, same delivery ID, and no URL injection',async()=>{
 const requests=[],send=apnsSandboxProvider({topic:'app.pomodolist.staging',bearer:'synthetic-provider-key-at-least-twenty'},async(url,init)=>{requests.push({url,init});return Response.json({})})
 const ios={...item,platform:'ios',token:'a'.repeat(64)}
 assert.equal(await send(ios),'sent');assert.equal(requests[0].url,'https://api.sandbox.push.apple.com/3/device/'+ios.token)
 assert.equal(requests[0].init.headers['apns-id'],did);assert.equal(requests[0].init.headers['apns-push-type'],'alert')
 const payload=JSON.parse(requests[0].init.body);assert.equal(payload.notification_id,nid);assert.deepEqual(Object.keys(payload).sort(),['aps','notification_id'])
 assert.equal(await send({...ios,token:'../fake/path-sensitive'}),'invalid');assert.equal(requests.length,1)
 const expired=apnsSandboxProvider({topic:'app.pomodolist.staging',bearer:'synthetic-provider-key-at-least-twenty'},async()=>Response.json({reason:'Unregistered'},{status:410}))
 assert.equal(await expired(ios),'invalid')
})
