const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { JSDOM } = require('jsdom')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { runInNewContext } = require('node:vm')

// Mount the actual compiled lobby in a browser-like DOM, not a duplicate template.
const dom = new JSDOM('<main></main>', { pretendToBeVisual: true, url: 'http://localhost/' })
for (const key of ['window', 'document', 'Document', 'ShadowRoot', 'Element', 'HTMLElement', 'SVGElement', 'Node', 'Event', 'MouseEvent']) global[key] = dom.window[key]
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

const compiled = compileScript(parse(readFileSync('src/components/ui/VoiceRoomLobby.vue', 'utf8')).descriptor, { id: 'voice-lobby-ui', inlineTemplate: true }).content
const js = ts.transpileModule(compiled, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText

test('actual lobby create dialog offers a working cancellation during pending connection', async () => {
  let cancelled = 0
  let created
  const pending = Promise.withResolvers()
  const store = vue.reactive({
    activeRoom: null, ownedRooms: [], error: '', busy: false,
    loadRooms: async () => {},
    connect: async (body) => { created = body; store.busy = true; return pending.promise },
    cancelConnection: () => { cancelled++; store.busy = false; pending.resolve(false) },
  })
  const deps = {
    vue,
    'vue-i18n': { useI18n: () => ({ t: translateVoice('tr') }) },
    'lucide-vue-next': { Search: { render: () => null }, X: { render: () => null } },
    '@/stores/voiceRooms': { useVoiceRoomsStore: () => store },
    '@/stores/auth': { useAuthStore: () => ({ user: { id: 'test' } }) },
    '@/stores/profile': { useProfileStore: () => ({ profile: null, load: async () => {} }) },
    '@/lib/accountProfile': { accountInitials: (name) => name[0], accountName: () => 'Test' },
  }
  const exports = {}
  runInNewContext(js, { exports, require: (name) => deps[name], document, window, setInterval, clearInterval })
  const app = vue.createApp(exports.default)
  app.mount(document.querySelector('main'))
  try {
    document.querySelector('[data-create-voice-room]').click()
    await vue.nextTick()
    const dialog = document.querySelector('dialog')
    assert.ok(dialog?.open)
    const input = dialog.querySelector('input[required]')
    input.value = 'QA room'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vue.nextTick()
    dialog.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await vue.nextTick()
    assert.equal(store.busy, true)
    assert.equal(created.action, 'create')
    assert.equal(created.title, 'QA room')
    const cancel = [...dialog.querySelectorAll('button')].find((button) => button.textContent.includes('Bağlantıyı iptal et'))
    assert.ok(cancel)
    assert.equal(cancel.disabled, false)
    cancel.click()
    await vue.nextTick()
    assert.equal(cancelled, 1)
    assert.equal(store.busy, false)
    assert.equal(document.querySelector('dialog'), null)
  } finally {
    app.unmount()
    dom.window.close()
  }
})
