const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const vue=require('vue')
const {parse,compileScript}=require('@vue/compiler-sfc')
const {renderToString}=require('@vue/server-renderer')
const {JSDOM}=require('jsdom')
const dom=new JSDOM('')
const purifier=require('dompurify')(dom.window)
function load(source,dependencies={},globals={}) {
  const exports={}
  // Tiptap's configuration merge requires plain objects from the same JS realm.
  const environment={exports,require:name=>dependencies[name]|| (name === '@/lib/utils' ? load(fs.readFileSync('src/lib/utils.ts','utf8'), {}, globals) : null) ||require(name),console,URL,...globals}
  vm.compileFunction(ts.transpileModule(source.replaceAll('import.meta.env.MODE', JSON.stringify('test')),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,Object.keys(environment))(...Object.values(environment))
  return exports
}
const notes=load(fs.readFileSync('src/lib/noteContent.ts','utf8'),{'dompurify':{default:purifier}})
test('editor dismissal requires a native primary-button double-click outside the dialog rectangle',()=>{
  const {isDialogBackdropDoubleClick}=load(fs.readFileSync('src/lib/utils.ts','utf8'))
  const dialog=dom.window.document.createElement('dialog'),input=dom.window.document.createElement('input')
  dialog.append(input);dialog.open=true;dialog.getBoundingClientRect=()=>({left:100,top:100,right:500,bottom:500})
  let closed=0;for(const type of ['click','dblclick'])dialog.addEventListener(type,event=>{if(isDialogBackdropDoubleClick(event))closed++})
  const dispatch=(target,type,detail,x=20,y=20,button=0)=>target.dispatchEvent(new dom.window.MouseEvent(type,{bubbles:true,detail,clientX:x,clientY:y,button}))
  dispatch(dialog,'click',1);dispatch(dialog,'click',2);assert.equal(closed,0,'two click events are not treated as an intentional double-click')
  dispatch(dialog,'dblclick',1);dispatch(dialog,'dblclick',2,20,20,2);assert.equal(closed,0)
  dispatch(dialog,'dblclick',2,200,200);dispatch(input,'dblclick',2);assert.equal(closed,0,'editor padding and text selection never dismiss the dialog')
  dispatch(dialog,'dblclick',2);assert.equal(closed,1)
  dialog.open=false;dispatch(dialog,'dblclick',2);assert.equal(closed,1)
})
test('shared rich text removes executable markup while preserving formatting and images',()=>{
  const cleaned=notes.sanitizeNoteHtml('<script>alert(1)</script><img src="https://example.test/photo.png" onerror="alert(1)"><a href="javascript:alert(1)">Link</a><svg onload="alert(1)"></svg><iframe srcdoc="evil"></iframe><form><input autofocus onfocus="alert(1)"></form><strong>Keep</strong><span style="color:var(--tt-color-text-red)">Color</span>')
  const document=new JSDOM(cleaned).window.document
  assert.equal(document.querySelector('script,svg,iframe,form,input'),null)
  assert.equal(document.querySelector('img').getAttribute('onerror'),null)
  assert.equal(document.querySelector('a').getAttribute('href'),null)
  assert.equal(document.querySelector('strong').textContent,'Keep')
  assert.equal(document.querySelector('img').src,'https://example.test/photo.png')
  assert.match(document.querySelector('span').getAttribute('style'),/--tt-color-text-red/)
})
test('note HTML sanitization fails closed when DOMPurify cannot produce a fragment',()=>{
  const unavailable=load(fs.readFileSync('src/lib/noteContent.ts','utf8'),{'dompurify':{default:{sanitize:()=>null}}})
  assert.throws(()=>unavailable.sanitizeNoteHtml('<p>Existing content</p>'),/NOTE_SANITIZATION_FAILED/)
})
function component(file,role,props,extra={}) {
  const access={useModuleAccess:()=>({canWrite:vue.computed(()=>role!=='viewer')})}
  const dependencies={'@/lib/workspaceScope':access,'@/stores/ui':{useUIStore:()=>({addToast(){}})},
    'vue-i18n':{useI18n:()=>({t:key=>key})},
    '../stores/periodicTasks':{isCompletedForPeriod:()=>false},
    '@/lib/noteContent':notes,...extra}
  const descriptor=parse(fs.readFileSync(file,'utf8')).descriptor
  const result=load(compileScript(descriptor,{id:'permissions-test',inlineTemplate:true}).content,dependencies).default
  const app=vue.createSSRApp(result,props)
  app.config.globalProperties.$t=key=>key
  return renderToString(app).then(html=>new JSDOM(html).window.document)
}
test('viewer quick notes keep copy available and hide deletion',async()=>{
  const props={note:{id:'note',content:'Shared note',completed:false}}
  const viewer=await component('src/features/quick_notes/components/QuickNoteItem.vue','viewer',props)
  const editor=await component('src/features/quick_notes/components/QuickNoteItem.vue','editor',props)
  assert.equal(viewer.querySelectorAll('button').length,1)
  assert.equal(editor.querySelectorAll('button').length,2)
  assert.match(viewer.body.textContent,/Shared note/)
})
test('focused code reader switches to editing in the same dialog, ignores backdrop clicks and keeps closing explicit',async()=>{
  installNoteEditorDOM()
  const doc=dom.window.document,runtime=require('@vue/runtime-dom'),prototype=dom.window.HTMLDialogElement.prototype
  const oldShow=prototype.showModal,oldClose=prototype.close
  prototype.showModal=function(){this.open=true}
  prototype.close=function(){if(this.open){this.open=false;this.dispatchEvent(new dom.window.Event('close'))}}
  const overflow=doc.body.style.overflow,rootOverflow=doc.documentElement.style.overflow,gutter=doc.documentElement.style.scrollbarGutter
  const props=vue.reactive({modelValue:{title:'Example',language:'plaintext',code:'Example code'},languageOptions:[{value:'plaintext',label:'Plain Text'}],label:'Example',submitLabel:'Save',viewing:true,canEdit:true,saving:false})
  const events=[],descriptor=parse(fs.readFileSync('src/features/code_snippets/components/CodeSnippetEditor.vue','utf8')).descriptor
  const compiled=load(compileScript(descriptor,{id:'focused-code-dom',inlineTemplate:true}).content,{
    'vue-i18n':{useI18n:()=>({t:key=>key})},
    '@/components/ui/CustomSelect.vue':{default:{setup:()=>()=>vue.h('span','Language')}},
    './SnippetCodeInput.vue':{__esModule:true,default:{props:['modelValue'],emits:['ready'],setup:(_props,{emit})=>{vue.onMounted(()=>emit('ready'));return()=>vue.h('div',{class:'cm-content',tabindex:0},'Code editor')}}},
  },{document:doc}).default
  const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,
    createElement:(tag,namespace)=>namespace==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),
    createText:value=>doc.createTextNode(value),createComment:value=>doc.createComment(value),querySelector:selector=>doc.querySelector(selector),
    insertStaticContent(content,parent,anchor){const template=doc.createElement('template');template.innerHTML=content;const first=template.content.firstChild,last=template.content.lastChild;parent.insertBefore(template.content,anchor);return[first,last]},
  })
  const target=doc.createElement('div');doc.body.append(target)
  const app=renderer.createApp({setup:()=>()=>vue.h(compiled,{...props,onEdit:()=>props.viewing=false,onCancel:()=>props.viewing=true,onClose:()=>events.push('close'),onSave:()=>events.push('save')},{preview:()=>vue.h('pre','Example code')})})
  try{
    app.mount(target);await vue.nextTick();await vue.nextTick()
    const dialog=doc.querySelector('dialog.note-edit-dialog'),reader=dialog.querySelector('.code-preview')
    dialog.getBoundingClientRect=()=>({left:100,top:100,right:800,bottom:700})
    assert.equal(dialog.open,true);assert.equal(doc.body.style.overflow,'hidden');assert.equal(doc.activeElement,reader)
    dialog.click();assert.deepEqual(events,[],'clicking the backdrop must not close the reader')
    dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));assert.deepEqual(events,[],'reading mode cannot submit a write')
    const editButton=[...dialog.querySelectorAll('button')].find(button=>button.textContent.includes('code.edit'));editButton.click()
    await new Promise(resolve=>setImmediate(resolve))
    await vue.nextTick();await vue.nextTick()
    assert.equal(doc.querySelector('dialog.note-edit-dialog'),dialog,'editing keeps the same modal and page scroll lock')
    assert.equal(dialog.querySelector('.code-preview'),null);assert.equal(doc.activeElement,dialog.querySelector('.cm-content'))
    props.saving=true;await vue.nextTick()
    dialog.dispatchEvent(new dom.window.MouseEvent('dblclick',{bubbles:true,detail:2,clientX:20,clientY:20}));assert.deepEqual(events,[],'saving blocks backdrop dismissal too')
    dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.deepEqual(events,[])
    props.saving=false;await vue.nextTick()
    dialog.dispatchEvent(new dom.window.MouseEvent('dblclick',{bubbles:true,detail:2,clientX:20,clientY:20}));assert.deepEqual(events,['close'])
    events.length=0
    dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.deepEqual(events,['close'])
    dialog.querySelector('button[aria-label="common.close"]').click();assert.deepEqual(events,['close','close'])
    props.viewing=true;props.canEdit=false;await vue.nextTick()
    assert.equal([...dialog.querySelectorAll('button')].some(button=>button.textContent.includes('code.edit')),false,'read-only members retain reading and copy without editing')
  }finally{
    app.unmount();target.remove();prototype.showModal=oldShow;prototype.close=oldClose
    assert.equal(doc.body.style.overflow,overflow);assert.equal(doc.documentElement.style.overflow,rootOverflow);assert.equal(doc.documentElement.style.scrollbarGutter,gutter)
  }
})

