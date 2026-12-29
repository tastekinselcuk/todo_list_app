const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const {parse,compileScript}=require('@vue/compiler-sfc')
const {JSDOM}=require('jsdom')
const transpile=(src,deps={})=>{const exports={};vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,require:key=>deps[key]||require(key),console,document:globalThis.document,HTMLElement:globalThis.HTMLElement});return exports}
test('quality metrics are aggregate, bounded to fixed event names, cleared and detached from identity',()=>{
 const q=transpile(fs.readFileSync('src/lib/chatQuality.ts','utf8'));q.recordChatQuality('sendAccepted',123);q.recordChatQuality('sendFailed');q.recordChatQuality('syncSucceeded',1200);q.recordChatQuality('unexpected',100)
 const s=q.getChatQualitySnapshot();assert.equal(s.counts.sendAccepted,1);assert.equal(s.sendBuckets[1],1);assert.equal(s.syncBuckets[4],1);assert.equal(s.counts.sendFailed,1);s.counts.sendAccepted=99;assert.equal(q.getChatQualitySnapshot().counts.sendAccepted,1);q.resetChatQuality();assert.equal(q.getChatQualitySnapshot().counts.sendAccepted,0)
})
test('rendered safety dialog sends explicit bounded report and shows direct review limitation',async()=>{
 const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost',pretendToBeVisual:true});const saved={}
 for(const k of ['window','document','Element','HTMLElement','SVGElement','Node']){saved[k]=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='window'?dom.window:k==='document'?dom.window.document:dom.window[k]})}
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
 dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
 const vue=require('vue');const calls=[]
 const q=transpile(fs.readFileSync('src/lib/chatQuality.ts','utf8'))
 const cmp=transpile(compileScript(parse(fs.readFileSync('src/components/ui/ChatSafetyDialog.vue','utf8')).descriptor,{id:'chat-report-test',inlineTemplate:true}).content,{vue,'@/lib/supabase':{supabase:{rpc:async(name,input)=>{calls.push({name,input});return {data:{id:'r'},error:null}}}},'@/stores/auth':{useAuthStore:()=>({user:{id:'a'}})},'@/lib/chatQuality':q}).default
 const app=vue.createApp(cmp,{conversationId:'c',kind:'dm',mode:'report',messageId:'m',title:'Synthetic',locale:'en',members:[]})
 try {app.mount('#app');await vue.nextTick();assert.match(document.querySelector('dialog').textContent,/no central review team/);document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,10));await vue.nextTick();assert.equal(calls[0].name,'submit_chat_report');assert.equal(calls[0].input.p_message_id,'m');assert.match(document.querySelector('dialog').textContent,/Report saved/)}finally{app.unmount();dom.window.close();for(const k in saved){if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k]}}
})
