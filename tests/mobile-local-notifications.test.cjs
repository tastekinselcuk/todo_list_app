const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const now=Date.parse('2026-12-31T12:00:00Z')
function fixture(permission='granted'){
 const exports={}, pending=[], calls=[]
 const plugin={checkPermissions:async()=>({display:permission}),requestPermissions:async()=>{calls.push('prompt');return {display:permission}},getPending:async()=>({notifications:pending}),cancel:async({notifications})=>{calls.push('cancel');for(const n of notifications){const i=pending.findIndex(p=>p.id===n.id);if(i>=0)pending.splice(i,1)}},schedule:async({notifications})=>{calls.push('schedule');pending.push(...notifications)}}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/features/mobile/localNotifications.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,
 {exports,Date:class extends Date{static now(){return now}},require:n=>n==='@capacitor/core'?{Capacitor:{isNativePlatform:()=>true,isPluginAvailable:()=>true}}:{LocalNotifications:plugin}})
 return {api:exports,pending,calls}
}
const notice=(key='owner:workspace:1',at=now+5000)=>({key,at,title:'Pomodolist',body:'Reminder'})
test('notification plans omit expired/far future and duplicate keys; timer and routine IDs are disjoint',()=>{
 const {api}=fixture()
 const found=api.futureNotices('routine',[notice('old',now-1),notice('far',now+86400001),notice('a'),notice('a')],now)
 assert.equal(found.length,1);assert.equal(found[0].key,'a')
 assert.notEqual(api.noticeId('timer','a'),api.noticeId('routine','a'))
})
test('schedule reconciles idempotently, only cancels tagged owned notifications, does not prompt for exact alarms',async()=>{
 const {api,pending,calls}=fixture()
 pending.push({id:9,title:'Other',body:'Other'})
 await api.reconcileLocalNotices('routine',[notice()])
 assert.equal(pending.length,2)
 assert.equal(pending[1].isExactNotification,false)
 await api.reconcileLocalNotices('routine',[notice()])
 assert.deepEqual(calls,['schedule'])
 await api.reconcileLocalNotices('timer',[])
 assert.equal(pending.length,2)
 await api.reconcileLocalNotices('routine',[])
 assert.equal(pending.length,1);assert.equal(pending[0].id,9)
 assert.deepEqual(calls,['schedule','cancel'])
})
test('denied permission does not schedule or ask automatically; only explicit action prompts',async()=>{
 const {api,pending,calls}=fixture('denied')
 await api.reconcileLocalNotices('timer',[notice()])
 assert.equal(pending.length,0);assert.equal(calls.length,0)
 assert.equal(await api.requestLocalNotificationPermission(),'denied')
 assert.deepEqual(calls,['prompt'])
})
test('rapid reconciliation uses latest state and does not queue an obsolete account notice',async()=>{
 const {api,pending,calls}=fixture()
 await Promise.all([api.reconcileLocalNotices('timer',[notice('oldowner')]),api.reconcileLocalNotices('timer',[])])
 assert.equal(pending.length,0);assert.equal(calls.length,0)
})