test('detailed-note cards open a focused reader, edit in the same dialog and keep controls, read-only access and explicit dismissal intact',async()=>{
  installNoteEditorDOM()
  const doc=dom.window.document,runtime=require('@vue/runtime-dom'),prototype=dom.window.HTMLDialogElement.prototype
  const oldShow=prototype.showModal,oldClose=prototype.close
  prototype.showModal=function(){this.open=true}
  prototype.close=function(){if(this.open){this.open=false;this.dispatchEvent(new dom.window.Event('close'))}}
  const overflow=doc.body.style.overflow,rootOverflow=doc.documentElement.style.overflow,gutter=doc.documentElement.style.scrollbarGutter
  const canWrite=vue.ref(true),actions=[],moves=[],copies=[],props=vue.reactive({todo:{id:'note',title:'Research note',description:'<p>Full note detail</p>',categoryId:'work',completed:false,version:1,createdAt:'2026-10-25'},color:'#287755',categoryName:'Work'})
  let success=false,writes=0,editorEmit
  const store=vue.reactive({categories:[{id:'work',name:'Work'}],todos:[props.todo],async addCategory(category){this.categories.push({...category,id:'research'});return {success:true}},async updateTodo(note){writes++;if(!success)return false;props.todo={...note,version:note.version+1};this.todos=[props.todo];return true}})
  const RichTextEditor={props:['modelValue','disabled','fitHeight'],emits:['update:modelValue','busy-change'],setup(props,{emit}){editorEmit=emit;return()=>props.disabled?vue.h('div',{class:'rich-note-reader'},props.modelValue):vue.h('textarea',{class:'rich-note-writer',value:props.modelValue,onInput:event=>emit('update:modelValue',event.target.value)})}}
  const descriptor=parse(fs.readFileSync('src/features/todos/components/TodoCard.vue','utf8')).descriptor
  const CategoryPanel=load(compileScript(parse(fs.readFileSync('src/features/todos/components/CategoryModal.vue','utf8')).descriptor,{id:'edit-note-category-dom',inlineTemplate:true}).content,{
    vue:{...vue,Transition:(_props,{slots})=>slots.default?.()},'vue-i18n':{useI18n:()=>({t:key=>key})},
    '@/features/todos/stores/todo':{useTodoStore:()=>store},'@/stores/ui':{useUIStore:()=>({addToast(){}})},'@/components/ui/ColorPalette.vue':{default:{setup:()=>()=>vue.h('span','Colors')}},
  },{document:doc,window:dom.window}).default
  const Select=load(compileScript(parse(fs.readFileSync('src/components/ui/CustomSelect.vue','utf8')).descriptor,{id:'edit-category-select',inlineTemplate:true}).content,{vue:{...vue,Transition:(_props,{slots})=>slots.default?.()}},{document:doc,window:dom.window}).default
  const Card=load(compileScript(descriptor,{id:'focused-note-dom',inlineTemplate:true}).content,{
    'vue-i18n':{useI18n:()=>({t:key=>key,locale:vue.ref('tr')})},
    '@/lib/workspaceScope':{useModuleAccess:()=>({canWrite}),useWorkspaceDraft:(_key,value)=>vue.ref(value)},
    '@/stores/ui':{useUIStore:()=>({addToast(){}})},'@/features/todos/stores/todo':{useTodoStore:()=>store,TODO_TITLE_MAX_LENGTH:120},
    '@/components/ui/CustomSelect.vue':{default:Select},'./RichTextEditor.vue':{__esModule:true,default:RichTextEditor},
    './CategoryModal.vue':{default:CategoryPanel},
  },{document:doc,navigator:{clipboard:{async writeText(value){copies.push(value)}}}}).default
  const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,
    createElement:(tag,namespace)=>namespace==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),
    createText:value=>doc.createTextNode(value),createComment:value=>doc.createComment(value),querySelector:selector=>doc.querySelector(selector),
    insertStaticContent(content,parent,anchor){const template=doc.createElement('template');template.innerHTML=content;const first=template.content.firstChild,last=template.content.lastChild;parent.insertBefore(template.content,anchor);return[first,last]},
  })
  const target=doc.createElement('div');doc.body.append(target)
  const app=renderer.createApp({setup:()=>()=>vue.h(Card,{...props,onToggle:()=>actions.push('toggle'),onMove:direction=>moves.push(direction),onDelete:()=>actions.push('delete')})})
  const flush=async()=>{await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()}
  try{
    app.mount(target);await flush()
    const article=target.querySelector('article'),dialog=doc.querySelector('dialog.note-edit-dialog'),heading=article.querySelector('.note-heading')
    dialog.getBoundingClientRect=()=>({left:100,top:100,right:800,bottom:700})
    assert.equal(article.querySelector('.note-reveal'),null);assert.equal(dialog.open,false)
    assert.equal(article.querySelector('.note-check'),null);const handle=article.querySelector('.note-drag-handle');assert.equal(handle.querySelectorAll('svg circle').length,6);handle.click();handle.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));handle.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.deepEqual(moves,[-1,1]);article.querySelector('.delete-action').click();article.querySelector('[aria-label="common.copy"]').click();await flush()
    assert.deepEqual(actions,['delete']);assert.equal(copies.length,1);assert.equal(dialog.open,false,'card actions do not open the reader')
    article.querySelector('.note-preview').click();await flush()
    assert.equal(dialog.open,true);assert.equal(doc.body.style.overflow,'hidden');assert.equal(doc.activeElement,dialog.querySelector('.note-focused-reader'))
    assert.ok(dialog.querySelector('.rich-note-reader'));assert.equal(dialog.querySelector('input,textarea'),null);dialog.querySelector('[aria-label="todo.toggleCompletion"]').click();assert.deepEqual(actions,['delete','toggle'])
    dialog.click();await flush();assert.equal(dialog.open,true,'one accidental backdrop click never closes the note')
    dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes,0,'reading cannot write')
    Array.from(dialog.querySelectorAll('button')).find(button=>button.textContent.includes('common.edit')).click();await flush()
    assert.equal(doc.querySelector('dialog.note-edit-dialog'),dialog);assert.equal(dialog.open,true);assert.equal(doc.activeElement,dialog.querySelector('input'))
    const categoryTrigger=dialog.querySelector('[aria-label="todo.category"]');categoryTrigger.click();await flush();dialog.querySelector('[data-select-action]').click();await flush()
    const categoryDialog=doc.querySelector('dialog.category-dialog'),categoryName=categoryDialog.querySelector('input[aria-label="todo.categoryName"]');categoryName.value='Research';categoryName.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    categoryDialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush()
    assert.equal(categoryDialog.open,false);assert.equal(doc.activeElement,categoryTrigger);assert.equal(dialog.querySelectorAll('form').length,1);assert.equal(dialog.open,true)
    assert.match(categoryTrigger.textContent,/Research/)
    assert.equal(writes,0,'category creation inside an existing note cannot submit that note')
    const writer=dialog.querySelector('.rich-note-writer');writer.value='<p>Updated rich note</p>';writer.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush()
    assert.equal(writes,1);assert.equal(dialog.querySelector('.rich-note-writer').value,'<p>Updated rich note</p>','failed saves retain the draft')
    editorEmit('busy-change',true);await flush();dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(dialog.open,true)
    editorEmit('busy-change',false);success=true;dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush()
    assert.equal(writes,2);assert.equal(dialog.open,true);assert.equal(dialog.querySelector('.rich-note-reader').textContent,'<p>Updated rich note</p>')
    assert.equal(props.todo.categoryId,'research','saving the edited note uses the category created in its own editor')
    dialog.dispatchEvent(new dom.window.MouseEvent('dblclick',{bubbles:true,detail:2,clientX:20,clientY:20}));await flush();assert.equal(dialog.open,false);assert.equal(doc.activeElement,heading)
    canWrite.value=false;await flush();heading.click();await flush()
    assert.equal(dialog.open,true);assert.equal(dialog.querySelector('input,textarea,button[type="submit"]'),null)
    assert.equal(Array.from(dialog.querySelectorAll('button')).some(button=>button.textContent.includes('common.edit')),false)
    dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await flush();assert.equal(dialog.open,false)
  }finally{
    app.unmount();target.remove();prototype.showModal=oldShow;prototype.close=oldClose
    assert.equal(doc.body.style.overflow,overflow);assert.equal(doc.documentElement.style.overflow,rootOverflow);assert.equal(doc.documentElement.style.scrollbarGutter,gutter)
  }
})

