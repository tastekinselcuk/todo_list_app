const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs')
const source=path=>fs.readFileSync(path,'utf8')
const {parse,compileTemplate}=require('@vue/compiler-sfc')
test('mobile navigation and account components compile and use accessible modal sheets',()=>{
 for(const [file,id] of [['MobileNavigation','mobile-module-sheet'],['MobileAccountMenu','mobile-account-sheet']]){
  const text=source('src/features/mobile/components/'+file+'.vue')
  const parsed=parse(text)
  assert.deepEqual(parsed.errors,[])
  const result=compileTemplate({source:parsed.descriptor.template.content,id:file,filename:file+'.vue'})
  assert.deepEqual(result.errors,[])
  assert.ok(text.includes('id="'+id+'"'))
  assert.match(text,/showModal\(\)/)
  assert.match(text,/aria-labelledby=/)
  assert.match(text,/\.close\(\)/)
 }
})
test('mobile shell uses the actual module layout registry and excludes unavailable modules',()=>{
 const page=source('src/features/mobile/components/MobileNavigation.vue')
 assert.match(page,/tabsStore\.sections\(props\.enabled\)/)
 assert.match(page,/section\.tabs/)
 assert.match(page,/disabled="!enabled\.includes\('tasks'\)"/)
 assert.match(page,/emit\('module',id,view\)/)
 assert.ok(page.indexOf("emit('chat')")<page.indexOf("emit('voice')"))
 assert.match(page,/aria-current/)
})
test('mobile app is explicitly build-gated, retains the web rail, and binds real application actions',()=>{
 const app=source('src/App.vue')
 assert.match(app,/import\.meta\.env\.MODE === 'mobile'/)
 assert.match(app,/<WorkspaceRail v-if="!mobileBuild"/)
 assert.match(app,/<MobileNavigation v-if="mobileBuild"/)
 assert.match(app,/@module="goToWorkspace"/)
 assert.match(app,/@action="openWorkspaceAction"/)
 assert.match(app,/<MobileAccountMenu @profile="openProfile\(\)"/)
 assert.match(app,/<WorkspacePicker @manage="openWorkspaceSettings"/)
 assert.equal((app.match(/<VoiceRoomPanel\s*\/>/g)||[]).length,1)
})

test('mounted navigation dispatches real tab events, hides disabled module and closes catalog on selection',async()=>{
 const vm=require('node:vm'),ts=require('typescript'),vue=require('vue'),runtime=require('@vue/runtime-dom')
 const {JSDOM}=require('jsdom'), {compileScript}=require('@vue/compiler-sfc')
 const dom=new JSDOM('<main></main>'),doc=dom.window.document
 const globals=new Map(['Document','ShadowRoot'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 for(const key of globals.keys())globalThis[key]=dom.window[key]
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
 dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new dom.window.Event('close'))}
 const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,
 createElement:(tag,namespace)=>namespace==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),
 createText:text=>doc.createTextNode(text),createComment:text=>doc.createComment(text),querySelector:selector=>doc.querySelector(selector),
 insertStaticContent(content,parent,anchor){const template=doc.createElement('template');template.innerHTML=content;const first=template.content.firstChild,last=template.content.lastChild;parent.insertBefore(template.content,anchor);return[first,last]}})
 const events=[],enabled=vue.ref(['plans','detailed'])
 const mockTabs={sections:ids=>[{id:'notes',tabs:['plans','detailed','secure'].filter(id=>ids.includes(id)).map(module=>({module,value:module,label:'workspace.modules.'+module+'Name'}))}]}
 const sheetExports={}
 vm.compileFunction(ts.transpileModule(source('src/features/mobile/useMobileSheet.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,['exports','require'])(sheetExports,require)
 const deps={'../useMobileSheet':sheetExports,'vue-i18n':{useI18n:()=>({t:key=>key})},'@/stores/workspaceTabs':{useWorkspaceTabsStore:()=>mockTabs}}
 const sourceCode=compileScript(parse(source('src/features/mobile/components/MobileNavigation.vue')).descriptor,{id:'mobile-nav',inlineTemplate:true}).content
 const exports={}
 vm.compileFunction(ts.transpileModule(sourceCode,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,
 ['exports','require','document','window','ResizeObserver'])(exports,id=>deps[id]||require(id),doc,dom.window,class{observe(){}disconnect(){}})
 const app=renderer.createApp({setup:()=>()=>vue.h(exports.default,{active:'modules',currentModule:'plans',enabled:enabled.value,unreadCount:5,onModule:(...args)=>events.push(['module',...args]),onChat:()=>events.push(['chat']),onVoice:()=>events.push(['voice'])})})
 try {
 app.mount(doc.querySelector('main'));await vue.nextTick()
 const buttons=doc.querySelectorAll('nav button')
 assert.equal(buttons.length,4)
 assert.equal(buttons[1].disabled,true)
 buttons[2].click();buttons[3].click();buttons[0].click();await vue.nextTick()
 const dialog=doc.querySelector('#mobile-module-sheet')
 assert.equal(dialog.open,true)
 assert.equal(dialog.textContent.includes('secureName'),false)
 const detailed=[...dialog.querySelectorAll('button')].find(b=>b.textContent.includes('detailedName'))
 detailed.click();await vue.nextTick()
 assert.equal(dialog.open,false)
 assert.deepEqual(events,[['chat'],['voice'],['module','detailed',undefined]])
 enabled.value=['plans','detailed','tasks'];await vue.nextTick();assert.equal(buttons[1].disabled,false)
 buttons[1].click();assert.deepEqual(events.at(-1),['module','tasks','calendar'])
 }finally{app.unmount();dom.window.close();for(const [key,val] of globals){if(val)Object.defineProperty(globalThis,key,val);else delete globalThis[key]}}
})
