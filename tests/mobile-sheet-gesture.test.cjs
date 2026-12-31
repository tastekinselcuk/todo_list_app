const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const {JSDOM}=require('jsdom')
const vue=require('vue')
const {parse,compileScript}=require('@vue/compiler-sfc')
const exported={}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/features/mobile/useMobileSheet.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exported,require})
const {useMobileSheet,resolveSheetSnap}=exported
test('snap rules never leave a half-open sheet and short taps do not change state',()=>{
 assert.equal(resolveSheetSnap('compact',-100),'expanded')
 assert.equal(resolveSheetSnap('expanded',100),'compact')
 assert.equal(resolveSheetSnap('compact',100),'dismiss')
 assert.equal(resolveSheetSnap('compact',-5),'compact')
 assert.equal(resolveSheetSnap('expanded',5),'expanded')
 assert.equal(resolveSheetSnap('compact',-20,-.7),'expanded')
})
test('touches on a mounted profile sheet expand, preserve ordinary content scrolling, collapse, and dismiss',async()=>{
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true,url:'http://localhost/'})
 const visualViewport=new dom.window.EventTarget();visualViewport.height=700;Object.defineProperty(dom.window,'visualViewport',{value:visualViewport})
 const doc=dom.window.document,runtime=require('@vue/runtime-dom'),prev=new Map(['Document','ShadowRoot'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
 for(const k of prev.keys())globalThis[k]=dom.window[k]
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'))}
 const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,createElement:(tag,ns)=>ns==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),createText:t=>doc.createTextNode(t),createComment:t=>doc.createComment(t),querySelector:s=>doc.querySelector(s),insertStaticContent(content,parent,anchor){const tpl=doc.createElement('template');tpl.innerHTML=content;const first=tpl.content.firstChild,last=tpl.content.lastChild;parent.insertBefore(tpl.content,anchor);return[first,last]}})
 const file='src/features/mobile/components/MobileAccountMenu.vue'
 const compiled=compileScript(parse(fs.readFileSync(file,'utf8')).descriptor,{id:'mobile-account-gesture',inlineTemplate:true}).content,mod={}
 const deps={'vue-i18n':{useI18n:()=>({t:k=>k})},'../useMobileSheet':exported,'@/components/ui/NotificationCenter.vue':{default:{render:()=>null}},'@/stores/auth':{useAuthStore:()=>({user:{id:'test',display_name:'Test'}})},'@/stores/profile':{useProfileStore:()=>({profile:{username:'test',bio:'bio'}})},'@/lib/accountProfile':{accountInitials:()=> 'T',accountName:()=> 'Test',openProfilePhotoPreview:()=>{},validAvatarUrl:()=>''},vue}
 vm.runInNewContext(ts.transpileModule(compiled,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:mod,require:k=>deps[k]||require(k),document:doc,window:dom.window})
 const events=[], app=renderer.createApp({setup:()=>()=>vue.h(mod.default,{onProfile:()=>events.push('profile'),onSettings:()=>events.push('settings'),onLogout:()=>events.push('logout')})})
 const send=(target,type,x,y)=>{
  const evt=new dom.window.Event(type,{cancelable:true,bubbles:true})
  Object.defineProperty(evt,'touches',{value:type==='touchend'?[]:[{clientX:x,clientY:y}]})
  Object.defineProperty(evt,'changedTouches',{value:[{clientX:x,clientY:y}]})
  target.dispatchEvent(evt);return evt.defaultPrevented
 }
 try{
  app.mount(doc.querySelector('main'));await vue.nextTick()
  doc.querySelector('.mobile-account-trigger').click();await vue.nextTick()
  const sheet=doc.querySelector('#mobile-account-sheet'),content=sheet.querySelector('.mobile-sheet-content'),grip=sheet.querySelector('[data-sheet-grip]')
  sheet.getBoundingClientRect=()=>({height:420})
  assert.equal(sheet.open,true);assert.equal(sheet.dataset.sheetState,'compact');assert.equal(sheet.style.getPropertyValue('--sheet-viewport-height'),'700px')
  const surface=sheet.querySelector('h3')
  send(surface,'touchstart',180,680);assert.equal(send(surface,'touchmove',180,470),true);await vue.nextTick()
  assert.equal(sheet.dataset.sheetDragging,'true');assert.ok(sheet.style.getPropertyValue('--sheet-drag-height'))
  send(surface,'touchend',180,470);await vue.nextTick()
  assert.equal(sheet.dataset.sheetState,'expanded');assert.equal(sheet.hasAttribute('data-sheet-dragging'),false);assert.equal(sheet.style.getPropertyValue('--sheet-viewport-height'),'700px')
  visualViewport.height=410;visualViewport.dispatchEvent(new dom.window.Event('resize'));await vue.nextTick();assert.equal(sheet.style.getPropertyValue('--sheet-viewport-height'),'410px')
  visualViewport.height=700;visualViewport.dispatchEvent(new dom.window.Event('resize'));await vue.nextTick();assert.equal(sheet.style.getPropertyValue('--sheet-viewport-height'),'700px')
  content.scrollTop=100;send(content,'touchstart',180,350);assert.equal(send(content,'touchmove',180,530),false);send(content,'touchend',180,530);await vue.nextTick();assert.equal(sheet.dataset.sheetState,'expanded')
  content.scrollTop=0;send(grip,'touchstart',190,70);send(grip,'touchmove',190,230);send(grip,'touchend',190,230);await vue.nextTick();assert.equal(sheet.dataset.sheetState,'compact')
  send(grip,'touchstart',190,460);send(grip,'touchmove',190,620);send(grip,'touchend',190,620);await vue.nextTick();assert.equal(sheet.open,false);assert.equal(events.length,0)
  doc.querySelector('.mobile-account-trigger').click();await vue.nextTick();grip.click();await vue.nextTick();assert.equal(sheet.dataset.sheetState,'expanded')
  sheet.dispatchEvent(new dom.window.Event('cancel',{cancelable:true}));await vue.nextTick();assert.equal(sheet.open,true);assert.equal(sheet.dataset.sheetState,'compact');assert.equal(sheet.style.getPropertyValue('--sheet-viewport-height'),'700px')
  sheet.dispatchEvent(new dom.window.Event('cancel',{cancelable:true}));await vue.nextTick();assert.equal(sheet.open,false)
 }finally{app.unmount();for(const [k,d]of prev){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}dom.window.close()}
})
test('older WebView viewport units have real vh fallback and both sheet contents independently scroll',()=>{
 const css=fs.readFileSync('src/features/mobile/sheet.css','utf8')
 assert.match(css,/height:calc\(100vh[^;]+;height:calc\(100dvh/)
 assert.match(css,/height:calc\(var\(--sheet-viewport-height, 100vh\) - 4px\)/)
 assert.match(css,/max-height:min\(88vh[^;]+;max-height:min\(88dvh/)
 assert.match(css,/\.mobile-sheet\[data-sheet-state\] \.mobile-sheet-content[\s\S]*?overflow-y:auto/)
 assert.match(css,/\.mobile-contact-sheet \.mobile-sheet-content\{[^}]*overflow-y:auto/)
})