function reminderFormFixture(editTask=null) {
  const descriptor=parse(fs.readFileSync('src/features/PeriodicTasks/components/PeriodicTaskForm.vue','utf8')).descriptor
  const result=load(compileScript(descriptor,{id:'reminder-form'}).content,{
    '@/lib/workspaceScope':{useWorkspaceDraft:(_key,value)=>vue.ref(value)},
    '@/components/ui/CustomSelect.vue':{default:{}},
    'vue-i18n':{useI18n:()=>({t:key=>key,locale:vue.ref('tr')})},
  }).default
  const events=[],props=vue.reactive({editTask,loading:false})
  let state,exposed
  const renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  const app=renderer.createApp({setup(){state=result.setup(props,{expose:value=>exposed=value,emit:(...args)=>events.push(args)});return()=>vue.h('div')}})
  app.mount({})
  return {state,props,events,reset:()=>exposed.resetForm(),close:()=>app.unmount()}
}

test('minimal reminder form validates time and recurrence, and retains the draft until a confirmed save',async()=>{
  const f=reminderFormFixture()
  try {
    f.state.form.title='  Pay the bill  '
    f.state.submit()
    assert.equal(f.events[0][1].title,'Pay the bill');assert.equal(f.events[0][1].category,'other')
    assert.equal(f.events[0][1].notifyBrowser,true);assert.equal(f.state.form.title,'  Pay the bill  ','an emitted request may fail, so its draft must remain')
    f.state.form.reminderTime='25:00';f.state.submit();assert.equal(f.events.length,1)
    f.state.form.reminderTime='08:30';f.state.setFrequency('weekly');await vue.nextTick()
    assert.equal(f.state.form.daysOfWeek.length,1,'weekly reminders default to today')
    f.state.toggleDay(f.state.form.daysOfWeek[0]);f.state.submit();assert.equal(f.events.length,1)
    f.state.toggleDay(1);f.state.toggleDay(3);f.state.submit();assert.deepEqual(Array.from(f.events[1][1].daysOfWeek),[1,3])
    f.state.setFrequency('custom');f.state.form.intervalDays=0;f.state.submit();assert.equal(f.events.length,2)
    f.state.form.intervalDays=366;f.state.submit();assert.equal(f.events.length,2)
    f.state.form.intervalDays=7;f.state.submit();assert.equal(f.events[2][1].intervalDays,7)
    f.state.setFrequency('yearly');f.state.form.monthOfYear=2;f.state.form.dayOfMonth=31;await vue.nextTick()
    assert.equal(f.state.form.dayOfMonth,29);assert.equal(f.state.dayOptions.value.length,29)
    f.props.loading=true;f.state.submit();assert.equal(f.events.length,3)
    f.reset();assert.equal(f.state.form.title,'')
  }finally{f.close()}
})

test('editing an existing reminder preserves its old notes, category, interval anchor and personal delivery preferences',()=>{
  const f=reminderFormFixture({id:'existing',title:'Read',notes:'Older additional detail',category:'work',frequency:'custom',interval_days:5,anchor_date:'2026-10-01',reminder_time:'10:45',notify_browser:false,notify_email:true})
  try{
    f.state.form.title='Read chapter two';f.state.submit()
    const input=f.events[0][1]
    assert.equal(input.notes,'Older additional detail');assert.equal(input.category,'work');assert.equal(input.anchorDate,'2026-10-01')
    assert.equal(input.notifyBrowser,false);assert.equal(input.notifyEmail,true);assert.equal(input.reminderTime,'10:45')
    f.state.setDelivery('both');assert.equal(f.state.form.notifyBrowser,true);assert.equal(f.state.form.notifyEmail,true)
  }finally{f.close()}
})

test('viewer routines keep their content but disable completion and hide edit and delete',async()=>{
  const props={task:{id:'task',title:'Routine',frequency:'daily',category:'habit'}}
  const viewer=await component('src/features/PeriodicTasks/components/PeriodicTaskItem.vue','viewer',props)
  assert.equal(viewer.querySelectorAll('button').length,2)
  assert.equal(viewer.querySelectorAll('button:disabled').length,2)
  const editor=await component('src/features/PeriodicTasks/components/PeriodicTaskItem.vue','editor',props)
  assert.equal(editor.querySelectorAll('button').length,4)
  assert.equal(editor.querySelectorAll('button:disabled').length,0)
})
test('shared vault URLs permit only HTTP(S) and viewer note controls retain copying',async()=>{
  const file='src/features/secure_notes/components/SecureNoteItem.vue'
  const props={note:{id:'note',title:'Private',type:'password',username:'User',created_at:'2026-10-09',url:'javascript:alert(1)'}}
  const viewer=await component(file,'viewer',props)
  assert.equal(viewer.querySelector('a'),null)
  assert.equal(viewer.querySelectorAll('button').length,3)
  const editor=await component(file,'editor',{note:{...props.note,url:'https://example.test'}})
  assert.equal(editor.querySelectorAll('button').length,5)
  assert.equal(editor.querySelector('a'),null,'URLs appear in the expanded details')
})
function installNoteEditorDOM() {
  for(const [name,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,Node:dom.window.Node,HTMLElement:dom.window.HTMLElement,MutationObserver:dom.window.MutationObserver,DOMParser:dom.window.DOMParser,Event:dom.window.Event,getComputedStyle:dom.window.getComputedStyle,requestAnimationFrame:callback=>setTimeout(callback,0),cancelAnimationFrame:clearTimeout}))
    Object.defineProperty(globalThis,name,{value,writable:true,configurable:true})
  dom.window.HTMLElement.prototype.scrollIntoView=()=>{}
  dom.window.Range.prototype.getClientRects=()=>[]
  dom.window.Range.prototype.getBoundingClientRect=()=>({left:0,right:0,top:0,bottom:0,width:0,height:0})
}
function noteExtensions(){
  return load(fs.readFileSync('src/lib/noteEditor.ts','utf8'),{'./noteContent':notes},{document:dom.window.document}).createNoteExtensions()
}
function makeNoteEditor(html,editable=true){
  installNoteEditorDOM()
  return new (require('@tiptap/core').Editor)({element:dom.window.document.createElement('div'),extensions:noteExtensions(),content:notes.sanitizeNoteHtml(html),editable})
}

const sourceTools=load(fs.readFileSync('src/lib/noteSource.ts','utf8'),{'./noteContent':notes},{document:dom.window.document})
const textNode=(text,marks)=>({type:'text',text,...(marks?{marks}:{})})
const paragraph=(...content)=>({type:'paragraph',content})
const block=(type,content,attrs)=>({type,content,attrs})
const pathRef='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.webp'
const examples=[
  ...[1,2,3].map(level=>['heading '+level,'<h'+level+'>Title</h'+level+'>',[block('heading',[textNode('Title')],{level})]]),
  ...Object.entries({strong:'bold',em:'italic',s:'strike',u:'underline',code:'code'}).map(([tag,type])=>[type,'<p><'+tag+'>T</'+tag+'></p>',[paragraph(textNode('T',[{type}]))]]),
  ['colors','<p><span style="color: red; background-color: yellow">X</span><mark data-color="blue" style="background-color: blue">Y</mark></p>',
    [paragraph(textNode('X',[{type:'textStyle',attrs:{color:'red',backgroundColor:'yellow'}}]),textNode('Y',[{type:'highlight',attrs:{color:'blue'}}]))]],
  ['nested lists','<ol start="3"><li><p>A</p><ul><li><p>B</p></li></ul></li></ol>',
    [block('orderedList',[block('listItem',[paragraph(textNode('A')),block('bulletList',[block('listItem',[paragraph(textNode('B'))])])])],{start:3})]],
  ['tasks','<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>A</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>B</p></li></ul></li></ul>',
    [block('taskList',[block('taskItem',[paragraph(textNode('A')),block('taskList',[block('taskItem',[paragraph(textNode('B'))],{checked:false})])],{checked:true})])]],
  ['details','<details><summary>Q</summary><div data-type="detailsContent"><p>A</p></div></details>',
    [block('details',[block('detailsSummary',[textNode('Q')]),block('detailsContent',[paragraph(textNode('A'))])])]],
  ['table','<table><tr><th colspan="2" colwidth="120,120"><p>X</p></th></tr><tr><td colwidth="120"><p>Y</p></td><td colwidth="120"><p>Z</p></td></tr></table>',
    [block('table',[block('tableRow',[block('tableHeader',[paragraph(textNode('X'))],{colspan:2,colwidth:[120,120]})]),block('tableRow',['Y','Z'].map(x=>block('tableCell',[paragraph(textNode(x))],{colwidth:[120]})))])]],
  ['link','<p><a href="https://example.org/" title="Help">X</a></p>',[paragraph(textNode('X',[{type:'link',attrs:{href:'https://example.org/',title:'Help'}}]))]],
  ['quote and breaks','<blockquote><p>A<br>B</p></blockquote><hr>',[block('blockquote',[paragraph(textNode('A'),{type:'hardBreak'},textNode('B'))]),{type:'horizontalRule'}]],
  ['code block','<pre><code class="language-js">a &lt; b\n  c</code></pre>',[block('codeBlock',[textNode('a < b\n  c')],{language:'js'})]],
  ['images','<p><img data-note-image="'+pathRef+'" data-width="50" data-align="right" data-caption="Sample" alt="A"><img src="https://example.org/a" title="B"><img src="data:image/png;base64,AA=="></p>',
    [paragraph({type:'image',attrs:{storagePath:pathRef,displayWidth:50,alignment:'right',caption:'Sample',alt:'A'}},{type:'image',attrs:{src:'https://example.org/a',title:'B'}},{type:'image',attrs:{src:'data:image/png;base64,AA=='}})]],
]
for (const [label,html,content] of examples) test('note source HTML and JSON round-trip through saved description: '+label,()=>{
  const original=makeNoteEditor(html), target=makeNoteEditor('<p>Before</p>')
  try{
    const base=target.state.doc
    const expected=original.getJSON()
    assert.deepEqual(sourceTools.inspectSource(target.schema,html,'html').doc.toJSON(),expected)
    assert.deepEqual(sourceTools.inspectSource(target.schema,JSON.stringify({type:'doc',content}),'json').doc.toJSON(),expected)
    for (const format of ['html','json']){
      const source=sourceTools.exportSource(original.state.doc,format)
      const result=sourceTools.inspectSource(target.schema,source,format)
      assert.deepEqual(result.report,[])
      assert.equal(result.changed,false)
      assert.ok(target.state.doc.eq(base))
      sourceTools.applySource(target,base,result.doc,'replace')
      assert.deepEqual(target.getJSON(),expected)
      const refreshed=makeNoteEditor(notes.sanitizeNoteHtml(target.getHTML()))
      try{assert.deepEqual(refreshed.getJSON(),expected)}finally{refreshed.destroy()}
      assert.ok(target.commands.undo())
      assert.ok(target.state.doc.eq(base))
    }
  }finally{original.destroy();target.destroy()}
})

