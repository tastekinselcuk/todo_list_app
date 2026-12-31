const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync('src/features/mobile/nativeLifecycle.ts', 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText

function makeHarness({ native = true, platform = 'android', failRegistration = '', delayedState, delayedNetwork } = {}) {
  const handlers = new Map()
  const calls = []
  let dialogs = [], popovers=[],fallbackPopovers=[],focused=null
  class FakeCustomEvent extends Event {
    constructor(type, options) { super(type, options); this.detail = options?.detail }
  }
  const window = new EventTarget()
  window.history = { back: () => calls.push('history-back') }
  const root = { dataset: {}, style: { setProperty: (name, value) => calls.push([name,value]), removeProperty: () => {} } }
  const addListener = (type, cb) => {
    if(type===failRegistration)throw Error('Plugin unavailable')
    handlers.set(type, cb)
    return Promise.resolve({ remove: async () => { handlers.delete(type); calls.push(['remove',type]) } })
  }
  const dependencies = {
    '@capacitor/core': { Capacitor: { isNativePlatform: () => native, getPlatform: () => platform } },
    '@capacitor/app': { App: { addListener, getState: async () => delayedState?await delayedState:({ isActive: true }), minimizeApp: async () => calls.push('minimize') } },
    '@capacitor/keyboard': { Keyboard: { addListener, hide: async () => calls.push('hide-keyboard') } },
    '@capacitor/network': { Network: { addListener, getStatus: async () => delayedNetwork?await delayedNetwork:({ connected: true }) } },
  }
  const exports = {}
  vm.runInNewContext(compiled, { exports, require: path => dependencies[path], window, document: { documentElement: root, get activeElement(){return focused}, querySelectorAll: selector => selector===':popover-open'?popovers:selector.includes('data-mobile-popover-open')?fallbackPopovers:dialogs }, URL, Event, CustomEvent: FakeCustomEvent })
  return { lib: exports, handlers, calls, root, window, setDialogs: entries => { dialogs = entries }, setFocused: value=>{focused=value}, setPopovers: entries => { popovers=entries }, setFallbackPopovers: entries => { fallbackPopovers=entries }, tick: () => new Promise(resolve => setImmediate(resolve)) }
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

test('popover Back closes the selector before dismissing the underlying editor', async()=>{
 const h=makeHarness();await h.lib.installNativeLifecycle()
 const dialog=Object.assign(new EventTarget(),{open:true,close(){this.open=false}})
 let closed=0;const popover={hidePopover(){closed++;h.setPopovers([])}}
 h.setDialogs([dialog]);h.setPopovers([popover])
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(closed,1);assert.equal(dialog.open,true)
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(dialog.open,false)
})
test('plugin registration failure does not prevent installing back and network handlers',async()=>{
 const h=makeHarness({failRegistration:'keyboardWillShow'})
 await h.lib.installNativeLifecycle()
 assert.equal(h.root.dataset.mobileNativeIncomplete,'true')
 assert.ok(h.handlers.has('backButton'));assert.ok(h.handlers.has('networkStatusChange'))
})
test('late initial native state cannot replace the newest lifecycle or connectivity event',async()=>{
 let setState,setNetwork
 const delayedState=new Promise(resolve=>setState=resolve)
 const delayedNetwork=new Promise(resolve=>setNetwork=resolve)
 const h=makeHarness({delayedState,delayedNetwork})
 const ready=h.lib.installNativeLifecycle()
 await h.tick()
 let background=0,resume=0
 h.window.addEventListener(h.lib.MOBILE_BACKGROUND_EVENT,()=>background++)
 h.window.addEventListener(h.lib.MOBILE_RESUME_EVENT,()=>resume++)
 h.handlers.get('appStateChange')({isActive:false})
 h.handlers.get('appStateChange')({isActive:false})
 h.handlers.get('networkStatusChange')({connected:false})
 setState({isActive:true});setNetwork({connected:true});await ready
 assert.equal(h.root.dataset.mobileActive,'false');assert.equal(h.root.dataset.mobileNetwork,'offline')
 assert.equal(background,1)
 h.handlers.get('appStateChange')({isActive:true});h.handlers.get('appStateChange')({isActive:true})
 assert.equal(resume,1)
})
test('external links admit only explicit non-credential HTTPS URLs, not local or privileged schemes',()=>{
 const {lib}=makeHarness()
 assert.equal(lib.externalBrowserUrl('https://example.com/path','https://localhost'),'https://example.com/path')
 for(const link of ['http://example.com','javascript:alert(1)','file:///etc/passwd','intent://host','https://user:password@example.com','https://localhost/','https://test.localhost/','https://local-app.example/'])assert.equal(lib.externalBrowserUrl(link,'https://local-app.example'),null,link)
})

test('legacy marked popover consumes Back only via its dedicated cancel handler before modal dismissal',async()=>{
 const h=makeHarness();await h.lib.installNativeLifecycle()
 const dialog=Object.assign(new EventTarget(),{open:true,close(){this.open=false}})
 const marker=new EventTarget();h.setDialogs([dialog]);h.setFallbackPopovers([marker])
 let ordinary=0;h.window.addEventListener(h.lib.MOBILE_BACK_EVENT,()=>ordinary++)
 const handler=e=>{e.preventDefault();h.setFallbackPopovers([])}
 marker.addEventListener('pomodolist:mobile-popover-back',handler)
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(dialog.open,true);assert.equal(ordinary,0)
 // A stale marker without a registered cancellation handler cannot consume Back.
 marker.removeEventListener('pomodolist:mobile-popover-back',handler);h.setFallbackPopovers([marker])
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(dialog.open,false);assert.equal(ordinary,0)
})

test('Android legacy IME Back hides and blurs focused text even without plugin marker, keeps draft and allows second Back',async()=>{
 const h=makeHarness();await h.lib.installNativeLifecycle()
 const dialog=Object.assign(new EventTarget(),{open:true,close(){this.open=false}})
 h.setDialogs([dialog])
 const field={tagName:'INPUT',type:'email',value:'synthetic@example.invalid',blur(){h.setFocused(null)}}
 h.setFocused(field)
 assert.equal(h.root.dataset.mobileKeyboard,undefined)
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(h.calls.filter(x=>x==='hide-keyboard').length,1)
 assert.equal(field.value,'synthetic@example.invalid');assert.equal(dialog.open,true)
 h.handlers.get('keyboardDidShow')({keyboardHeight:220}) // stale animation after blur
 assert.equal(h.root.dataset.mobileKeyboard,undefined)
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.equal(dialog.open,false);assert.equal(h.calls.filter(x=>x==='hide-keyboard').length,1)
 // A later genuine focused editable is not blocked.
 h.setFocused({tagName:'TEXTAREA',blur(){h.setFocused(null)}})
 h.handlers.get('keyboardDidShow')({keyboardHeight:220})
 assert.equal(h.root.dataset.mobileKeyboard,'open')
})
test('non-text inputs and read-only/disabled controls do not intercept Back as an IME editor',async()=>{
 const h=makeHarness();await h.lib.installNativeLifecycle()
 for(const field of [{tagName:'INPUT',type:'checkbox'},{tagName:'INPUT',type:'date'},{tagName:'INPUT',type:'text',readOnly:true},{tagName:'TEXTAREA',disabled:true},{tagName:'INPUT',type:'text',inputMode:'none'},{tagName:'BUTTON'}]){
   assert.equal(h.lib.isSoftKeyboardEditable(field),false,field.tagName)
 }
 assert.equal(h.lib.isSoftKeyboardEditable({tagName:'DIV',isContentEditable:true}),true)
 assert.equal(h.lib.isSoftKeyboardEditable({tagName:'INPUT',type:'number'}),true)
 h.setFocused({tagName:'INPUT',type:'text',readOnly:true})
 h.handlers.get('backButton')({canGoBack:true});await h.tick()
 assert.ok(h.calls.includes('history-back'));assert.ok(!h.calls.includes('hide-keyboard'))
})
test('Android activity requests adjustResize for edge-to-edge IME inset handling',()=>{
 const manifest=fs.readFileSync('android/app/src/main/AndroidManifest.xml','utf8')
 assert.match(manifest,/<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?android:windowSoftInputMode="adjustResize"/)
})
