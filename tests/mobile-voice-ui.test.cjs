const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { JSDOM } = require('jsdom')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { runInNewContext } = require('node:vm')

const dom = new JSDOM('<main data-mobile-app></main>', { pretendToBeVisual: true, url: 'http://localhost/' })
for (const key of ['window', 'document', 'Document', 'ShadowRoot', 'Element', 'HTMLElement', 'SVGElement', 'Node', 'Event', 'MouseEvent']) global[key] = dom.window[key]
global.requestAnimationFrame = (cb) => setTimeout(cb, 0)
global.cancelAnimationFrame = clearTimeout
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window)
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
const vue = require('vue')
const { createI18n } = require('vue-i18n')
function voiceMessages(locale){
  const source=readFileSync('src/locales/'+locale+'.ts','utf8')
  const block='{'+source.split('  voiceRooms: {')[1].split('  },')[0]+'}'
  return Function('return ('+block+')')()
}
function translateVoice(locale){
  return createI18n({legacy:false,locale,messages:{[locale]:{voiceRooms:voiceMessages(locale)}}}).global.t
}

const icons = new Proxy({}, { get: () => ({ render: () => null }) })
function component(file, store, locale='tr') {
  const script = compileScript(parse(readFileSync(file, 'utf8')).descriptor, { id: 'mobile-voice', inlineTemplate: true }).content
  const js = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText
  const deps = {
    vue,
    'vue-i18n': { useI18n: () => ({ t: translateVoice(locale) }) },
    'lucide-vue-next': icons,
    '@/stores/voiceRooms': { useVoiceRoomsStore: () => store },
    '@/stores/auth': { useAuthStore: () => ({ user: { id: 'test' } }) },
    '@/stores/profile': { useProfileStore: () => ({ profile: null, load: async () => {} }) },
    '@/lib/accountProfile': { accountInitials: (name) => name[0], accountName: () => 'Test' },
    '@/stores/ui': { useUIStore: () => ({ addToast: () => {} }) },
    '@/lib/publicProfile': { openPublicProfile: () => {} },
  }
  const exports = {}
  runInNewContext(js, { exports, require: (name) => deps[name], document, window, Element: dom.window.Element, setInterval, clearInterval })
  return exports.default
}
const back = () => window.dispatchEvent(new Event('pomodolist:mobile-back', { cancelable: true }))
test('mobile lobby uses an explicit listener-entry button and back dismisses its create dialog', async () => {
  const room = { code:'room-a', title:'Odak', mode:'speaker', hostName:'Test', speakerNames:[], participantCount:2, speakerCount:1 }
  let joined
  const store = vue.reactive({ activeRoom:null, ownedRooms:[room], busy:false, error:'',
    loadRooms:async()=>{}, connect:async(body)=>{ joined=body; return true }, cancelConnection:()=>{} })
  const app = vue.createApp(component('src/components/ui/VoiceRoomLobby.vue', store))
  app.mount(document.querySelector('main'))
  try {
    await vue.nextTick()
    const card = document.querySelector('[data-discover-group-id]')
    assert.equal(card.getAttribute('role'), null)
    card.click()
    assert.equal(joined, undefined)
    const join = card.querySelector('[data-mobile-voice-join]')
    assert.match(join.textContent, /Dinleyici olarak katıl/)
    join.click()
    assert.equal(joined.action, 'join')
    assert.equal(joined.code, room.code)
    await new Promise(resolve=>setTimeout(resolve, 0))
    await vue.nextTick()
    document.querySelector('[data-create-voice-room]').click()
    await vue.nextTick()
    assert.ok(document.querySelector('dialog').open)
    assert.equal(back(), false)
    await vue.nextTick()
    assert.equal(document.querySelector('dialog'), null)
    assert.equal(back(), true)
  } finally { app.unmount() }
})
test('English voice lobby renders translated search, counts and listener entry without duplicate native heading', async () => {
  const room = { code:'english-room',title:'Focus',mode:'speaker',hostName:'Test',speakerNames:[],participantCount:2,speakerCount:1 }
  const store=vue.reactive({activeRoom:null,ownedRooms:[room],busy:false,error:'',loadRooms:async()=>{},connect:async()=>true,cancelConnection:()=>{}})
  assert.deepEqual(Object.keys(voiceMessages('en')).sort(),Object.keys(voiceMessages('tr')).sort())
  const app=vue.createApp(component('src/components/ui/VoiceRoomLobby.vue',store,'en'))
  app.mount(document.querySelector('main'))
  try{
    await vue.nextTick()
    assert.equal(document.querySelector('[data-voice-lobby-header] h1'),null)
    assert.equal(document.querySelector('input[type=search]').placeholder,'Search rooms, topics or hosts...')
    const card=document.querySelector('[data-discover-group-id]')
    assert.match(card.textContent,/Voice chat/)
    assert.match(card.textContent,/2 people/)
    assert.match(card.textContent,/Speakers: 1 · Listeners: 1/)
    assert.match(card.textContent,/Join as listener/)
  }finally{app.unmount()}
})
test('mobile room hides unavailable mic, maintains output/hand/leave actions and back minimizes without leaving', async () => {
  let hands=0, leaves=0
  const store=vue.reactive({
    activeRoom:{code:'room-a', title:'Odak', mode:'speaker'}, isMinimized:false, connection:'connected', quality:'good',
    myRole:'listener', canUseMic:false, isListener:true, isSpeaker:false, isModerator:false, isMicMuted:true,
    totalParticipantCount:1, totalListenerCount:1, listeners:[], speakersAndHost:[], handRaiseRequests:[], activeModerators:[],
    audioDevices:[], selectedParticipant:null, error:'', outputVolume:100,
    control:async()=>{hands++;return true}, leaveRoom:async()=>{leaves++;return true},
    stopMicrophoneTest:()=>{}, minimizeRoom:()=>{store.isMinimized=true}, expandRoom:()=>{store.isMinimized=false},
    refreshAudioDevices:()=>{}, toggleMic:()=>{},
  })
  const app = vue.createApp(component('src/components/ui/VoiceRoomPanel.vue', store, 'en'))
  app.mount(document.querySelector('main'))
  try {
    await vue.nextTick()
    assert.equal(document.querySelector('[data-voice-toggle-mic]'), null)
    assert.match(document.querySelector('[data-voice-room-modal]').textContent,/Listener · 1 person/)
    assert.match(document.querySelector('[data-voice-raise-hand]').textContent,/Raise hand/)
    assert.ok(document.querySelector('[data-voice-volume-menu]'))
    assert.ok(document.querySelector('[data-voice-leave]'))
    assert.ok(document.querySelector('[data-mobile-voice-collapse]'))
    document.querySelector('[data-voice-raise-hand]').click()
    assert.equal(hands,1)
    document.querySelector('[data-voice-volume-menu]').click()
    await vue.nextTick()
    assert.ok(document.querySelector('[data-voice-volume-popover]'))
    assert.equal(back(),false)
    assert.equal(store.isMinimized,false)
    assert.equal(back(),false)
    assert.equal(store.isMinimized,true)
    assert.equal(leaves,0)
    await vue.nextTick()
    await new Promise(resolve=>setTimeout(resolve, 25))
    assert.ok(document.querySelector('[data-voice-mini-player]'))
    assert.equal(back(),true)
    store.expandRoom()
    store.myRole='speaker'; store.isSpeaker=true; store.isListener=false; store.canUseMic=true
    await vue.nextTick()
    assert.ok(document.querySelector('[data-voice-toggle-mic]'))
    assert.ok(document.querySelector('[data-voice-step-down]'))
    assert.equal(document.querySelector('[data-voice-raise-hand]'),null)
  } finally { app.unmount(); dom.window.close() }
})