test('source reports unsupported fields, isolates undo and rejects stale or read-only edits',()=>{
  const e=makeNoteEditor('<p>old</p>')
  try{
    const base=e.state.doc
    const result=sourceTools.inspectSource(e.schema,'<section><p custom="1" style="position:fixed">new</p></section>','html')
    assert.deepEqual(result.report,['p[custom]','p[style.position]','<section>'])
    let transactions=0
    e.on('transaction',()=>transactions++)
    sourceTools.applySource(e,base,result.doc,'append')
    assert.equal(transactions,1)
    assert.equal(e.getHTML(),'<p>old</p><p>new</p>')
    assert.throws(()=>sourceTools.applySource(e,base,result.doc,'replace'))
    e.commands.insertContentAt(e.state.doc.content.size-1,'!')
    e.commands.undo()
    assert.equal(e.getHTML(),'<p>old</p><p>new</p>')
    e.commands.undo()
    assert.ok(e.state.doc.eq(base))
    e.setEditable(false)
    assert.throws(()=>sourceTools.applySource(e,base,result.doc,'append'))
  }finally{e.destroy()}
})
test('native details, inline formatting and checkbox HTML survive schema conversion',()=>{
  const e=makeNoteEditor('<p>draft</p>')
  try{
    const inspect=html=>sourceTools.inspectSource(e.schema,html,'html')
    const result=inspect('<details><summary>T</summary><p style="font-weight:bold;font-style:italic;color:red;text-decoration:underline">body</p></details>')
    assert.equal(result.doc.firstChild.lastChild.type.name,'detailsContent')
    assert.equal(result.doc.firstChild.lastChild.textContent,'body')
    assert.deepEqual(result.doc.firstChild.lastChild.firstChild.firstChild.marks.map(m=>m.type.name).sort(),['bold','italic','textStyle','underline'])
    assert.equal(inspect('<ul data-type="taskList"><li data-type="taskItem"><label><input type="checkbox" checked></label><p>Done</p></li></ul>').doc.firstChild.firstChild.attrs.checked,true)
    const json=JSON.stringify({type:'doc',content:[{type:'paragraph',attrs:{unsupported:1}}]})
    assert.deepEqual(sourceTools.inspectSource(e.schema,json,'json').report,['paragraph[unsupported]'])
  }finally{e.destroy()}
})
test('source refuses active HTML, unsafe mark and image attributes, malformed trees and DOM specs',()=>{
  const e=makeNoteEditor('<p>original</p>')
  try{
    for (const input of ['<script>alert(1)</script>','<svg onload="x"></svg>','<iframe srcdoc="x"></iframe>','<img onerror="x">','<a href="java&#x73;cript:alert(1)">bad</a>','<p style="background:url(x)">x</p>','<object></object>','<input type="checkbox">','<img src="data:image/svg+xml;base64,AA==">','<img data-note-image="../path">'])
      assert.throws(()=>sourceTools.inspectSource(e.schema,input,'html'),input)
    for (const node of [paragraph({type:'image',attrs:{src:'javascript:x'}}),paragraph(textNode('x',[{type:'link',attrs:{href:'javascript:x'}}])),paragraph(textNode('x',[{type:'textStyle',attrs:{color:'red;background:url(x)'}}])),paragraph({type:'image',attrs:{alt:['script',{},'x']}}),{type:'script'},textNode('bad'),paragraph({type:'heading'}),{type:'heading',attrs:{level:6}}])
      assert.throws(()=>sourceTools.inspectSource(e.schema,JSON.stringify({type:'doc',content:[node]}),'json'))
    assert.equal(e.getHTML(),'<p>original</p>')
  }finally{e.destroy()}
})

test('rich-note HTML keeps tasks, tables, safe colors and private image references while removing executable and overlay markup',()=>{
  const path='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.webp'
  const clean=notes.sanitizeNoteHtml('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox"></label><div><p>Done</p></div></li></ul><details><summary>Section</summary><div data-type="detailsContent"><p>Body</p></div></details><table><tr><td colspan="2" colwidth="100,100">Cell</td></tr></table><img data-note-image="'+path+'" src="https://example.test/signed?token=private" data-width="50"><p class="fixed inset-0" style="position:fixed;background-image:url(https://evil.test);color:var(--tt-color-text-blue)">Safe</p><a href="javascript:alert(1)">Bad</a>')
  const doc=new JSDOM(clean).window.document
  assert.equal(doc.querySelector('input'),null);assert.equal(doc.querySelector('li').dataset.checked,'true')
  assert.equal(doc.querySelector('td').getAttribute('colwidth'),'100,100');assert.equal(doc.querySelector('td').colSpan,2)
  assert.equal(doc.querySelector('details summary').textContent,'Section')
  const image=doc.querySelector('img');assert.equal(image.dataset.noteImage,path);assert.equal(image.dataset.width,'50');assert.equal(image.getAttribute('src'),null)
  assert.ok(!clean.includes('token=private'));assert.ok(!clean.includes('position:'));assert.ok(!clean.includes('background-image'));assert.ok(!clean.includes('class="fixed'))
  assert.match(clean,/var\(--tt-color-text-blue\)/);assert.equal(doc.querySelector('a').getAttribute('href'),null)
})

test('rich-note engine edits task checkboxes and tables, unfolds toggles, and round-trips old formatted text and inline images',()=>{
  const editor=makeNoteEditor('<p><b>Legacy</b> <span style="color:var(--tt-color-text-blue)">Blue</span><img src="data:image/png;base64,AA=="></p>')
  try{
    assert.match(editor.getHTML(),/<strong>Legacy<\/strong>/);assert.match(editor.getHTML(),/var\(--tt-color-text-blue\)/)
    assert.match(editor.getHTML(),/data:image\/png;base64,AA==/)
    editor.commands.setContent('<p>Task</p>',{emitUpdate:false});editor.commands.toggleTaskList()
    let input=editor.view.dom.querySelector('input[type=checkbox]');input.checked=true;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}))
    assert.equal(editor.getJSON().content[0].content[0].attrs.checked,true)
    const task=notes.sanitizeNoteHtml(editor.getHTML());editor.commands.setContent(task,{emitUpdate:false})
    assert.equal(editor.getJSON().content[0].content[0].attrs.checked,true,'sanitization must preserve the task state without stored inputs')
    editor.setEditable(false);input=editor.view.dom.querySelector('input[type=checkbox]');input.checked=false;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}))
    assert.equal(input.checked,true);assert.equal(editor.getJSON().content[0].content[0].attrs.checked,true,'viewer checkbox clicks must not change the document')
    editor.setEditable(true);editor.commands.setContent('<p>Table</p>',{emitUpdate:false});editor.commands.insertTable({rows:2,cols:2,withHeaderRow:true})
    const table=()=>editor.getJSON().content.find(node=>node.type==='table')
    assert.equal(table().content.length,2);editor.commands.addRowAfter();editor.commands.addColumnAfter()
    assert.equal(table().content.length,3);assert.equal(table().content[0].content.length,3)
    editor.commands.setContent(notes.sanitizeNoteHtml(editor.getHTML()),{emitUpdate:false});assert.equal(table().content.length,3)
    editor.commands.setContent('<details><summary>Section</summary><div data-type="detailsContent"><p>Nested</p></div></details>',{emitUpdate:false})
    const toggle=editor.view.dom.querySelector('[data-type="details"] > button'),content=editor.view.dom.querySelector('[data-type="detailsContent"]')
    assert.equal(content.hidden,true);toggle.click();assert.equal(content.hidden,false)
    const clean=notes.sanitizeNoteHtml(editor.getHTML());editor.commands.setContent(clean,{emitUpdate:false})
    assert.match(editor.getText(),/Section/);assert.match(editor.getText(),/Nested/)
  }finally{editor.destroy()}
})

