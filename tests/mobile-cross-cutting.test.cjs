const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { JSDOM } = require('jsdom')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { runInNewContext } = require('node:vm')

const dom=new JSDOM('<main data-mobile-app></main>',{pretendToBeVisual:true,url:'http://localhost/'})
for(const key of ['window','document','Document','ShadowRoot','Element','HTMLElement','SVGElement','Node','Event','MouseEvent'])global[key]=dom.window[key]
const vue=require('vue')
const stub={render:()=>null}
function compile(file,deps){
 const script=compileScript(parse(readFileSync(file,'utf8')).descriptor,{id:'mobile-cross',inlineTemplate:true}).content
 const compiled=ts.transpileModule(script,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
 const exports={}
 runInNewContext(compiled,{exports,require:name=>deps[name],document,window,setTimeout,clearTimeout})
 return exports.default
}
test('mobile assistant scope is touch-selectable, nested targets retain the drafted prompt, and back is layered',async()=>{
 const calls=[],closed=[]
 const store=vue.reactive({activeTab:'chat',busy:false,error:'',messages:[],pendingActions:[],actionHistory:[],settings:{},
   open:async()=>{},sendPrompt:async(text,mode,scope)=>calls.push({text,mode,scope})})
 const plan={id:'plans',label:'Planlar'}
 const notes={id:'notes',label:'Notlar',children:[plan,{id:'secure',label:'Güvenli Kasa',disabled:true}]}
 const deps={vue,'lucide-vue-next':{Sparkles:stub,X:stub,Settings:stub},
  '@/features/ai/stores/aiAssistant':{useAiAssistantStore:()=>store},
  '@/lib/aiNoteFormat':{structuredMarkdownToSafeHtml:()=>''},
  '@/features/ai/lib/aiClient':{getScopeChildren:path=>path.length?path.at(-1).children||[]:[notes],filterScopeOptions:options=>options,buildPromptScope:path=>path.map(x=>x.id)},
  '@/features/ai/components/AiActionPreviewCard.vue':{default:stub},
  '@/features/ai/components/AiProviderSettings.vue':{default:stub},
  '@/features/ai/components/AiWorkspacePreferences.vue':{default:stub},
 }
 const assistant=compile('src/features/ai/components/WorkspaceAssistant.vue',deps)
 const app=vue.createApp({setup:()=>()=>vue.h(assistant,{onClose:()=>closed.push(true)})});app.mount(document.querySelector('main'))
 const back=()=>window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))
 try{
   await vue.nextTick()
   const field=document.querySelector('[data-assistant-prompt-input]');field.value='Rapor hazırla';field.dispatchEvent(new Event('input',{bubbles:true}));await vue.nextTick()
   assert.ok(document.querySelector('.mobile-ai-full'))
   document.querySelector('[data-mobile-scope-toggle]').click();await vue.nextTick()
   document.querySelector('[data-slash-option=notes]').click();await vue.nextTick()
   assert.ok(document.querySelector('[data-slash-option=secure]').disabled)
   assert.equal(field.value,'Rapor hazırla')
   assert.equal(back(),false);await vue.nextTick();assert.equal(document.querySelector('[data-slash-scope-menu]'),null);assert.equal(closed.length,0)
   document.querySelector('[data-mobile-scope-toggle]').click();await vue.nextTick()
   document.querySelector('[data-slash-option=plans]').click();await vue.nextTick()
   assert.match(document.querySelector('[data-selected-scope-chips]').textContent,/Planlar/)
   field.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await vue.nextTick()
   assert.equal(calls[0].text,'Rapor hazırla');assert.equal(calls[0].mode,'chat');assert.deepEqual(Array.from(calls[0].scope),['notes','plans'])
   store.activeTab='history';await vue.nextTick();assert.equal(back(),false);assert.equal(store.activeTab,'chat');assert.equal(closed.length,0)
   assert.equal(back(),false);assert.equal(closed.length,1)
 }finally{app.unmount();assert.equal(back(),true)}
})
test('mobile cross-cutting controls preserve existing safe action boundaries',()=>{
 const read=p=>readFileSync(p,'utf8')
 const ai=read('src/features/ai/components/WorkspaceAssistant.vue')
 assert.match(ai,/store\.approvePendingAction\(updated, idx\)/)
 assert.match(ai,/store\.undoActionRun/)
 assert.match(ai,/store\.approveAllPendingActions/)
 const settings=read('src/views/WorkspaceCustomizer.vue')
 assert.match(settings,/settingsMenuOpen/)
 assert.match(settings,/WorkspaceManager/)
 assert.match(settings,/TeamsManager/)
 assert.match(settings,/sharing\.showManage\(\)/)
 assert.match(settings,/settingsStore\.toggleModule/)
 const profile=read('src/views/ProfileView.vue')
 assert.match(profile,/data-mobile-cover-position/)
 assert.match(profile,/data-mobile-gallery-position/)
 assert.match(profile,/if\(!editing\.value\|\|!isOwnerView\.value/)
 assert.match(profile,/if\(!hasDraftChanges\.value\)cancelEditing\(\)/)
 const search=read('src/components/ui/WorkspaceSearch.vue')
 assert.match(search,/@cancel\.prevent="close"/)
 assert.match(search,/props\.enabled\.includes\(hit\.module\)/)
 const trash=read('src/components/ui/WorkspaceTrash.vue')
 assert.match(trash,/v-if="item\.can_purge"/)
 assert.match(trash,/@click="ask\(item\)"/)
 assert.match(trash,/@cancel\.prevent="cancelConfirm"/)
 assert.match(trash,/if\(!target\|\|busy\.value\|\|!current\(\)\)return/)
 dom.window.close()
})
