const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { JSDOM } = require('jsdom')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { runInNewContext } = require('node:vm')
const { randomUUID } = require('node:crypto')

const dom = new JSDOM('<main data-mobile-app></main>', { pretendToBeVisual: true, url: 'http://localhost/' })
for (const key of ['window','document','Document','ShadowRoot','Element','HTMLElement','SVGElement','Node','Event','MouseEvent']) global[key] = dom.window[key]
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open=true }
dom.window.HTMLDialogElement.prototype.close = function () { this.open=false }
const vue = require('vue')
const icons=new Proxy({}, {get:()=>({render:()=>null})})
function component(file,deps={}) {
  const script=compileScript(parse(readFileSync(file,'utf8')).descriptor,{id:'mobile-feature',inlineTemplate:true}).content
  const js=ts.transpileModule(script,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
  const common={vue,'vue-i18n':{useI18n:()=>({t:k=>k})},'lucide-vue-next':icons,
    '@/lib/utils':{ isDialogBackdropDoubleClick:()=>false },
    '@/lib/workspaceScope':{useModuleAccess:()=>({canWrite:vue.ref(true)}),useModuleLoad:()=>{}},
    '@/lib/searchNavigation':{useSearchReveal:()=>{}},
    '@/stores/ui':{useUIStore:()=>({addToast:()=>{}})},...deps}
  const exports={}
  runInNewContext(js,{exports,require:n=>common[n],document,window,crypto:{randomUUID},setTimeout,clearTimeout})
  return exports.default
}
test('native nested LearningDialog back returns to its subject, busy state is protected, desktop dismisses',async()=>{
  const props=vue.reactive({title:'Topic',canBack:true,busy:false}),events=[]
  const dialog=component('src/features/learning/components/LearningDialog.vue')
  const app=vue.createApp({setup:()=>()=>vue.h(dialog,{...props,onClose:()=>events.push('close'),onBack:()=>events.push('back')})})
  const host=document.querySelector('main');app.mount(host)
  const back=()=>document.querySelector('dialog').dispatchEvent(new Event('cancel',{cancelable:true}))
  try {
    await vue.nextTick()
    back();assert.deepEqual(events,['back'])
    props.busy=true;await vue.nextTick();back();assert.deepEqual(events,['back'])
    props.busy=false;await vue.nextTick()
    host.removeAttribute('data-mobile-app')
    back();assert.deepEqual(events,['back','close'])
  }finally{host.setAttribute('data-mobile-app','');app.unmount()}
})
test('mobile flashcard exposes one accessible face, flips without edit/delete, and native back returns to decks',async()=>{
  const store=vue.reactive({decks:[{id:'deck',title:'Vocabulary',color:'#fff',cards:[{id:'card',front:'Question',back:'Answer'}]}]})
  const canWrite=vue.ref(true)
  const cards=component('src/features/flashcards/components/Flashcards.vue',{
    '@/lib/workspaceScope':{useModuleAccess:()=>({canWrite}),useModuleLoad:()=>{}},
    '@/features/flashcards/stores/flashcards':{useFlashcardStore:()=>store},
    './FlashcardTest.vue':{default:{render:()=>null}},'./FlashcardMemoryGame.vue':{default:{render:()=>null}},
  })
  const app=vue.createApp(cards);app.config.globalProperties.$t=k=>k
  app.mount(document.querySelector('main'))
  try{
    await vue.nextTick();document.querySelector('.mobile-deck-title').click();await vue.nextTick()
    const face=()=>document.querySelector('.mobile-flashcard-content')
    assert.match(face().textContent,/Question/);assert.doesNotMatch(face().textContent,/Answer/)
    face().click();await vue.nextTick()
    assert.match(face().textContent,/Answer/);assert.equal(face().getAttribute('aria-pressed'),'true')
    document.querySelector('[data-edit-mobile-card]').click();await vue.nextTick()
    assert.ok(document.querySelector('[data-edit-card-front]'))
    assert.equal(window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true})),false)
    await vue.nextTick();assert.ok(face())
    canWrite.value=false;await vue.nextTick();assert.equal(document.querySelector('[data-edit-mobile-card]'),null)
    assert.equal(window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true})),false)
    await vue.nextTick();assert.ok(document.querySelector('.mobile-deck-title'))
  }finally{app.unmount()}
})
test('touch reorder uses existing versioned moves and no permission bypass; rich exercise fields remain available',()=>{
  for(const [path,guard,action] of [
    ['learning/components/LearningTracker.vue','canWrite&&store.subjects.length>1','moveOrder(s.id,-1)'],
    ['learning/components/LearningSubjectItem.vue','canWrite&&topics.length>1','move(topic.id,-1)'],
    ['workout/components/WorkoutSequence.vue','canWrite && ordered.length > 1','move(element.id,-1)'],
  ]){
    const source=readFileSync('src/features/'+path,'utf8')
    assert.ok(source.includes(guard));assert.ok(source.includes(action))
    assert.match(source,/mobile-(study|workout)-reorder/);assert.match(source,/index===0/)
  }
  const library=readFileSync('src/features/workout/components/ExerciseLibraryModal.vue','utf8')
  for(const field of ['sets','reps','restSeconds','alternative','tempo','notes','weightKg'])assert.ok(library.includes('draft.'+field))
  const css=readFileSync('src/features/workout/components/workout-mobile.css','utf8')
  assert.match(css,/body:has\(\[data-mobile-app\]\)/)
  assert.match(css,/catalog-results\{max-height:46dvh;overflow-y:auto/)
  dom.window.close()
})