test('disabled rich text sanitizes incoming changes and ignores mutation, paste, drop and image upload',async()=>{
  installNoteEditorDOM()
  const extensionModule={createNoteExtensions:()=>noteExtensions()}
  const descriptor=parse(fs.readFileSync('src/features/todos/components/RichTextEditor.vue','utf8')).descriptor
  let core
  const result=load(compileScript(descriptor,{id:'readonly-editor'}).content,{
    '@/lib/noteContent':notes,'@/lib/noteEditor':extensionModule,
    '@/lib/noteImages':{uploadNoteImage:()=>assert.fail('readonly editors must not upload'),resolveNoteImage:async()=>''},
    '@/components/ui/CustomSelect.vue':{default:{}},'@/components/ui/ColorPalette.vue':{default:{}},'vue-i18n':{useI18n:()=>({t:key=>key})},
    '@tiptap/vue-3':{EditorContent:{},useEditor:options=>{core=new (require('@tiptap/core').Editor)(options);vue.onBeforeUnmount(()=>core.destroy());return vue.shallowRef(core)}},
  },{document:dom.window.document,window:dom.window}).default
  const props=vue.reactive({modelValue:'Original',disabled:true}),emitted=[]
  const renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  let state
  const app=renderer.createApp({setup(){state=result.setup(props,{expose(){},emit:(...args)=>emitted.push(args)});return()=>vue.h('div')}})
  app.mount({})
  try{
    props.modelValue='<img src=x onerror=alert(1)><b>Safe</b>';await vue.nextTick()
    assert.ok(!core.getHTML().includes('onerror'));assert.match(core.getHTML(),/<strong>Safe<\/strong>/)
    const before=core.getHTML();state.run('bold');state.tableAction('addRowAfter');state.emitChange()
    let prevented=0;state.handlePaste({preventDefault(){prevented++}});state.handleDrop({preventDefault(){prevented++}})
    assert.equal(await state.processImageFiles([]),false);assert.equal(core.getHTML(),before);assert.equal(prevented,2);assert.equal(emitted.length,0)
  }finally{app.unmount()}
})

function interactiveEditorFixture({disabled=false,upload=async()=>({path:'10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.webp',alt:'Photo'})}={}) {
  installNoteEditorDOM()
  const descriptor=parse(fs.readFileSync('src/features/todos/components/RichTextEditor.vue','utf8')).descriptor
  let core,state
  const compiled=load(compileScript(descriptor,{id:'editor-interactions'}).content,{
    '@/lib/noteContent':notes,'@/lib/noteEditor':{createNoteExtensions:()=>noteExtensions()},
    '@/lib/noteImages':{uploadNoteImage:upload,resolveNoteImage:async()=>'',discardNoteImage:async()=>{}},
    '@/components/ui/CustomSelect.vue':{default:{}},'@/components/ui/ColorPalette.vue':{default:{}},'vue-i18n':{useI18n:()=>({t:key=>key})},
    '@tiptap/vue-3':{EditorContent:{},useEditor:options=>{core=new (require('@tiptap/core').Editor)(options);vue.onBeforeUnmount(()=>core.destroy());return vue.shallowRef(core)}},
  },{document:dom.window.document,window:dom.window}).default
  const events=[],renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  const app=renderer.createApp({setup(){state=compiled.setup(vue.reactive({modelValue:'<p>First</p><p>Second</p>',disabled}),{expose(){},emit:(...args)=>events.push(args)});return()=>vue.h('div')}})
  app.mount({})
  return {core,state:vue.proxyRefs(state),events,close:()=>app.unmount()}
}

test('image descriptions accept continuous typing without losing image selection or input focus',async()=>{
  const f=interactiveEditorFixture(),input=dom.window.document.createElement('input')
  dom.window.document.body.append(input)
  try{
    f.core.commands.setContent('<p><img src="https://example.test/photo.png" alt=""></p>')
    f.core.commands.setNodeSelection(1)
    input.focus()
    for(const letter of 'Resim açıklaması'){
      input.value+=letter;f.state.imageAlt=input.value;f.state.updateImageAlt()
      await vue.nextTick()
      assert.equal(f.core.isActive('image'),true,'the image toolbar must remain mounted')
      assert.equal(f.core.state.selection.node.attrs.alt,input.value)
      assert.equal(dom.window.document.activeElement,input)
    }
    f.state.resizeImage(50)
    assert.equal(f.core.state.selection.node.attrs.displayWidth,50)
    assert.equal(f.core.state.selection.node.attrs.alt,'Resim açıklaması')
    assert.equal(dom.window.document.activeElement,input,'width changes also preserve external focus')
    assert.match(f.events.filter(event=>event[0]==='update:modelValue').at(-1)[1],/alt="Resim açıklaması"/)
    f.core.commands.undo()
    assert.equal(f.core.state.doc.nodeAt(1).attrs.displayWidth,100)
  }finally{input.remove();f.close()}
})

test('editor closes menus outside their trigger and panel, applies colors to the selection and keeps table actions usable',async()=>{
  const f=interactiveEditorFixture()
  const root=dom.window.document.createElement('div')
  root.innerHTML='<button data-editor-menu="color"></button><div class="panel"><button>Color</button></div><div class="content">Editor text</div>'
  dom.window.document.body.append(root)
  f.state.rootRef=root;f.state.panelRef=root.querySelector('.panel')
  try{
    f.state.openMenu('color')
    root.querySelector('button').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}))
    assert.equal(f.state.menu,'color','the trigger must still toggle its own menu')
    root.querySelector('.panel button').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}))
    assert.equal(f.state.menu,'color')
    root.querySelector('.content').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}))
    assert.equal(f.state.menu,null,'clicking text inside the editor closes the popup')
    f.state.openMenu('color');root.querySelector('.content').dispatchEvent(new dom.window.Event('focusin',{bubbles:true}))
    assert.equal(f.state.menu,null,'keyboard navigation dismisses a popup')
    f.core.commands.setTextSelection({from:1,to:6})
    f.state.openMenu('color');f.state.applyColor('text','blue')
    assert.equal(f.state.menu,null);assert.match(f.core.getHTML(),/color: var\(--tt-color-text-blue\)/)
    f.state.openMenu('color');f.state.applyColor('bg','yellow')
    assert.equal(f.state.menu,null);assert.match(f.core.getHTML(),/background-color: var\(--tt-color-highlight-yellow\)/)
    f.state.setTextMode('h2');f.state.setTextMode('h2');assert.equal(f.state.textMode,'h2','choosing the same heading must not undo it')
    f.core.commands.setContent('<p>Table</p>');f.state.run('table')
    assert.equal(f.state.menu,'table');assert.doesNotMatch(f.core.getHTML(),/<table/,'opening the picker must not insert a default table')
    f.state.insertTable(2,5)
    assert.equal(f.state.menu,null)
    const table=()=>f.core.getJSON().content.find(node=>node.type==='table')
    f.state.tableAction('addRowAfter');f.state.tableAction('addColumnAfter')
    assert.equal(table().content.length,3);assert.equal(table().content[0].content.length,6)
  }finally{root.remove();f.close()}
})

test('color formatting preserves the selected range, reveals its real colors and keeps preview decoration out of saved notes and undo history',async()=>{
  const f=interactiveEditorFixture()
  try{
    f.core.commands.setTextSelection({from:1,to:6})
    const before=f.core.getHTML(),updates=f.events.filter(event=>event[0]==='update:modelValue').length
    f.state.openMenu('color')
    assert.equal(f.core.view.dom.getAttribute('data-color-selection-preview'),'true')
    assert.equal(f.core.view.dom.querySelector('.note-color-selection').textContent,'First')
    assert.equal(f.core.getHTML(),before)
    assert.equal(f.events.filter(event=>event[0]==='update:modelValue').length,updates,'opening the picker is a view change, not a note edit')
    f.state.applyColor('text','purple');f.state.applyColor('bg','yellow')
    assert.equal(f.core.state.selection.from,1);assert.equal(f.core.state.selection.to,6)
    assert.equal(f.core.view.dom.getAttribute('data-color-selection-preview'),'true','the applied color remains visible after the palette closes')
    assert.match(f.core.getHTML(),/--tt-color-text-purple/);assert.match(f.core.getHTML(),/--tt-color-highlight-yellow/)
    assert.doesNotMatch(f.core.getHTML(),/note-color-selection|data-color-selection-preview/)
    f.core.view.dom.dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}))
    assert.equal(f.core.view.dom.hasAttribute('data-color-selection-preview'),false)
    f.state.openMenu('color');f.core.commands.setTextSelection(2)
    assert.equal(f.core.view.dom.querySelector('.note-color-selection'),null)
    assert.equal(f.core.view.dom.hasAttribute('data-color-selection-preview'),false)
    f.core.commands.undo()
    assert.doesNotMatch(f.core.getHTML(),/--tt-color-highlight-yellow/,'Undo removes formatting without an extra preview-only history entry')
    assert.match(f.core.getHTML(),/--tt-color-text-purple/)
    f.core.commands.undo();assert.doesNotMatch(f.core.getHTML(),/--tt-color-/)
  }finally{f.close()}
})

