const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync('src/features/mobile/nativeLifecycle.ts', 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText

function makeHarness({ native = true, platform = 'android' } = {}) {
  const handlers = new Map()
  const calls = []
  let dialogs = []
  class FakeCustomEvent extends Event {
    constructor(type, options) { super(type, options); this.detail = options?.detail }
  }
  const window = new EventTarget()
  window.history = { back: () => calls.push('history-back') }
  const root = { dataset: {}, style: { setProperty: (name, value) => calls.push([name,value]), removeProperty: () => {} } }
  const addListener = (type, cb) => {
    handlers.set(type, cb)
    return Promise.resolve({ remove: async () => { handlers.delete(type); calls.push(['remove',type]) } })
  }
  const dependencies = {
    '@capacitor/core': { Capacitor: { isNativePlatform: () => native, getPlatform: () => platform } },
    '@capacitor/app': { App: { addListener, getState: async () => ({ isActive: true }), minimizeApp: async () => calls.push('minimize') } },
    '@capacitor/keyboard': { Keyboard: { addListener, hide: async () => calls.push('hide-keyboard') } },
    '@capacitor/network': { Network: { addListener, getStatus: async () => ({ connected: true }) } },
  }
  const exports = {}
  vm.runInNewContext(compiled, { exports, require: path => dependencies[path], window, document: { documentElement: root, querySelectorAll: () => dialogs }, Event, CustomEvent: FakeCustomEvent })
  return { lib: exports, handlers, calls, root, window, setDialogs: entries => { dialogs = entries }, tick: () => new Promise(resolve => setImmediate(resolve)) }
}

test('mobile lifecycle skips web and registers only once on native', async () => {
  const web = makeHarness({ native: false })
  await web.lib.installNativeLifecycle()
  assert.equal(web.handlers.size, 0)
  const h = makeHarness()
  const one = h.lib.installNativeLifecycle(), two = h.lib.installNativeLifecycle()
  assert.equal(one, two)
  const dispose = await one
  assert.equal(h.root.dataset.mobileNative, 'true')
  assert.equal(h.root.dataset.mobileNetwork, 'online')
  assert.equal(h.handlers.size, 7)
  dispose()
  assert.equal(h.handlers.size, 0)
  assert.equal(h.root.dataset.mobileNative, undefined)
})

test('Android back prioritizes keyboard, dialog, feature handler, history, then minimize', async () => {
  const h = makeHarness()
  await h.lib.installNativeLifecycle()
  const back = canGoBack => h.handlers.get('backButton')({ canGoBack })
  h.handlers.get('keyboardDidShow')({ keyboardHeight: 220 })
  back(true); await h.tick()
  assert.ok(h.calls.includes('hide-keyboard'))
  assert.equal(h.root.dataset.mobileKeyboard, undefined)
  assert.ok(!h.calls.includes('history-back'))
  const cancel = e => e.preventDefault()
  h.window.addEventListener(h.lib.MOBILE_BACK_EVENT, cancel)
  back(true); await h.tick()
  assert.ok(!h.calls.includes('history-back'))
  h.window.removeEventListener(h.lib.MOBILE_BACK_EVENT, cancel)
  const dialog = Object.assign(new EventTarget(), { open: true, close() { this.open = false } })
  dialog.addEventListener('cancel', cancel)
  h.setDialogs([dialog])
  back(true); await h.tick()
  assert.equal(dialog.open, true, 'uncommitted editor dismissal is respected')
  dialog.removeEventListener('cancel', cancel)
  back(true); await h.tick()
  assert.equal(dialog.open, false)
  h.setDialogs([])
  back(true); await h.tick()
  assert.ok(h.calls.includes('history-back'))
  back(false); await h.tick()
  assert.ok(h.calls.includes('minimize'))
})

test('iOS does not install Android hardware-back handler; network/resume are observable', async () => {
  const h = makeHarness({ platform: 'ios' })
  await h.lib.installNativeLifecycle()
  assert.equal(h.handlers.has('backButton'), false)
  let events = 0
  h.window.addEventListener(h.lib.MOBILE_RESUME_EVENT, () => events++)
  h.handlers.get('appStateChange')({ isActive: false })
  assert.equal(h.root.dataset.mobileActive, 'false')
  h.handlers.get('appStateChange')({ isActive: true })
  assert.equal(events, 1)
  h.handlers.get('networkStatusChange')({ connected: false })
  assert.equal(h.root.dataset.mobileNetwork, 'offline')
})
