const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),vue=require('vue')
const {parse,compileScript}=require('@vue/compiler-sfc')

test('the same task view navigation stays above capture forms across list, board and calendar',async()=>{
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<main></main>'),doc=dom.window.document,runtime=require('@vue/runtime-dom'),calls=[]
 const previous=new Map(['Document','ShadowRoot'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));for(const key of previous.keys())globalThis[key]=dom.window[key]
 const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,createElement:(tag,ns)=>ns==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),createText:text=>doc.createTextNode(text),createComment:text=>doc.createComment(text),querySelector:selector=>doc.querySelector(selector),insertStaticContent(content,parent,anchor){const template=doc.createElement('template');template.innerHTML=content;const first=template.content.firstChild,last=template.content.lastChild;parent.insertBefore(template.content,anchor);return[first,last]}})
 const store=vue.reactive({ready:true,project:'',projects:[{id:'p',name:'Work',archived:false}],tasks:[],blocks:[],deadlines:[],counts:{todo:0,doing:0,done:0},total:0,hasMore:false,loading:false,saving:false,calendarReady:true,error:'',calendarError:'',calendarLoading:false,
  async setCalendarActive(active){calls.push(['calendar',active])},async selectProject(value){this.project=value},async load(){calls.push(['load'])},async loadCalendar(){calls.push(['loadCalendar'])},async mutate(...args){calls.push(['mutate',...args]);return true},async saveDetails(draft){calls.push(['saveDetails',draft]);return {}}})
 store.selectProject=async value=>{store.project=value}
 const navigation=vue.ref(null),navigationKey=Symbol(),reportKey=Symbol(),promotedKey=Symbol(),promoted=vue.ref(false),reports=[]
 const Calendar={setup:(_props,{slots})=>()=>vue.h('div',{class:'work-calendar'},[vue.h('div',{class:'calendar-chrome'},['Calendar controls',slots.projectControls?.()]),vue.h('div',{class:'calendar-grid'},'Calendar')])}
 const dependencies={vue:{...vue,defineAsyncComponent:()=>Calendar},'vue-i18n':{useI18n:()=>({t:key=>key})},'../stores/tasks':{useTasksStore:()=>store},'../lib/tasks':{taskStatuses:['todo','doing','done']},'@/stores/workspaces':{useWorkspacesStore:()=>({sessionKey:'scope',activeId:'workspace',userId:'user'})},'@/lib/workspaceScope':{useModuleLoad(){}},'@/lib/searchNavigation':{useSearchReveal(){}},'@/lib/workspaceNavigation':{workspaceNavigationKey:navigationKey,workspaceActiveViewKey:reportKey,workspacePromotedViewsKey:promotedKey},'@/lib/workspaceTrash':{},'./TaskRow.vue':{},'./WorkEditor.vue':{default:{props:['initialTitle','initialProject','draftId'],emits:['save'],setup:(p,{emit})=>()=>vue.h('button',{class:'save-draft',onClick:()=>emit('save',{taskId:p.draftId,task:{title:p.initialTitle,project_id:p.initialProject},times:[],removed:[]})},'Save')}},'./TaskCompletionDialog.vue':{},'./ProjectSelect.vue':{default:{props:['modelValue','projects','disabled'],emits:['update:modelValue'],setup:(p,{emit})=>()=>vue.h('select',{value:p.modelValue,disabled:p.disabled,onChange:event=>emit('update:modelValue',event.target.value)},[{id:'',name:'All'},...p.projects].map(option=>vue.h('option',{value:option.id},option.name)))}}}
 const exports={};vm.compileFunction(ts.transpileModule(compileScript(parse(fs.readFileSync('src/features/tasks/components/Tasks.vue','utf8')).descriptor,{id:'tasks-navigation-dom',inlineTemplate:true}).content,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,['exports','require','crypto'])(exports,name=>dependencies[name]||require(name),require('node:crypto').webcrypto)
 const app=renderer.createApp(exports.default);app.provide(navigationKey,navigation);app.provide(reportKey,(...args)=>reports.push(args));app.provide(promotedKey,promoted)
 const flush=async()=>{await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()}
 try{
  app.mount(doc.querySelector('main'));await flush()
  const toolbar=doc.querySelector('.workspace-toolbar'),nav=toolbar.firstElementChild,views=nav.querySelector('[aria-label="tasks.view"]')
  assert.equal(views.querySelectorAll('button').length,3);assert.equal(doc.querySelectorAll('[aria-label="tasks.view"]').length,1)
  assert.ok(doc.querySelector('.work-calendar'));assert.equal(toolbar.querySelector('form'),null);assert.equal(nav.querySelector('select'),null);assert.ok(doc.querySelector('.calendar-chrome select'));assert.equal(doc.querySelectorAll('select').length,1)
  for(const mode of ['list','board','calendar','list']){
   Array.from(views.querySelectorAll('button')).find(button=>button.textContent==='tasks.'+mode).click();await flush()
   assert.equal(toolbar.firstElementChild,nav,'switching views never moves or recreates navigation');assert.equal(doc.querySelectorAll('[aria-label="tasks.view"]').length,1)
   assert.deepEqual(reports.at(-1),['tasks',mode]);assert.equal(doc.querySelector('.workspace-toolbar'),toolbar)
   if(mode==='calendar'){assert.ok(doc.querySelector('.work-calendar'));assert.equal(toolbar.querySelector('form'),null);assert.equal(nav.querySelector('select'),null);assert.ok(doc.querySelector('.calendar-chrome select'));assert.equal(doc.querySelectorAll('select').length,1)}
   else {assert.equal(nav.nextElementSibling,toolbar.querySelector('form'));assert.ok(toolbar.querySelector('input[aria-label="tasks.title"]'))}
  }
  const project=nav.querySelector('select');project.value='p';project.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await flush();assert.equal(store.project,'p')
  const form=toolbar.querySelector('form'),input=form.querySelector('input');input.value='Prepare proposal';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await flush()
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();assert.equal(calls.some(call=>call[0]==='saveDetails'),false);doc.querySelector('.save-draft').click();await flush();const write=calls.find(call=>call[0]==='saveDetails');assert.equal(write[1].task.title,'Prepare proposal');assert.equal(write[1].task.project_id,'p');assert.equal(input.value,'')
  navigation.value={module:'tasks',view:'calendar'};await flush();assert.equal(toolbar.firstElementChild,nav);assert.ok(doc.querySelector('.work-calendar'))
  store.saving=true;await flush();assert.ok(Array.from(views.querySelectorAll('button')).every(button=>button.disabled))
  store.saving=false;promoted.value=true;await flush()
  assert.equal(doc.querySelector('.workspace-toolbar'),null,'actual workspace calendar has no redundant toolbar')
  const calendarProject=doc.querySelector('.calendar-chrome select')
  assert.equal(calendarProject.value,'p')
  calendarProject.value='';calendarProject.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await flush();assert.equal(store.project,'')
  const refresh=doc.querySelector('.calendar-chrome [aria-label="tasks.refresh"]');assert.ok(refresh)
  calls.length=0;refresh.click();await flush();assert.ok(calls.some(call=>call[0]==='load'));assert.ok(calls.some(call=>call[0]==='loadCalendar'))
  navigation.value={module:'tasks',view:'list'};await flush()
  assert.ok(doc.querySelector('.workspace-toolbar select'));assert.equal(doc.querySelector('.calendar-chrome'),null)
 }finally{app.unmount();dom.window.close();for(const[key,value]of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
})