test('table picker supports keyboard sizing, bounded insertion and mobile access without nested tables',async()=>{
  const f=interactiveEditorFixture(),panel=dom.window.document.createElement('div')
  panel.innerHTML='<button data-table-cell="2-4"></button>'
  dom.window.document.body.append(panel);f.state.panelRef=panel
  try{
    f.state.mobileAction('table');assert.equal(f.state.menu,'table')
    const before=f.core.getHTML()
    for(const [rows,cols]of [[0,1],[6,2],[2,9],[2.5,3],[NaN,3]])f.state.insertTable(rows,cols)
    assert.equal(f.core.getHTML(),before)
    let prevented=0
    f.state.moveTableSelection({key:'ArrowRight',preventDefault(){prevented++}},2,3)
    await vue.nextTick()
    assert.equal(prevented,1);assert.equal(f.state.tableSize.rows,2);assert.equal(f.state.tableSize.columns,4)
    assert.equal(dom.window.document.activeElement,panel.firstChild)
    f.state.moveTableSelection({key:'ArrowDown',preventDefault(){}},5,8)
    assert.equal(f.state.tableSize.rows,5);assert.equal(f.state.tableSize.columns,8)
    f.state.insertTable(5,8)
    const table=f.core.getJSON().content.find(node=>node.type==='table')
    assert.equal(table.content.length,5);assert.equal(table.content[0].content.length,8)
    const withTable=f.core.getHTML();f.state.insertTable(1,1);f.state.openMenu('table')
    assert.equal(f.core.getHTML(),withTable);assert.equal(f.state.menu,null)
  }finally{panel.remove();f.close()}
  const viewer=interactiveEditorFixture({disabled:true})
  try{const before=viewer.core.getHTML();viewer.state.insertTable(2,2);viewer.state.openMenu('table');assert.equal(viewer.core.getHTML(),before);assert.equal(viewer.state.menu,null)}finally{viewer.close()}
})

test('clipboard and drop images keep their intended location while uploading, with balanced busy state',async()=>{
  const uploads=[]
  const f=interactiveEditorFixture({upload:file=>new Promise(resolve=>uploads.push({file,resolve}))})
  try{
    f.core.commands.setTextSelection(3)
    const photo={type:'image/png',name:'photo.png'}
    let prevented=0
    assert.equal(f.state.handlePaste({clipboardData:{items:[{kind:'file',getAsFile:()=>photo}]},preventDefault(){prevented++}}),true)
    assert.equal(prevented,1);assert.equal(f.state.uploading,true)
    f.core.commands.insertContentAt(1,'New ')
    uploads[0].resolve({path:'10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.webp',alt:'photo'})
    await new Promise(resolve=>setTimeout(resolve,10))
    assert.equal(f.core.schema.nodes.image.isInline,true,'image schema inline: '+JSON.stringify(f.core.extensionManager.extensions.find(e=>e.name==='image').options))
    assert.match(f.core.getHTML(),/New Fi<img[^>]+>rst/,'the insertion bookmark follows intervening edits')
    assert.deepEqual(f.events.filter(e=>e[0]==='busy-change').map(e=>e[1]),[true,false])
    f.core.commands.setContent('<p>First</p><p>Second</p>')
    f.core.view.posAtCoords=()=>({pos:9,inside:-1})
    assert.equal(f.state.handleDrop({clientX:20,clientY:50,dataTransfer:{files:[photo]},preventDefault(){prevented++}}),true)
    uploads[1].resolve({path:'10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/40000000-0000-0000-0000-000000000004.webp',alt:'drop'})
    await new Promise(resolve=>setTimeout(resolve,10))
    assert.match(f.core.getHTML(),/<p>First<\/p><p>S<img[^>]+>econd<\/p>/)
    assert.equal(f.state.uploading,false)
  }finally{f.close()}
})

test('toolbar dropdown dismisses on outside pointer and keyboard focus, preserving editor selection when configured',async()=>{
  installNoteEditorDOM()
  const descriptor=parse(fs.readFileSync('src/components/ui/CustomSelect.vue','utf8')).descriptor
  const component=load(compileScript(descriptor,{id:'toolbar-dropdown'}).content,{}, {document:dom.window.document,window:dom.window}).default
  const props=vue.reactive({modelValue:'a',options:[{value:'a',label:'A'},{value:'b',label:'B'}],size:'sm',variant:'ghost',preserveFocus:true,disabled:false}),events=[]
  const renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  let state
  const app=renderer.createApp({setup(){state=vue.proxyRefs(component.setup(props,{expose(){},emit:(...args)=>events.push(args)}));return()=>vue.h('div')}})
  app.mount({})
  const root=dom.window.document.createElement('div'),outside=dom.window.document.createElement('input')
  root.innerHTML='<button>Trigger</button><div><button>A</button><button>B</button></div>'
  dom.window.document.body.append(root,outside)
  state.containerRef=root;state.triggerRef=root.querySelector('button');state.dropdownRef=root.querySelector('div')
  try{
    state.toggle();assert.equal(state.isOpen,true)
    outside.dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));assert.equal(state.isOpen,false)
    state.toggle();outside.dispatchEvent(new dom.window.Event('focusin',{bubbles:true}));assert.equal(state.isOpen,false)
    state.handleKeydown({key:'ArrowDown',preventDefault(){}});await vue.nextTick()
    assert.equal(dom.window.document.activeElement,state.dropdownRef.querySelector('button'))
    state.handleKeydown({key:'ArrowUp',preventDefault(){}});await vue.nextTick()
    assert.equal(dom.window.document.activeElement,state.dropdownRef.querySelectorAll('button')[1])
    state.selectOption(props.options[1]);assert.equal(state.isOpen,false)
    assert.notEqual(dom.window.document.activeElement,state.triggerRef,'toolbar commands must not steal focus back from the editor')
    assert.ok(events.some(e=>e[0]==='update:modelValue' && e[1]==='b'))
    state.toggle();props.disabled=true;await vue.nextTick();assert.equal(state.isOpen,false)
  }finally{root.remove();outside.remove();app.unmount()}
})

test('searchable language dropdown filters labels and values without changing selection and resets on reopen',async()=>{
  installNoteEditorDOM()
  const component=load(compileScript(parse(fs.readFileSync('src/components/ui/CustomSelect.vue','utf8')).descriptor,{id:'searchable-languages'}).content,{}, {document:dom.window.document,window:dom.window}).default
  const props=vue.reactive({modelValue:'javascript',options:[{value:'javascript',label:'JavaScript'},{value:'typescript',label:'TypeScript'},{value:'shell',label:'Bash'},{value:'sql',label:'SQL',disabled:true}],searchable:true}),events=[]
  const renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  let state
  const app=renderer.createApp({setup(){state=vue.proxyRefs(component.setup(props,{expose(){},emit:(...args)=>events.push(args)}));return()=>vue.h('div')}})
  app.mount({})
  const root=dom.window.document.createElement('div');root.innerHTML='<button>Language</button><input type="search"><div><button>JavaScript</button></div>'
  dom.window.document.body.append(root);state.containerRef=root;state.triggerRef=root.querySelector('button');state.searchRef=root.querySelector('input');state.dropdownRef=root.querySelector('div')
  try{
    state.toggle();await vue.nextTick();assert.equal(dom.window.document.activeElement,state.searchRef)
    state.query=' SCRIPT ';assert.deepEqual(state.filteredOptions.map(option=>option.value),['javascript','typescript'])
    assert.equal(props.modelValue,'javascript');assert.equal(events.filter(event=>event[0]==='update:modelValue').length,0)
    let prevented=0;state.handleKeydown({key:'Home',target:state.searchRef,preventDefault(){prevented++}});assert.equal(prevented,0,'Home moves the text caret inside search')
    state.query='shell';assert.equal(state.filteredOptions[0].label,'Bash','search includes the underlying language identifier')
    state.query='not-a-language';state.selectFirstMatch();assert.equal(state.filteredOptions.length,0);assert.equal(state.isOpen,true)
    state.query='SQL';state.selectFirstMatch();assert.equal(state.isOpen,true,'disabled matches cannot be selected')
    state.query='TYPE';state.selectFirstMatch();assert.equal(state.isOpen,false)
    assert.equal(events.filter(event=>event[0]==='update:modelValue').at(-1)[1],'typescript')
    assert.equal(dom.window.document.activeElement,state.triggerRef)
    state.toggle();await vue.nextTick();assert.equal(state.query,'');assert.equal(state.filteredOptions.length,4)
    props.searchable=false;state.query='typescript';assert.equal(state.filteredOptions.length,4,'ordinary dropdowns retain their existing complete list')
  }finally{app.unmount();root.remove()}
})

