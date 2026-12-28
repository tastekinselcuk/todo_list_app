const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { JSDOM } = require('jsdom')

test('notification bell renders the group and sender in both languages and opens the authorized group chat', async () => {
  const dom = new JSDOM('<main></main>',{url:'http://localhost/',pretendToBeVisual:true})
  const doc=dom.window.document
  const previous=new Map()
  for(const key of ['window','document','Document','ShadowRoot','Element','HTMLElement','SVGElement','requestAnimationFrame','cancelAnimationFrame']){
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='window'?dom.window:key==='document'?doc:key.endsWith('AnimationFrame')?dom.window[key].bind(dom.window):dom.window[key]})
  }
  const vue=require('vue')
  const i18nModule=require('vue-i18n')
  const load=(source,dependencies={})=>{
    const exports={}
    vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{
      exports,require:name=>dependencies[name]||require(name),console,window:dom.window,document:doc,CustomEvent:dom.window.CustomEvent,
    })
    return exports
  }
  const file=(name,deps={})=>load(fs.readFileSync(name,'utf8'),deps)
  const localeDeps={'@/features/secure_notes/lib/messages':file('src/features/secure_notes/lib/messages.ts'),'@/lib/mfaMessages':file('src/lib/mfaMessages.ts')}
  const messages={tr:file('src/locales/tr.ts',localeDeps).default,en:file('src/locales/en.ts',localeDeps).default}
  const i18n=i18nModule.createI18n({legacy:false,globalInjection:true,locale:'tr',fallbackLocale:'en',messages})
  const readCalls=[],opened=[]
  const common={kind:'chat_message',created_at:'2026-12-28T10:00:00Z',read_at:null,entity_id:'conv-group'}
  const social=vue.reactive({
    notifications:[
      {...common,id:'group',payload:{actor_username:'synthetic.sender',conversation_kind:'team',conversation_title:'Synthetic Study',conversation_id:'conv-group',team_id:'team-group',preview:'Synthetic content'}},
      {...common,id:'direct',entity_id:'conv-dm',payload:{actor_username:'synthetic.peer',conversation_kind:'dm',conversation_id:'conv-dm',preview:'Direct content'}},
      {...common,id:'hidden',read_at:'2026-12-28T10:00:00Z',payload:{unavailable:true}},
    ],incoming:[],connections:[],unreadCount:2,loading:false,busy:false,
    async load(){},async markNotificationsRead(ids){readCalls.push([...ids])},
  })
  const placeholder={setup:()=>()=>vue.h('span')}
  const iconProxy=new Proxy({},{get:()=>placeholder})
  const descriptor=parse(fs.readFileSync('src/components/ui/NotificationCenter.vue','utf8')).descriptor
  const component=load(compileScript(descriptor,{id:'NotificationCenterTest',inlineTemplate:true}).content,{
    vue,'vue-i18n':i18nModule,'lucide-vue-next':iconProxy,
    '@/stores/social':{useSocialStore:()=>social},'@/stores/focusRooms':{useFocusRoomsStore:()=>({})},
    '@/stores/workspaces':{useWorkspacesStore:()=>({available:[]})},'@/stores/ui':{useUIStore:()=>({addToast(){}})},
    '@/lib/accountProfile':file('src/lib/accountProfile.ts'),'@/components/ui/UserSearchPicker.vue':{default:placeholder},
  }).default
  const app=vue.createApp(component)
  const click=el=>el.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))
  dom.window.addEventListener('workspace-open-chat',ev=>opened.push(ev.detail))
  try{
    app.use(i18n);app.mount(doc.querySelector('main'));await vue.nextTick()
    click(doc.querySelector('.notification-center > button'));await vue.nextTick()
    const dialog=doc.querySelector('[role="dialog"]');assert.ok(dialog)
    const groupRow= [...dialog.querySelectorAll('button')].find(b=>b.textContent.includes('Synthetic content'))
    assert.ok(groupRow)
    assert.match(groupRow.textContent,/@synthetic.sender/)
    assert.match(groupRow.textContent,/Synthetic Study/)
    assert.match(groupRow.textContent,/grubunda mesaj gönderdi/)
    assert.ok([...dialog.querySelectorAll('button')].some(b=>b.textContent.includes('doğrudan mesaj gönderdi')))
    i18n.global.locale.value='en';await vue.nextTick()
    assert.match(groupRow.textContent,/in “Synthetic Study”/)
    const hiddenText=i18n.global.t('chat.notifUnavailable')
    assert.ok(dialog.textContent.includes(hiddenText))
    assert.equal([...dialog.querySelectorAll('button')].some(b=>b.textContent.includes(hiddenText)),false)
    click(groupRow);await vue.nextTick()
    assert.deepEqual(readCalls,[['group']])
    assert.equal(opened.length,1)
    assert.equal(opened[0].teamId,'team-group');assert.equal(opened[0].conversationId,'conv-group')
  } finally {
    app.unmount();dom.window.close()
    for(const [key,desc] of previous){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key]}
  }
})
