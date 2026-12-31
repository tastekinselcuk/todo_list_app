const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const exp={}
const recurrence={}
const compile=(filename)=>ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
vm.runInNewContext(compile('src/features/PeriodicTasks/stores/periodicTasks.ts'),{exports:recurrence,require:name=>name==='@/lib/workspaceScope'?{defineWorkspaceStore:()=>()=>{}}:{},Date})
vm.runInNewContext(compile('src/lib/workspaceReminders.ts'),{exports:exp,Date,require:name=>name.includes('/stores/periodicTasks')?recurrence:{}})
const task={notify_browser:true,reminder_time:'09:00:00',frequency:'daily',created_at:'2026-12-01',completed_date:null,last_notified_at:null}
test('routine scheduling chooses one confirmed local occurrence, including overnight',()=>{
 const morning=new Date(2026,11,31,8,0)
 assert.equal(exp.nextRoutineNoticeAt(task,morning),new Date(2026,11,31,9).getTime())
 const evening=new Date(2026,11,31,20,0)
 assert.equal(exp.nextRoutineNoticeAt(task,evening),new Date(2027,0,1,9).getTime())
 assert.equal(exp.nextRoutineNoticeAt({...task,completed_date:'2026-12-31'},morning),null,'next day is outside 24h horizon')
 assert.equal(exp.nextRoutineNoticeAt({...task,notify_browser:false},evening),null)
 assert.equal(exp.nextRoutineNoticeAt({...task,reminder_time:'25:70'},evening),null)
})
test('weekly/monthly recurrence and prior completion remain authoritative',()=>{
 const now=new Date(2026,11,31,20)
 const tomorrow=new Date(2027,0,1,9)
 assert.equal(exp.nextRoutineNoticeAt({...task,frequency:'weekly',days_of_week:[tomorrow.getDay()]},now),tomorrow.getTime())
 assert.equal(exp.nextRoutineNoticeAt({...task,frequency:'weekly',days_of_week:[new Date(2027,0,2).getDay()]},now),null)
 assert.equal(exp.nextRoutineNoticeAt({...task,frequency:'monthly',day_of_month:1,completed_date:'2026-12-01'},now),tomorrow.getTime())
 assert.equal(exp.nextRoutineNoticeAt({...task,last_notified_at:tomorrow.toISOString()},now),null)
})