test('image sizing by handle and keyboard persists safe widths and viewers cannot resize',()=>{
  const editor=makeNoteEditor('<p><img src="https://example.test/photo.png" data-width="50"></p>')
  try{
    const image=editor.view.dom.querySelector('.note-image-node'),handle=image.querySelector('.note-image-resize')
    const pos=()=>{let found;editor.state.doc.descendants((node,position)=>{if(node.type.name==='image')found=position});return found}
    handle.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
    assert.equal(editor.state.doc.nodeAt(pos()).attrs.displayWidth,55)
    assert.match(notes.sanitizeNoteHtml(editor.getHTML()),/data-width="55"/)
    image.parentElement.getBoundingClientRect=()=>({width:400})
    handle.dispatchEvent(new dom.window.MouseEvent('pointerdown',{clientX:100,bubbles:true}))
    dom.window.document.dispatchEvent(new dom.window.MouseEvent('pointermove',{clientX:180,bubbles:true}))
    dom.window.document.dispatchEvent(new dom.window.MouseEvent('pointerup',{clientX:180,bubbles:true}))
    assert.equal(editor.state.doc.nodeAt(pos()).attrs.displayWidth,75)
    editor.commands.undo();assert.equal(editor.state.doc.nodeAt(pos()).attrs.displayWidth,55,'resizing is a single undoable change')
    editor.commands.redo()
    editor.setEditable(false);handle.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true}))
    assert.equal(editor.state.doc.nodeAt(pos()).attrs.displayWidth,75)
    for(const width of ['0','24','101','500','NaN','25px'])assert.ok(!notes.sanitizeNoteHtml('<img src="https://example.test/a" data-width="'+width+'">').includes('data-width'))
  }finally{editor.destroy()}
})

test('private image nodes fetch while hidden and recover from stalled or failed display loads',async()=>{
  installNoteEditorDOM()
  let timerId=0,requests=[]
  const timers=new Map()
  const extensions=load(fs.readFileSync('src/lib/noteEditor.ts','utf8'),{'./noteContent':notes},{
    document:dom.window.document,
    setTimeout:(callback,ms)=>{const id=++timerId;timers.set(id,{callback,ms});return id},
    clearTimeout:id=>timers.delete(id),
  }).createNoteExtensions({
    resolveImage:async(path,force)=>{requests.push({path,force});return 'https://project.test/private.webp?token='+requests.length},
    imageLoading:'Loading',imageError:'Retry',
  })
  const path='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.webp'
  const editor=new (require('@tiptap/core').Editor)({element:dom.window.document.createElement('div'),extensions,content:'<p><img data-note-image="'+path+'"></p>'})
  try{
    await new Promise(resolve=>setImmediate(resolve))
    const initialRequests=requests.length
    const image=editor.view.dom.querySelector('.note-image-node img'),status=editor.view.dom.querySelector('.note-image-status')
    await Promise.resolve()
    assert.equal(image.loading,'eager','a hidden lazy image can wait forever for visibility')
    assert.equal(image.hidden,true);assert.ok(image.src.endsWith('token='+initialRequests));assert.equal(status.disabled,true)
    assert.equal([...timers.values()][0].ms,15000)
    ;[...timers.values()][0].callback()
    assert.equal(status.textContent,'Retry');assert.equal(status.disabled,false);assert.equal(timers.size,0)
    status.click();await Promise.resolve()
    assert.equal(requests.length,initialRequests+1);assert.equal(requests.at(-1).force,true)
    image.onload(new dom.window.Event('load'))
    assert.equal(image.hidden,false);assert.equal(status.hidden,true);assert.equal(timers.size,0)
    assert.ok(!editor.getHTML().includes('token='),'signed URLs must still remain outside saved content')
    image.onerror(new dom.window.Event('error'))
    assert.equal(status.hidden,false);assert.equal(status.disabled,false);assert.equal(timers.size,0)
    status.click();await Promise.resolve();assert.equal(timers.size,1)
  }finally{editor.destroy()}
  assert.equal(timers.size,0,'unmounting cancels the pending display timeout')
})

test('reader image previews respond to click and keyboard without mutating notes, while editing keeps image selection',async()=>{
  installNoteEditorDOM()
  const calls=[],extensions=load(fs.readFileSync('src/lib/noteEditor.ts','utf8'),{'./noteContent':notes},{document:dom.window.document}).createNoteExtensions({onImagePreview:(src,alt)=>calls.push({src,alt})})
  const editor=new (require('@tiptap/core').Editor)({element:dom.window.document.createElement('div'),extensions,editable:false,content:'<p><img src="https://example.test/photo.png" alt="Roadmap"></p>'})
  try{
    await new Promise(resolve=>setImmediate(resolve))
    const image=editor.view.dom.querySelector('.note-image-node img')
    Object.defineProperty(image,'naturalWidth',{value:640});image.onload(new dom.window.Event('load'))
    const before=editor.getHTML()
    assert.equal(image.getAttribute('role'),'button');assert.equal(image.tabIndex,0)
    image.click();image.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
    assert.equal(calls.length,2);assert.equal(calls[0].alt,'Roadmap');assert.equal(editor.getHTML(),before)
    editor.setEditable(true);image.click();assert.equal(calls.length,2)
  }finally{editor.destroy()}
})

test('image preview modal validates sources, locks scroll while open, and releases it on close or unmount',async()=>{
  const f=interactiveEditorFixture({disabled:true})
  const dialog={open:false,showModal(){this.open=true},close(){this.open=false}}
  f.state.imageDialogRef=dialog
  const previous=dom.window.document.body.style.overflow
  try{
    await f.state.openImagePreview('javascript:alert(1)','Bad');assert.equal(f.state.imagePreview,null)
    await f.state.openImagePreview('https://example.test/photo.png','Roadmap')
    assert.equal(dialog.open,true);assert.equal(f.state.imagePreview.alt,'Roadmap')
    assert.equal(dom.window.document.body.style.overflow,'hidden')
    assert.equal(f.events.filter(e=>e[0]==='update:modelValue').length,0)
    f.state.closeImagePreview();assert.equal(dialog.open,false);assert.equal(f.state.imagePreview,null)
    assert.equal(dom.window.document.body.style.overflow,previous)
    await f.state.openImagePreview('https://example.test/photo.png','Roadmap')
  }finally{f.close()}
  assert.equal(dialog.open,false);assert.equal(dom.window.document.body.style.overflow,previous)
})

test('secure cards hide secrets until revealed, reset visibility when collapsed, and allow only web URLs',async()=>{
  const descriptor=parse(fs.readFileSync('src/features/secure_notes/components/SecureNoteItem.vue','utf8')).descriptor
  const dependencies={
    '@/lib/workspaceScope':{useModuleAccess:()=>({canWrite:vue.ref(false)})},'@/stores/ui':{useUIStore:()=>({addToast(){}})},'vue-i18n':{useI18n:()=>({t:key=>key})},
  }
  const component=load(compileScript(descriptor,{id:'secure-card-state'}).content,dependencies).default
  let state
  const props=vue.reactive({note:{id:'private',type:'secret',content:'sensitive text',url:'javascript:alert(1)',created_at:'2026-01-01'}})
  const renderer=vue.createRenderer({createElement:()=>({}),createText:()=>({}),createComment:()=>({}),insert(){},remove(){},setText(){},setElementText(){},patchProp(){},parentNode(){},nextSibling(){}})
  const app=renderer.createApp({setup(){state=vue.proxyRefs(component.setup(props,{expose(){},emit(){}}));return()=>vue.h('div')}})
  app.mount({})
  try{
    assert.equal(state.showPassword,false);assert.equal(state.safeUrl,'')
    state.isExpanded=true;await vue.nextTick();state.showPassword=true
    state.isExpanded=false;await vue.nextTick();assert.equal(state.showPassword,false)
    props.note.url='https://example.test';await vue.nextTick();assert.equal(state.safeUrl,'https://example.test/')
    const rendered=load(compileScript(descriptor,{id:'secure-card-render',inlineTemplate:true}).content,dependencies).default
    const ssr=vue.createSSRApp(rendered,props);ssr.config.globalProperties.$t=key=>key
    const doc=await renderToString(ssr)
    assert.ok(!doc.includes('sensitive text'),'collapsed secret cards must not render their sensitive contents')
    assert.ok(!doc.includes('secure.deleteNoteTitle'))
  }finally{app.unmount()}
})

test('private image signing batches duplicates, caches per user, and rejects malformed or unauthenticated paths',async()=>{
  const owner='10000000-0000-0000-0000-000000000001',collection='30000000-0000-0000-0000-000000000003',paths=[1,2].map(n=>collection+'/'+owner+'/40000000-0000-0000-0000-'+String(n).padStart(12,'0')+'.webp')
  let user=owner,fail=false
  const calls=[]
  const storage={from(bucket){return {async createSignedUrls(selected,ttl){
    calls.push({bucket,selected,ttl})
    if(fail)return {error:Error('denied')}
    return {data:selected.map(path=>({path,signedUrl:'https://project.test/'+path+'?token=temporary'}))}
  }}}}
  const images=load(fs.readFileSync('src/lib/noteImages.ts','utf8'),{
    '@/stores/auth':{useAuthStore:()=>({user:user?{id:user}:null})},
    '@/stores/workspaces':{useWorkspacesStore:()=>({sessionKey:'scope',binding:()=>({collection_id:collection,role:'editor'})})},
    '@/lib/supabase':{supabase:{storage}},
  },{queueMicrotask,setTimeout,clearTimeout,File:globalThis.File})
  const values=await Promise.all([images.resolveNoteImage(paths[0]),images.resolveNoteImage(paths[0]),images.resolveNoteImage(paths[1])])
  assert.equal(calls.length,1);assert.equal(calls[0].selected.length,2);assert.equal(calls[0].ttl,300);assert.equal(values[0],values[1])
  await images.resolveNoteImage(paths[0]);assert.equal(calls.length,1)
  await assert.rejects(images.resolveNoteImage('../../foreign'),/imageUnavailable/)
  user='20000000-0000-0000-0000-000000000002';fail=true
  await assert.rejects(images.resolveNoteImage(paths[0]),/imageUnavailable/);assert.equal(calls.length,2,'another account cannot reuse the first account cache')
  user=null;await assert.rejects(images.resolveNoteImage(paths[0]),/imageUnavailable/);assert.equal(calls.length,2)
  await assert.rejects(images.uploadNoteImage({type:'image/png',size:1}),/imagePermission/)
  user=owner
  await assert.rejects(images.uploadNoteImage({type:'image/svg+xml',size:10}),/imageType/)
  await assert.rejects(images.uploadNoteImage({type:'image/png',size:6*1024*1024}),/imageSizeError/)
})

