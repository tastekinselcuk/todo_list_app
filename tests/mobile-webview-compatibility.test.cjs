const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), ts=require('typescript'), vm=require('node:vm')
const postcss=require('postcss'), {JSDOM}=require('jsdom')
test('legacy WebView receives viewport and exact mobile selector fallbacks without altering original rules',async()=>{
 const {default:plugin}=await import('../scripts/mobile-css-compat.mjs')
 const output=await postcss([plugin()]).process('body:has([data-mobile-app]) .panel {height:100dvh;max-height:calc(90dvh - 10px)} [data-mobile-app]:has([data-mobile-chat-detail="true"]) .nav {display:none} .desktop:has(.thing){color:red}',{from:undefined})
 assert.match(output.css,/height:100vh;height:100dvh/)
 assert.match(output.css,/max-height:calc\(90vh - 10px\);max-height:calc\(90dvh - 10px\)/)
 assert.match(output.css,/body\[data-mobile-app-active\] .panel/)
 assert.match(output.css,/body:has\(\[data-mobile-app\]\) .panel/)
 assert.match(output.css,/\[data-mobile-app\]\[data-mobile-chat-detail-active\] .nav/)
 assert.match(output.css,/\.desktop:has\(\.thing\)/)
})
test('fallback markers follow login, chat detail, voice minimization, and logout',async()=>{
 const dom=new JSDOM('<body><main></main></body>'), doc=dom.window.document
 const compiled=ts.transpileModule(fs.readFileSync('src/features/mobile/compatibilityMarkers.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
 const exports={};vm.runInNewContext(compiled,{exports})
 const tick=()=>new Promise(resolve=>setImmediate(resolve))
 const dispose=exports.installMobileCompatibilityMarkers(doc,dom.window.MutationObserver)
 try {
  assert.equal(doc.body.hasAttribute('data-mobile-app-active'),false)
  const app=doc.createElement('section');app.setAttribute('data-mobile-app','');doc.body.append(app);await tick()
  assert.ok(doc.body.hasAttribute('data-mobile-app-active'))
  const detail=doc.createElement('div');app.append(detail);detail.setAttribute('data-mobile-chat-detail','true');await tick();assert.ok(app.hasAttribute('data-mobile-chat-detail-active'))
  detail.removeAttribute('data-mobile-chat-detail');await tick();assert.ok(!app.hasAttribute('data-mobile-chat-detail-active'))
  const voice=doc.createElement('div');voice.setAttribute('data-voice-mini-player','');doc.body.append(voice);await tick();assert.ok(doc.body.hasAttribute('data-mobile-voice-active'))
  app.remove();await tick();assert.ok(!doc.body.hasAttribute('data-mobile-app-active'));assert.ok(!doc.body.hasAttribute('data-mobile-voice-active'))
 }finally{dispose();dom.window.close()}
})
test('compact chat filter preserves selected and every omitted built-in option',()=>{
 const code=ts.transpileModule(fs.readFileSync('src/features/mobile/chatFilterLayout.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
 const exports={};vm.runInNewContext(code,{exports})
 const primary=['all','unread','favorites','team'], overflow=['dm','archived']
 for(const filter of [...primary,...overflow,'list:custom']){
  const result=exports.compactChatFilterLayout(primary,overflow,filter)
  assert.equal(result.visible.length,3);assert.ok(result.visible.includes(filter))
  for(const value of [...primary,...overflow]) assert.ok(result.visible.includes(value)!==result.overflow.includes(value))
 }
})
