const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
function load(path,dependencies={},globals={}){
 const exports={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {exports,Blob,btoa,URL,setTimeout,crypto:require('node:crypto').webcrypto,require:id=>dependencies[id]||require(id),...globals})
 return exports
}
const adapter=load('src/lib/mobileTransferAdapter.ts')
const {createNativeTransferAdapter,sanitizeTransferName,TRANSFER_MAX_BYTES,TRANSFER_ROOT,TRANSFER_CLEANUP_DELAY}=adapter
const uuid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now=1760000000000
const directory=TRANSFER_ROOT+'/'+now+'-'+uuid
function fixture(extra={}){
 const calls=[],scheduled=[],deps={now:()=>now,uuid:()=>uuid,later:(fn,delay)=>scheduled.push({fn,delay}),
  write:async(path,base64)=>{calls.push(['write',path,Buffer.from(base64,'base64').toString()]);return 'file:///private/cache/'+path},
  share:async(uri)=>{calls.push(['share',uri])},
  list:async()=>[],remove:async(path)=>{calls.push(['remove',path])},clipboard:async(text,sensitive)=>{calls.push(['copy',text,sensitive])},...extra}
 return{calls,scheduled,transfer:createNativeTransferAdapter(deps)}
}
test('safe filename strips path/control/bidi and enforces MIME extension including encrypted vault',()=>{
 assert.equal(sanitizeTransferName('../\\hello.exe','application/pdf'),'__hello.pdf')
 assert.equal(sanitizeTransferName('pomodolist-backup.pvault','application/octet-stream'),'pomodolist-backup.pvault')
 assert.match(sanitizeTransferName('Özel not.\u202Eexe','text/plain'),/\.txt$/)
 assert.throws(()=>sanitizeTransferName('unsafe.exe','application/x-msdownload'),/TRANSFER_INVALID_TYPE/)
})
test('native share uses private unique cache directory; exact bytes, no automatic external destination; deferred cleanup',async()=>{
 const f=fixture()
 await f.transfer.download(new Blob(['synthetic encrypted contents'],{type:'application/octet-stream'}),'vault.pvault')
 assert.deepEqual(f.calls,[['write',directory+'/vault.pvault','synthetic encrypted contents'],['share','file:///private/cache/'+directory+'/vault.pvault']])
 assert.equal(f.scheduled[0].delay,TRANSFER_CLEANUP_DELAY)
 f.scheduled[0].fn();await Promise.resolve();assert.equal(f.calls[2][0],'remove');assert.equal(f.calls[2][1],directory)
})
test('failed share/cache writes clean immediately, unavailable and oversized data do not invoke chooser',async()=>{
 const cancelled=fixture({share:async()=>{throw Error('Share canceled')}})
 await assert.rejects(cancelled.transfer.download(new Blob(['fake'],{type:'text/plain'}),'file.txt'),/TRANSFER_UNAVAILABLE/)
 assert.deepEqual(cancelled.calls.at(-1),['remove',directory])
 const failed=fixture({write:async()=>{throw Error('write failure')}})
 await assert.rejects(failed.transfer.download(new Blob(['fake'],{type:'text/plain'}),'file.txt'),/TRANSFER_UNAVAILABLE/)
 assert.deepEqual(failed.calls,[['remove',directory]])
 const oversized=fixture()
 await assert.rejects(oversized.transfer.download(new Blob([new Uint8Array(TRANSFER_MAX_BYTES+1)],{type:'application/pdf'}),'large.pdf'),/TRANSFER_TOO_LARGE/)
 assert.equal(oversized.calls.length,0)
})
test('account/scope change after async write prevents chooser and cleans fenced temporary bytes',async()=>{
 let current=true,shared=0
 const f=fixture({write:async()=>{current=false;return 'file:///private/cache/file'},share:async()=>{shared++}})
 await assert.rejects(f.transfer.download(new Blob(['fake'],{type:'text/plain'}),'file.txt',{isCurrent:()=>current}),/TRANSFER_UNAVAILABLE/)
 assert.equal(shared,0);assert.deepEqual(f.calls,[['remove',directory]])
})
test('stale cleanup only deletes owned expired directory names, not active, malformed or external paths',async()=>{
 const old=(now-16*60*1000)+'-'+uuid,recent=(now-1000)+'-'+uuid
 const f=fixture({list:async()=>[{name:old,type:'directory'},{name:recent,type:'directory'},{name:'../../foreign',type:'directory'},{name:'otherfile',type:'file'}]})
 await f.transfer.cleanup()
 assert.deepEqual(f.calls,[['remove',TRANSFER_ROOT+'/'+old]])
})
test('sensitive clipboard uses provided sensitive path and fails closed, with no fallback',async()=>{
 const f=fixture()
 await f.transfer.copy('synthetic-secret',true);await f.transfer.copy('ordinary')
 assert.deepEqual(f.calls,[['copy','synthetic-secret',true],['copy','ordinary',false]])
 const unavailable=fixture({clipboard:async()=>{throw Error('bridge failure')}})
 await assert.rejects(unavailable.transfer.copy('synthetic-secret',true),/CLIPBOARD_UNAVAILABLE/)
 assert.equal(unavailable.calls.length,0)
})
test('public adapter chooses native sensitive bridge, and leaves web copy/download behavior unchanged',async()=>{
 const calls=[],anchor={click(){calls.push('click')}}
 const core={Capacitor:{isNativePlatform:()=>false},registerPlugin:()=>({copy:async()=>{throw Error('unexpected')}})}
 const web=load('src/lib/mobileTransfer.ts',{'@capacitor/core':core,'./mobileTransferAdapter':adapter},{navigator:{clipboard:{writeText:async text=>calls.push(text)}},document:{createElement:()=>anchor},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:()=>{}},setTimeout:()=>{}})
 await web.copyText('web-copy',{sensitive:true})
 await web.downloadBlob(new Blob(['text']),'original.name',{rel:'noopener'})
 assert.deepEqual(calls,['web-copy','click']);assert.equal(anchor.href,'blob:test');assert.equal(anchor.download,'original.name');assert.equal(anchor.rel,'noopener')
 const nativeCalls=[]
 const native=load('src/lib/mobileTransfer.ts',{'@capacitor/core':{Capacitor:{isNativePlatform:()=>true},registerPlugin:name=>({copy:async({value})=>{nativeCalls.push([name,value]);throw Error('unavailable')}})},'./mobileTransferAdapter':adapter},{navigator:{clipboard:{writeText:async()=>{throw Error('web fallback invoked')}}}})
 await assert.rejects(native.copyText('fake-secret',{sensitive:true}),/CLIPBOARD_UNAVAILABLE/)
 assert.deepEqual(nativeCalls,[['SensitiveClipboard','fake-secret']])
})