test('image upload distinguishes missing setup from write permissions without bypassing private storage',async()=>{
  const owner='10000000-0000-0000-0000-000000000001',collection='30000000-0000-0000-0000-000000000003'
  let failure={message:'Bucket not found',statusCode:'404'}
  const images=load(fs.readFileSync('src/lib/noteImages.ts','utf8'),{
    '@/stores/auth':{useAuthStore:()=>({user:{id:owner}})},
    '@/stores/workspaces':{useWorkspacesStore:()=>({sessionKey:'scope',binding:()=>({collection_id:collection,role:'editor'})})},
    '@/lib/supabase':{supabase:{storage:{from:bucket=>{assert.equal(bucket,'note-images');return {upload:async(path,blob,options)=>{assert.ok(path.startsWith(collection+'/'+owner+'/'));assert.equal(options.upsert,false);return {error:failure}}}}}}},
  },{queueMicrotask,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto})
  const image={type:'image/gif',size:10,name:'photo.gif'}
  await assert.rejects(images.uploadNoteImage(image),/imageSetup/)
  failure={message:'new row violates row-level security policy',statusCode:'403'}
  await assert.rejects(images.uploadNoteImage(image),/imagePermission/)
  failure={message:'Network request failed'}
  await assert.rejects(images.uploadNoteImage(image),/imageUploadFailed/)
})

test('note image storage confines reads to members, writes to editors, and uploaded paths to their actual author',async()=>{
  const savedDOM=new Map(['window','document','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]))
  for(const name of savedDOM.keys())delete globalThis[name]
  const {projectDB}=require('./helpers/project-db.cjs'),f=await projectDB()
  const {db,wid,gwid,owner,guest,as,rpc}=f
  try{
    await db.exec(`create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;
      create policy existing_broad_read on storage.objects for select to public using(true);
      create policy existing_broad_write on storage.objects for all to authenticated using(true) with check(true);`)
    const migration=fs.readFileSync('supabase/migrations/202610140002_note_images.sql','utf8')
    await db.exec(migration)
    const cid=(await db.query("select collection_id from workspace_module_bindings where workspace_id=$1 and module='detailed'",[wid])).rows[0].collection_id
    const quick=(await db.query("select collection_id from workspace_module_bindings where workspace_id=$1 and module='quick'",[wid])).rows[0].collection_id
    const path=cid+'/'+owner+'/40000000-0000-0000-0000-000000000004.webp'
    const guestPath=cid+'/'+guest+'/50000000-0000-0000-0000-000000000005.webp'
    const insert=name=>db.query("insert into storage.objects(bucket_id,name) values('note-images',$1)",[name])
    await as(owner);await insert(path)
    assert.equal((await db.query('select * from storage.objects')).rows.length,1)
    await assert.rejects(insert(quick+'/'+owner+'/40000000-0000-0000-0000-000000000004.webp'),/row-level security/)
    await assert.rejects(insert('../../private.svg'),/row-level security/)
    await as(guest);assert.equal((await db.query('select * from storage.objects')).rows.length,0)
    await as(owner,'anon');assert.equal((await db.query('select * from storage.objects')).rows.length,0)
    await as(owner);const invite=await rpc("select create_collection_invite($1,'detailed','viewer') as result",[wid])
    await as(guest);await rpc('select accept_collection_invite($1,$2) as result',[invite.token,gwid])
    assert.equal((await db.query('select * from storage.objects')).rows.length,1)
    await assert.rejects(insert(guestPath),/row-level security/)
    await db.exec('reset role');await db.query("update collection_members set role='editor' where collection_id=$1 and user_id=$2",[cid,guest]);await as(guest)
    await insert(guestPath)
    assert.equal((await db.query('update storage.objects set name=name where name=$1 returning *',[guestPath])).rows.length,0,'private images cannot be overwritten by a broad existing update policy')
    await assert.rejects(insert(cid+'/'+owner+'/60000000-0000-0000-0000-000000000006.webp'),/row-level security/)
    assert.equal((await db.query('delete from storage.objects where name=$1 returning *',[path])).rows.length,0)
    assert.equal((await db.query('delete from storage.objects where name=$1 returning *',[guestPath])).rows.length,1)
    await db.exec('reset role');await db.exec(migration)
    assert.equal((await db.query("select public from storage.buckets where id='note-images'")).rows[0].public,false)
    await db.query("insert into workspaces(user_id,name) values($1,'Reserve')",[guest]);await db.query('update workspaces set archived_at=now() where id=$1',[gwid]);await as(guest)
    assert.equal((await db.query('select * from storage.objects')).rows.length,0)
  }finally{await db.close();for(const [name,descriptor] of savedDOM)if(descriptor)Object.defineProperty(globalThis,name,descriptor)}
})

test('slash picker uses existing block commands and Escape cancels without adding text',async()=>{
 const f=interactiveEditorFixture()
 try{
   const key=(key)=>({key,preventDefault(){}})
   const trigger=()=>f.core.options.editorProps.handleKeyDown(f.core.view,key('/'))
   f.core.commands.setTextSelection(1)
   assert.equal(trigger(),true)
   f.state.commandKey(key('Escape'))
   assert.equal(f.core.getHTML(),'<p>First</p><p>Second</p>')
   assert.equal(f.core.options.editorProps.handleTextInput(f.core.view,1,1,'/'),true)
   f.state.commandQuery='h2';f.state.commandKey(key('Enter'))
   assert.match(f.core.getHTML(),/^<h2>First<\/h2>/)
   f.core.commands.setTextSelection(3)
   assert.equal(trigger(),false)
 }finally{f.close()}
})
test('source mode mounts in the current input and prevents accidental note submission',()=>{
 const f=interactiveEditorFixture()
 try{
   f.state.changeSource(true)
   assert.equal(f.state.sourceOpen,true)
   assert.ok(f.events.some(([type,busy])=>type==='busy-change' && busy))
   assert.doesNotMatch(fs.readFileSync('src/features/todos/components/NoteSourcePanel.vue','utf8'),/<dialog|showModal/)
   f.state.changeSource(false)
   assert.equal(f.state.sourceOpen,false)
 }finally{f.close()}
})

test('bulk preview protects duplicates, rejects unsafe documents and resumes after an interrupted write',async()=>{
  installNoteEditorDOM()
  const writes=[],canWrite=vue.ref(true)
  const store={
    todos:[{id:'a',version:2,title:'Existing',description:'<p>Keep</p>',categoryId:'cat',tags:['old']}],
    categories:[],
    updateTodo:async(note,key)=>{writes.push({note,key});return true},
    addTodo:async(note,key)=>{writes.push({note,key});return {success:writes.length>2}}
  }
  const {descriptor}=parse(fs.readFileSync('src/features/todos/components/NoteTransfer.vue','utf8'))
  const component=load(compileScript(descriptor,{id:'bulk-note-test'}).content,{
    '@/lib/noteContent':notes,'@/lib/noteEditor':{createNoteExtensions:noteExtensions},
    '@/lib/noteSource':sourceTools,'@/lib/workspaceScope':{useModuleAccess:()=>({canWrite})},
    '../stores/todo':{useTodoStore:()=>store,TODO_TITLE_MAX_LENGTH:120},
    'vue-i18n':{useI18n:()=>({t:key=>key})}
  },{crypto:require('node:crypto').webcrypto,TextEncoder}).default
  const state=vue.proxyRefs(component.setup({notes:[]},{expose(){}}))
  state.source=JSON.stringify([
    {title:'existing',document:'<p>New</p>',tags:['added']},
    {title:'Bad',document:'<script>throw 1</script>'},
    {title:'Next',document:{type:'doc',content:[{type:'paragraph'}]}}
  ])
  state.preview()
  const [target,bad,next]=state.rows
  assert.equal(target.mode,'skip')
  assert.equal(target.selected,false)
  assert.equal(bad.valid,false)
  next.selected=false
  target.mode='replace';target.selected=true
  await state.commit()
  assert.equal(writes.length,0)
  target.mode='merge';next.selected=true;next.reviewed=true
  await state.commit()
  assert.equal(writes.length,2)
  assert.equal(writes[0].note.description,'<p>Keep</p><p>New</p>')
  assert.deepEqual(writes[0].note.tags,['old','added'])
  assert.equal(next.done,false)
  canWrite.value=false
  await state.commit()
  assert.equal(writes.length,2)
  canWrite.value=true
  await state.commit()
  assert.equal(writes.length,3)
  assert.equal(writes[1].key,writes[2].key)
  assert.equal(next.done,true)
})
