const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const {parse,compileScript}=require('@vue/compiler-sfc'),vue=require('vue'),pinia=require('pinia')

function fixture(options={}){
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<div id="app"><button id="origin">Open timer</button><main></main></div><aside inert="existing"></aside>',{url:'http://localhost/'}),doc=dom.window.document,runtime=require('@vue/runtime-dom')
 if(options.savedAppearance)dom.window.localStorage.setItem('pomodoro-focus-appearance-v1',JSON.stringify(options.savedAppearance))
 if(options.blockedStorage)Object.defineProperty(dom.window,'localStorage',{get(){throw Error('Storage blocked')}})
 const previous=new Map(['Document','ShadowRoot'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 for(const key of previous.keys())globalThis[key]=dom.window[key]
 const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,createElement:(tag,namespace)=>namespace==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),createText:value=>doc.createTextNode(value),createComment:value=>doc.createComment(value),querySelector:selector=>doc.querySelector(selector),insertStaticContent(content,parent,anchor){const template=doc.createElement('template');template.innerHTML=content;const first=template.content.firstChild,last=template.content.lastChild;parent.insertBefore(template.content,anchor);return[first,last]}})
 const deps={'@/features/mobile/localNotifications':{nativeNotificationsAvailable:()=>false},vue:{...vue,Transition:(props,{slots})=>vue.h(vue.BaseTransition,{...props,onLeave(_element,done){Promise.resolve().then(done)}},slots)},'vue-i18n':{useI18n:()=>({t:key=>key})}}
 const media=[],images=[]
 class TestAudio{constructor(){media.push(this);this.paused=true;this.plays=0;this.currentTime=0;this.duration=NaN;this.readyState=0}play(){this.plays++;if(options.rejectAudio)return Promise.reject(Error('Playback blocked'));this.paused=false;return Promise.resolve()}pause(){this.paused=true}removeAttribute(name){if(name==='src')this.src=''}load(){}}
 class TestImage{constructor(){images.push(this)}set src(value){this.url=value;if(!options.manualImages)queueMicrotask(()=>this.onload?.())}removeAttribute(){this.url=''}}
 const evaluate=code=>{const exports={};vm.compileFunction(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,['exports','require','document','window','HTMLElement','Node','Audio','Image','localStorage'])(exports,name=>deps[name]||require(name),doc,dom.window,dom.window.HTMLElement,dom.window.Node,TestAudio,TestImage,{getItem:key=>dom.window.localStorage.getItem(key),setItem:(key,value)=>dom.window.localStorage.setItem(key,value)});return exports}
 const compile=name=>evaluate(compileScript(parse(fs.readFileSync(`src/features/pomodoro/components/${name}.vue`,'utf8')).descriptor,{id:name,inlineTemplate:true}).content).default
 deps['@/lib/storage']=evaluate(fs.readFileSync('src/lib/storage.ts','utf8'))
 deps['../lib/focusEnvironment']=evaluate(fs.readFileSync('src/features/pomodoro/lib/focusEnvironment.ts','utf8'))
 deps['./PomodoroViewIcon.vue']={default:compile('PomodoroViewIcon')}
 deps['./PomodoroSettingsPanel.vue']={default:compile('PomodoroSettingsPanel')}
 let fullscreen=null,requests=0,exits=0,pending
 Object.defineProperty(doc,'fullscreenElement',{get:()=>fullscreen})
 const changed=()=>doc.dispatchEvent(new dom.window.Event('fullscreenchange'))
 if(options.native)dom.window.HTMLElement.prototype.requestFullscreen=function(settings){
  requests++;assert.equal(settings.navigationUI,'hide')
  if(options.reject)return Promise.reject(Error('Fullscreen denied'))
  const enter=()=>{fullscreen=this;changed()}
  if(options.pending)return new Promise(resolve=>pending=()=>{enter();resolve()})
  enter();return Promise.resolve()
 }
 doc.exitFullscreen=async()=>{exits++;fullscreen=null;changed()}
 deps['./PomodoroFocus.vue']={default:compile('PomodoroFocus')}
 const Focus=deps['./PomodoroFocus.vue'].default,props=vue.reactive({time:'25:00',mode:'Focus',nextLabel:'Next: Short break',durations:{focus:25,shortBreak:5,longBreak:15},targetTitle:undefined,running:false,remote:false,busy:false,canReset:false,progress:0}),events=[],configurations=[]
 let exposed
 const app=renderer.createApp({setup:()=>()=>vue.h(Focus,{...props,ref:value=>exposed=value,onToggle:()=>events.push('toggle'),onReset:()=>events.push('reset'),onNext:()=>events.push('next'),onConfigure:value=>{configurations.push(value);props.durations={...value}}})})
 app.mount(doc.querySelector('main'))
 const flush=async()=>{await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()}
 return {dom,doc,deps,compile,renderer,app,props,events,configurations,flush,media,images,get screen(){return doc.querySelector('.pomodoro-focus')},get api(){return exposed},get requests(){return requests},get exits(){return exits},resolve:()=>pending?.(),nativeExit(){fullscreen=null;changed()},
  async open(){doc.getElementById('origin').focus();await exposed.open();await flush()},
  key(key,extra={}){const event=new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});doc.activeElement.dispatchEvent(event);return event},
  close(){app.unmount();dom.window.close();for(const [key,value]of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
 }
}

test('focus view falls back without fullscreen, isolates keyboard focus and restores the page on Escape',async()=>{
 const f=fixture();try{
  f.doc.body.style.overflow='auto';f.doc.documentElement.style.overflow='clip'
  await f.open();assert.ok(f.screen);assert.equal(f.screen.getAttribute('aria-modal'),'true');assert.equal(f.doc.getElementById('app').hasAttribute('inert'),true)
  assert.equal(f.doc.body.style.overflow,'hidden');assert.equal(f.doc.documentElement.style.overflow,'hidden')
  assert.equal(f.doc.activeElement,f.screen.querySelector('.focus-toggle'));assert.equal(f.screen.querySelectorAll('button').length,5)
  assert.equal(f.screen.querySelector('nav,input,select'),null);assert.equal(f.screen.querySelector('[role="timer"]').getAttribute('aria-live'),'off')
  const appearance=f.screen.querySelector('.focus-appearance'),next=f.screen.querySelector('.focus-next')
  assert.ok(f.screen.querySelector('.focus-exit [data-direction="inward"]'),'exit uses the matching four inward arrows')
  next.focus();assert.equal(f.key('Tab').defaultPrevented,true);assert.equal(f.doc.activeElement,appearance)
  appearance.focus();f.key('Tab',{shiftKey:true});assert.equal(f.doc.activeElement,next)
  f.screen.click();await f.flush();assert.ok(f.screen,'background clicks do not leave focus mode')
  f.key('Escape');await f.flush();assert.equal(f.screen,null);assert.equal(f.doc.body.style.overflow,'auto');assert.equal(f.doc.documentElement.style.overflow,'clip')
  assert.equal(f.doc.getElementById('app').hasAttribute('inert'),false);assert.equal(f.doc.querySelector('aside').getAttribute('inert'),'existing');assert.equal(f.doc.activeElement.id,'origin')
 }finally{f.close()}
})

test('native fullscreen opens only the focus surface and browser Escape closes the view without timer actions',async()=>{
 const f=fixture({native:true});try{
  await f.open();assert.equal(f.requests,1);assert.equal(f.doc.fullscreenElement,f.screen)
  f.nativeExit();await f.flush();assert.equal(f.screen,null);assert.equal(f.exits,0);assert.deepEqual(f.events,[]);assert.equal(f.doc.activeElement.id,'origin')
  await f.open();f.screen.querySelector('.focus-exit').click();await f.flush();assert.equal(f.exits,1);assert.equal(f.screen,null)
 }finally{f.close()}
})

test('denied fullscreen retains a usable reactive timer and blocks busy controls',async()=>{
 const f=fixture({native:true,reject:true});try{
  await f.open();assert.ok(f.screen);assert.equal(f.requests,1)
  f.props.time='24:58';f.props.running=true;f.props.canReset=true;await f.flush()
  assert.equal(f.screen.querySelector('.focus-time').textContent,'24:58');assert.match(f.screen.querySelector('.focus-toggle').textContent,/pomodoro.pause/)
  f.screen.querySelector('.focus-toggle').click();f.screen.querySelector('.focus-reset').click();assert.deepEqual(f.events,['toggle','reset'])
  f.props.busy=true;f.props.remote=true;f.props.mode='Short break';f.props.error='Could not save';await f.flush()
  f.screen.querySelector('.focus-toggle').click();f.screen.querySelector('.focus-reset').click();f.screen.querySelector('.focus-next').click();assert.equal(f.events.length,2)
  assert.match(f.screen.querySelector('.focus-toggle').textContent,/pomoNotes.continueHere/);assert.equal(f.screen.querySelector('.focus-mode').textContent,'Short break');assert.equal(f.screen.querySelector('[role="status"]').textContent,'Could not save')
  f.screen.querySelector('.focus-exit').click();await f.flush();assert.equal(f.screen,null,'exit remains available during a pending timer action')
 }finally{f.close()}
})

test('closing during a pending fullscreen request cleans up a late native entry and unmount restores inert state',async()=>{
 const f=fixture({native:true,pending:true});try{
  f.doc.getElementById('origin').focus();const opening=f.api.open();await f.flush();assert.ok(f.screen)
  f.api.close();await f.flush();assert.equal(f.screen,null);f.resolve();await opening;await f.flush();assert.equal(f.doc.fullscreenElement,null);assert.equal(f.exits,1)
  const next=f.api.open();await f.flush();f.resolve();await next;await f.flush();assert.ok(f.screen)
  f.app.unmount();await f.flush();assert.equal(f.doc.fullscreenElement,null);assert.equal(f.exits,2);assert.equal(f.doc.getElementById('app').hasAttribute('inert'),false);assert.equal(f.doc.body.style.overflow,'')
 }finally{f.close()}
})

test('the next-session arrow follows reset, updates its destination and keeps native fullscreen open',async()=>{
 const f=fixture({native:true});try{
  await f.open();const next=f.screen.querySelector('.focus-next')
  assert.equal(f.screen.querySelector('.focus-reset').nextElementSibling,next);assert.ok(next.querySelector('.lucide-chevrons-right-icon'))
  assert.equal(next.getAttribute('aria-label'),'Next: Short break');next.click();await f.flush();assert.deepEqual(f.events,['next']);assert.equal(f.doc.fullscreenElement,f.screen);assert.equal(f.exits,0)
  f.props.nextLabel='Next: Long break';await f.flush();assert.equal(next.title,'Next: Long break')
  f.props.remote=true;await f.flush();next.click();assert.equal(next.disabled,true);assert.equal(f.events.length,1)
  f.props.remote=false;f.props.busy=true;await f.flush();next.click();assert.equal(f.events.length,1)
 }finally{f.close()}
})

test('the movable timer keeps one options menu for placement, fullscreen, duration and linked settings while dock controls stay centered and music survives placement',async()=>{
 const f=fixture();let app
 try{
  f.app.unmount();pinia.setActivePinia(pinia.createPinia())
  let initialized=0,shutdown=0,toggles=0,configured=0,targetSettings=0
  const useTimer=pinia.defineStore('focus-ui',()=>{
   const time=vue.ref('24:57'),isRunning=vue.ref(true),durations=vue.ref({focus:25,shortBreak:5,longBreak:15}),modeKey=vue.ref('focus'),sessionSeconds=vue.ref(1500),canReset=vue.ref(true),remote=vue.ref(false),starting=vue.ref(false),clearing=vue.ref(false),error=vue.ref(''),completionSequence=vue.ref(0),currentTarget=vue.ref(null),progressPercentage=vue.ref(1)
   const nextMode=vue.computed(()=>modeKey.value==='focus'?'shortBreak':modeKey.value==='shortBreak'?'longBreak':'focus')
   return {openPlanSettings(){targetSettings++},formattedTime:time,isRunning,durations,modeKey,sessionSeconds,canReset,remote,starting,clearing,error,errorMessageKey:'failure',completionSequence,currentTarget,progressPercentage,nextMode,init(){initialized++},shutdown(){shutdown++},async toggleTimer(){toggles++;isRunning.value=!isRunning.value},async resetTimer(){time.value='25:00';isRunning.value=false},async advanceMode(){},setMode(){},configure(value){configured++;durations.value={...value}}}
  })
  const timer=useTimer(),placement=vue.ref(false),moves=[]
  f.deps['@/features/pomodoro/stores/pomodoro']={usePomodoroStore:useTimer,normalizeDurations:value=>value};f.deps['@/stores/ui']={useUIStore:()=>({addToast(){}})};f.deps['@/stores/focusRooms']={useFocusRoomsStore:()=>({dialogOpen:false})}
  f.deps['@/lib/navigationScroll']={workspaceHeaderHeight:56};f.deps['@/lib/utils']={isDialogBackdropDoubleClick:()=>false};f.deps['./PlanFocusSettings.vue']={default:{setup:()=>()=>null}}
  const proto=f.dom.window.HTMLElement.prototype
  proto.getClientRects=function(){return this.closest('.timer-menu-modes')&&f.dom.window.innerWidth>=800?[]:[{}]}
  const toggleEvent=(element,state)=>{const event=new f.dom.window.Event('toggle');Object.defineProperty(event,'newState',{value:state});element.dispatchEvent(event)}
  proto.showPopover=function(){this.dataset.open='true';toggleEvent(this,'open')};proto.hidePopover=function(){delete this.dataset.open;toggleEvent(this,'closed')}
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false}
  const Timer=f.compile('PomodoroTimer')
  app=f.renderer.createApp({setup:()=>()=>vue.h(Timer,{docked:placement.value,onExpand:()=>{placement.value=true;moves.push('dock')},onCollapse:()=>{placement.value=false;moves.push('card')}},{profile:()=>vue.h('button',{class:'test-profile'},'Profile')})})
  app.config.globalProperties.$t=key=>key;app.mount(f.doc.querySelector('main'));await f.flush()
  const menu=()=>f.doc.querySelector('#pomodoro-options'),trigger=()=>f.doc.querySelector('.timer-options-trigger'),choose=async key=>{const button=Array.from(menu().querySelectorAll('button')).find(button=>button.textContent.includes(key));assert.ok(button,key);button.click();await f.flush()}
  const openMenu=async()=>{trigger().getBoundingClientRect=()=>({right:530,bottom:60});trigger().click();await f.flush();assert.equal(trigger().getAttribute('aria-expanded'),'true');assert.equal(menu().style.left,'290px');assert.equal(f.doc.activeElement.closest('.timer-menu-modes'),null,'desktop focus skips the hidden mode group')}
  const compact=f.doc.querySelector('[data-teleport="compact"]')
  assert.equal(compact.querySelectorAll('.timer-options-trigger').length,1);assert.equal(compact.querySelector('.timer-dock-button,.timer-fullscreen-button'),null)
  assert.equal(compact.querySelector('.pomodoro-card-time').tagName,'DIV');assert.equal(compact.querySelector('.pomodoro-card-time').textContent,'24:57')
  const grip=compact.querySelector('.timer-handle')
  assert.equal(grip.getAttribute('aria-label'),'pomodoro.movePanel')
  Object.defineProperty(f.doc.documentElement,'clientWidth',{configurable:true,value:800})
  Object.defineProperties(compact,{
    offsetWidth:{value:376},offsetHeight:{value:248},
    offsetLeft:{get(){return parseFloat(compact.style.getPropertyValue('--panel-x'))||300}},
    offsetTop:{get(){return parseFloat(compact.style.top)||120}}
  })
  const move=async key=>{grip.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));await f.flush()}
  await move('ArrowLeft')
  assert.equal(compact.style.getPropertyValue('--panel-x'),'288px')
  await move('ArrowDown')
  assert.equal(compact.style.top,'132px')
  Object.defineProperty(f.doc.documentElement,'clientWidth',{configurable:true,value:392})
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));await f.flush()
  assert.equal(compact.style.getPropertyValue('--panel-x'),'8px','the grip remains reachable on resize')
  await move('ArrowLeft')
  assert.equal(compact.style.getPropertyValue('--panel-x'),'8px')
  Object.defineProperty(f.doc.documentElement,'clientWidth',{configurable:true,value:800})
  await move('Home')
  assert.equal(compact.style.getPropertyValue('--panel-x'),'212px')
  assert.equal(toggles,0)
  await openMenu();assert.equal(f.doc.activeElement,menu().querySelector('button'))
  for(const button of menu().querySelectorAll('button'))button.getClientRects=()=>[{}]
  menu().dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(f.doc.activeElement,menu().querySelectorAll('button')[1])
  menu().dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await f.flush();assert.equal(trigger().getAttribute('aria-expanded'),'false');assert.equal(f.doc.activeElement,trigger());assert.equal(timer.isRunning,true)
  await openMenu();await choose('pomodoro.timerSettings');assert.equal(f.doc.querySelector('.pomodoro-dialog').open,true);assert.equal(trigger().getAttribute('aria-expanded'),'false');f.doc.querySelector('.pomodoro-dialog').close()
  timer.currentTarget={id:'task',workspace_id:'workspace',title:'Professional study'};await f.flush();await openMenu();await choose('pomodoro.linkedSessionSettings');assert.equal(targetSettings,1);assert.equal(timer.isRunning,true)
  await openMenu();await choose('pomodoro.fullscreen');assert.ok(f.screen);assert.equal(timer.formattedTime,'24:57');assert.equal(f.screen.querySelector('button.focus-colon'),null)
  f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('[data-settings-tab="duration"]').click();await f.flush();f.screen.querySelector('.focus-duration-target').click();await f.flush();assert.equal(targetSettings,2)
  f.screen.querySelector('[data-settings-tab="sound"]').click();await f.flush();f.screen.querySelector('.focus-music-toggle').click();await f.flush()
  const audio=f.media[0];audio.readyState=1;audio.duration=249;audio.onloadedmetadata();audio.currentTime=73;audio.ontimeupdate();await f.flush();f.screen.querySelector('.focus-exit').click();await f.flush();assert.equal(audio.paused,false)
  assert.equal(compact.querySelector('.timer-music-button'),null,'music controls share the options menu')
  await openMenu();await choose('pomodoro.pauseMusic');assert.equal(audio.paused,true);assert.equal(timer.isRunning,true)
  await openMenu();await choose('pomodoro.playMusic');assert.equal(audio.paused,false);assert.equal(audio.currentTime,73)
  await openMenu();await choose('pomodoro.expandToNavbar');assert.equal(placement.value,true);assert.equal(audio.paused,false)
  const dock=f.doc.querySelector('[data-pomodoro-navigation]'),center=dock.querySelector('.dock-session-controls')
  for(const selector of ['.dock-clock','.dock-modes','.dock-toggle','.dock-reset','.timer-options-trigger'])assert.ok(center.querySelector(selector))
  assert.ok(dock.querySelector('.dock-profile .test-profile'));assert.equal(dock.querySelector('.dock-right,.dock-left'),null);assert.equal(dock.querySelectorAll('.timer-options-trigger').length,1)
  center.querySelector('.dock-toggle').click();await f.flush();assert.equal(timer.isRunning,false);assert.equal(toggles,1);assert.equal(audio.paused,false)
  await openMenu();await choose('pomodoro.timerSettings');assert.equal(f.doc.querySelector('.pomodoro-dialog').open,true);assert.equal(audio.currentTime,73);f.doc.querySelector('.pomodoro-dialog').close();await f.flush()
  await openMenu();f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));await f.flush();assert.equal(trigger().getAttribute('aria-expanded'),'false')
  await openMenu();await choose('pomodoro.collapse');assert.equal(placement.value,false);assert.equal(audio.paused,false);assert.equal(audio.currentTime,73);assert.deepEqual(moves,['dock','card']);assert.equal(initialized,1);assert.equal(shutdown,0);assert.equal(configured,0)
 }finally{app?.unmount();f.close()}
})

test('appearance puts backgrounds first and keeps the original remaining-time ring draining clockwise',async()=>{
 const f=fixture();try{
  await f.open();assert.equal(f.screen.getAttribute('data-counter'),'ring')
  const appearance=f.screen.querySelector('.focus-appearance');appearance.click();await f.flush()
  assert.equal(appearance.getAttribute('aria-expanded'),'true');assert.equal(f.screen.querySelector('.focus-font-choice,.focus-fonts,[data-number-font]'),null)
  const sections=[...f.screen.querySelectorAll('.focus-appearance-panel .focus-option-heading')];assert.deepEqual(sections.map(item=>item.textContent),['pomodoro.background','pomodoro.counterStyle'])
  f.screen.querySelector('.focus-counter-styles button:nth-child(2)').click();await f.flush()
  assert.equal(f.screen.getAttribute('data-counter'),'ring')
  assert.equal(f.screen.querySelector('.focus-ring-progress').getAttribute('stroke-dashoffset'),'0')
  f.props.progress=25;f.props.time='18:45';await f.flush();assert.equal(f.screen.querySelector('.focus-ring-progress').getAttribute('stroke-dashoffset'),'-25');assert.equal(f.screen.querySelector('[role="timer"]').getAttribute('aria-label'),'18:45');assert.equal(f.screen.querySelector('.focus-time').textContent,'18:45')
  for(const [value,expected]of [[50,'-50'],[75,'-75'],[120,'-100'],[-20,'0'],[NaN,'0']]){f.props.progress=value;await f.flush();assert.equal(f.screen.querySelector('.focus-ring-progress').getAttribute('stroke-dashoffset'),expected)}
  assert.deepEqual(JSON.parse(f.dom.window.localStorage.getItem('pomodoro-focus-appearance-v1')),{counter:'ring',background:'none',track:'piano',volume:.25});assert.deepEqual(f.events,[])
  f.key('Escape');await f.flush();assert.ok(f.screen);assert.equal(f.screen.querySelector('.focus-appearance-panel'),null);assert.equal(f.doc.activeElement,appearance)
  appearance.click();await f.flush();f.screen.querySelector('.focus-time').dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true}));await f.flush();assert.equal(f.screen.querySelector('.focus-appearance-panel'),null)
  f.api.close();await f.flush();await f.open();assert.equal(f.screen.getAttribute('data-counter'),'ring');assert.equal(f.screen.querySelector('.focus-appearance-panel'),null)
 }finally{f.close()}
})

test('legacy typeface choices are ignored while other preferences and blocked storage remain supported',async()=>{
 for(const options of [{savedAppearance:{font:'serif',counter:'digital',background:'none',track:'rain',volume:.4}},{savedAppearance:{font:'mono',counter:'ring'}},{blockedStorage:true}]){
  const f=fixture(options);try{
   await f.open();assert.equal(f.screen.hasAttribute('data-number-font'),false);assert.equal(f.screen.getAttribute('data-counter'),options.savedAppearance?.counter||'ring')
   f.screen.querySelector('.focus-appearance').click();await f.flush();assert.equal(f.screen.querySelector('.focus-fonts'),null)
   f.screen.querySelector('.focus-counter-styles button:first-child').click();await f.flush();assert.equal(f.screen.getAttribute('data-counter'),'digital')
   if(!options.blockedStorage){const saved=JSON.parse(f.dom.window.localStorage.getItem('pomodoro-focus-appearance-v1'));assert.equal(Object.hasOwn(saved,'font'),false);assert.equal(saved.track,options.savedAppearance?.track||'piano');assert.equal(saved.volume,options.savedAppearance?.volume??.25)}
  }finally{f.close()}
 }
})

test('focus heading shows a bounded centered target and falls back to the session label',async()=>{
 const f=fixture();try{
  await f.open();assert.equal(f.screen.querySelector('.focus-mode-label').textContent,'Focus')
  f.props.targetTitle='  Mesleki çalışma   · Sistem tasarımı  ';await f.flush();const heading=f.screen.querySelector('.focus-mode')
  assert.equal(heading.classList.contains('has-target'),true);assert.equal(heading.textContent,'Mesleki çalışma · Sistem tasarımı')
  assert.ok(heading.querySelector('.focus-status-dot'),'focused notes keep their status dot')
  f.props.running=true;await f.flush();assert.equal(f.screen.getAttribute('data-running'),'true')
  f.props.remote=true;await f.flush();assert.equal(f.screen.getAttribute('data-running'),'false','a session running elsewhere does not light the local ring');f.props.remote=false
  const long='🧠 Konu '.repeat(40);f.props.targetTitle=long;await f.flush();assert.equal(heading.getAttribute('title'),long);assert.ok(Array.from(heading.textContent).length<=84);assert.ok(heading.textContent.endsWith('…'))
  f.props.targetTitle='  ';f.props.mode='Short break';await f.flush();assert.equal(heading.textContent,'Short break');assert.equal(heading.classList.contains('has-target'),false)
 }finally{f.close()}
})

test('backgrounds load only when chosen, keep contrast and reject stale image responses',async()=>{
 const f=fixture({manualImages:true});try{
  await f.open();assert.equal(f.images.length,0);assert.equal(f.media.length,0)
  f.screen.querySelector('.focus-appearance').click();await f.flush();assert.equal(f.screen.querySelectorAll('.focus-background-choice').length,5)
  f.screen.querySelector('[data-background="forest"]').click();await f.flush();const old=f.images[0],late=old.onload
  f.screen.querySelector('[data-background="ocean"]').click();await f.flush();assert.equal(f.images.length,2);late();await f.flush();assert.equal(f.screen.querySelector('.focus-scene'),null)
  f.images[1].onload();await f.flush();assert.ok(f.screen.querySelector('.focus-scene').src.endsWith('/focus/backgrounds/ocean.webp'));assert.equal(f.screen.classList.contains('has-background'),true);assert.ok(f.screen.querySelector('.focus-scene-scrim'))
  f.screen.querySelector('[data-background="rain"]').click();await f.flush();f.images[2].onerror();await f.flush();assert.ok(f.screen.querySelector('.focus-scene').src.endsWith('ocean.webp'));assert.match(f.screen.querySelector('[role="status"]').textContent,/backgroundFailed/)
  f.screen.querySelector('[data-background="rain"]').click();await f.flush();assert.equal(f.images.length,4,'selecting the same failed background retries its load');f.images[3].onload();await f.flush();assert.ok(f.screen.querySelector('.focus-scene').src.endsWith('rain.webp'))
  f.screen.querySelector('[data-background="none"]').click();await f.flush();assert.equal(f.screen.querySelector('.focus-scene'),null);assert.equal(f.screen.classList.contains('has-background'),false)
  assert.deepEqual(f.events,[])
 }finally{f.close()}
})

test('music requires a play action and retains playback, position and volume across focus view exits',async()=>{
 const f=fixture();try{
  await f.open();f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('.focus-settings-tabs button:nth-child(2)').click();await f.flush()
  assert.equal(f.screen.querySelectorAll('.focus-track-choice').length,5);assert.equal(f.media.length,0)
  f.screen.querySelector('[data-track="ambient"]').click();await f.flush();assert.equal(f.media.length,0,'choosing a track does not autoplay')
  f.screen.querySelector('.focus-music-toggle').click();await f.flush();assert.equal(f.media.length,1);const first=f.media[0];assert.equal(first.src,'/focus/audio/ambient.mp3');assert.equal(first.loop,true);assert.equal(first.volume,.25);assert.equal(first.paused,false)
  const slider=f.screen.querySelector('.focus-volume input');slider.value='60';slider.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush();assert.equal(first.volume,.6)
  f.screen.querySelector('[data-track="rhythm"]').click();await f.flush();assert.equal(first.paused,true);assert.equal(first.src,'');assert.equal(f.media[1].src,'/focus/audio/rhythm.mp3');assert.equal(f.media[1].volume,.6)
  assert.equal(f.screen.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]').rel,'noopener noreferrer')
  f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide'));await f.flush();assert.equal(f.media[1].paused,true);f.screen.querySelector('.focus-music-toggle').click();await f.flush();assert.equal(f.media[1].paused,false)
  const audio=f.media[1],plays=audio.plays;audio.currentTime=82;audio.ontimeupdate();f.api.close();await f.flush();assert.equal(f.screen,null);assert.equal(audio.paused,false);assert.equal(audio.src,'/focus/audio/rhythm.mp3');assert.equal(audio.currentTime,82);assert.equal(audio.volume,.6)
  audio.currentTime=85;audio.ontimeupdate();await f.open();assert.equal(f.media.length,2);assert.equal(audio.plays,plays,'reopening uses the same audio instance without restarting playback')
  f.screen.querySelector('.focus-appearance').click();await f.flush();assert.equal(f.screen.querySelector('.focus-music-toggle').getAttribute('aria-pressed'),'true');assert.equal(Number(f.screen.querySelector('.focus-seek').value),85)
  f.screen.querySelector('.focus-music-toggle').click();await f.flush();f.api.close();await f.flush();await f.open();assert.equal(audio.paused,true);assert.equal(audio.plays,plays,'a paused track stays paused on reopening')
  f.api.toggleMusic();await f.flush();assert.equal(audio.paused,false);f.api.close();await f.flush();f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide'));await f.flush();assert.equal(audio.paused,true,'page exit also pauses audio after focus view has closed')
  await f.open();assert.equal(audio.paused,true);assert.equal(f.media.length,2);f.api.toggleMusic();await f.flush();f.api.close();await f.flush()
  f.app.unmount();assert.ok(f.media.every(item=>item.paused));assert.ok(f.media.every(item=>item.src===''));assert.equal(audio.ontimeupdate,null);assert.equal(audio.onloadedmetadata,null)
  assert.deepEqual(f.events,[],'music controls do not mutate the focus session')
 }finally{f.close()}
})

test('native fullscreen Escape and its close button both preserve user-started music',async()=>{
 const f=fixture({native:true});try{
  await f.open();f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('[data-settings-tab="sound"]').click();await f.flush();f.screen.querySelector('.focus-music-toggle').click();await f.flush()
  const audio=f.media[0];audio.currentTime=39;f.nativeExit();await f.flush();assert.equal(f.screen,null);assert.equal(audio.paused,false);assert.equal(audio.currentTime,39);assert.equal(f.exits,0)
  await f.open();f.screen.querySelector('.focus-exit').click();await f.flush();assert.equal(f.screen,null);assert.equal(audio.paused,false);assert.equal(audio.plays,1);assert.equal(f.media.length,1);assert.equal(f.exits,1);assert.deepEqual(f.events,[])
 }finally{f.close()}
})

test('music failures remain retryable and saved music preferences do not enable autoplay',async()=>{
 const f=fixture({rejectAudio:true,savedAppearance:{font:'mono',counter:'digital',background:'none',track:'piano',volume:.4}});try{
  await f.open();assert.equal(f.screen.getAttribute('data-counter'),'digital','an explicit saved counter choice is preserved');assert.equal(f.media.length,0)
  f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('.focus-settings-tabs button:nth-child(2)').click();await f.flush();f.screen.querySelector('.focus-music-toggle').click();await f.flush()
  assert.match(f.screen.querySelector('[role="status"]').textContent,/musicFailed/);assert.match(f.screen.querySelector('.focus-music-toggle').textContent,/playMusic/)
  assert.equal(f.media[0].volume,.4);assert.equal(f.media[0].paused,true);f.screen.querySelector('.focus-music-toggle').click();await f.flush();assert.equal(f.media[0].plays,2)
 }finally{f.close()}
})

test('selected audio shows duration, supports scrubbing before play and keeps a drag stable across time events',async()=>{
 const f=fixture();try{
  await f.open();f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('.focus-settings-tabs button:nth-child(2)').click();await f.flush()
  let slider=f.screen.querySelector('.focus-seek');assert.equal(f.screen.querySelectorAll('.focus-track-timeline').length,1);assert.ok(slider.closest('.is-selected'));assert.equal(slider.closest('button'),null)
  assert.equal(f.screen.querySelector('.focus-audio-times').textContent,'0:004:09');assert.equal(slider.getAttribute('aria-label'),'pomodoro.seekAudio')
  slider.value='127';slider.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush();assert.equal(f.media.length,0);assert.equal(f.screen.querySelector('.focus-audio-times span').textContent,'2:07')
  f.screen.querySelector('.focus-music-toggle').click();await f.flush();const media=f.media[0];media.readyState=1;media.duration=249;media.onloadedmetadata();await f.flush();assert.equal(media.currentTime,127)
  media.currentTime=130;media.ontimeupdate();await f.flush();assert.equal(Number(slider.value),130)
  slider.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true}));slider.value='180';slider.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush();assert.equal(media.currentTime,180)
  media.currentTime=181;media.ontimeupdate();await f.flush();assert.equal(Number(slider.value),180,'time updates do not move the thumb during a drag')
  slider.dispatchEvent(new f.dom.window.MouseEvent('pointerup',{bubbles:true}));await f.flush();assert.equal(Number(slider.value),181)
  f.screen.querySelector('.focus-music-toggle').click();await f.flush();slider.value='200';slider.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush();assert.equal(media.currentTime,200);assert.equal(media.paused,true);assert.equal(media.plays,1)
  f.screen.querySelector('[data-track="rain"]').click();await f.flush();slider=f.screen.querySelector('.focus-seek');assert.equal(Number(slider.value),0);assert.equal(f.media.length,1);assert.equal(media.src,'');assert.equal(f.screen.querySelector('.focus-audio-times').textContent,'0:000:45')
  assert.ok(f.screen.querySelector('.focus-media-credit').textContent.includes('Ylmir'));assert.ok(f.screen.querySelector('a[href="https://creativecommons.org/publicdomain/zero/1.0/"]'))
  f.screen.querySelector('.focus-music-toggle').click();await f.flush();assert.equal(f.media[1].src,'/focus/audio/rain.mp3');assert.equal(f.media[1].loop,true)
  f.screen.querySelector('[data-track="fireplace"]').click();await f.flush();assert.equal(f.media[1].paused,true);assert.equal(f.media[2].src,'/focus/audio/fireplace.mp3');assert.ok(f.screen.querySelector('.focus-media-credit').textContent.includes('PagDev'))
  f.api.close();await f.flush();assert.equal(f.media[2].paused,false);assert.equal(typeof f.media[2].ontimeupdate,'function');assert.equal(typeof f.media[2].onloadedmetadata,'function');assert.deepEqual(f.events,[])
 }finally{f.close()}
})

test('focus duration settings share the existing presets and apply without closing fullscreen or restarting the session',async()=>{
 const f=fixture({native:true});try{
  await f.open();f.props.running=true;f.props.canReset=true;f.props.time='24:58';await f.flush()
  f.screen.querySelector('.focus-appearance').click();await f.flush();assert.equal(f.screen.querySelectorAll('.focus-settings-tabs button').length,3)
  f.screen.querySelector('[data-settings-tab="duration"]').click();await f.flush()
  assert.equal(f.screen.querySelectorAll('[data-duration-preset]').length,4);assert.equal(f.screen.querySelectorAll('.focus-duration-fields input').length,3)
  assert.equal(f.screen.querySelector('.focus-backgrounds'),null);assert.equal(f.screen.querySelector('.focus-counter-styles'),null);assert.equal(f.screen.querySelector('.focus-duration-apply').disabled,true)
  f.screen.querySelector('[data-duration-preset="medium"]').click();await f.flush();assert.equal(f.configurations.length,0)
  assert.deepEqual([...f.screen.querySelectorAll('.focus-duration-fields input')].map(input=>input.value),['40','8','20'])
  const input=f.screen.querySelector('[data-duration-field="focus"]');input.value='45';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush()
  assert.match(f.screen.querySelector('.focus-duration-settings .focus-setting-hint').textContent,/durationRunningHint/)
  f.screen.querySelector('.focus-duration-apply').click();await f.flush();assert.deepEqual(f.configurations,[{focus:45,shortBreak:8,longBreak:20}])
  assert.equal(f.doc.fullscreenElement,f.screen);assert.equal(f.exits,0);assert.equal(f.screen.querySelector('.focus-time').textContent,'24:58');assert.deepEqual(f.events,[])
  assert.match(f.screen.querySelector('.focus-duration-apply').textContent,/durationApplied/);assert.equal(f.screen.querySelector('.focus-duration-apply').disabled,true)
  f.key('Escape');await f.flush();assert.ok(f.screen);assert.equal(f.screen.querySelector('.focus-appearance-panel'),null)
 }finally{f.close()}
})

test('duration inputs validate ranges and whole minutes, preserve unsaved edits and respect pending operations',async()=>{
 const f=fixture();try{
  await f.open();f.screen.querySelector('.focus-appearance').click();await f.flush();f.screen.querySelector('[data-settings-tab="sound"]').click();await f.flush();f.screen.querySelector('.focus-music-toggle').click();await f.flush()
  f.screen.querySelector('[data-settings-tab="duration"]').click();await f.flush()
  f.props.durations={focus:35,shortBreak:5,longBreak:15};await f.flush();assert.equal(f.screen.querySelector('[data-duration-field="focus"]').value,'35')
  async function enter(key,value){const input=f.screen.querySelector(`[data-duration-field="${key}"]`);input.value=value;input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.flush();return input}
  for(const value of ['91','12.5','']){const input=await enter('focus',value);assert.equal(input.getAttribute('aria-invalid'),'true');assert.ok(f.screen.querySelector('[role="alert"]'));assert.equal(f.screen.querySelector('.focus-duration-apply').disabled,true)}
  await enter('focus','30');f.props.durations={focus:40,shortBreak:5,longBreak:15};await f.flush();assert.equal(f.screen.querySelector('[data-duration-field="focus"]').value,'30','external updates preserve an unsaved edit')
  await enter('shortBreak','0');assert.equal(f.screen.querySelector('.focus-duration-apply').disabled,true);await enter('shortBreak','6')
  await enter('longBreak','46');assert.equal(f.screen.querySelector('.focus-duration-apply').disabled,true);await enter('longBreak','20')
  assert.equal(f.screen.querySelector('[role="alert"]'),null);f.props.busy=true;await f.flush();f.screen.querySelector('.focus-duration-apply').click();assert.equal(f.configurations.length,0)
  f.props.busy=false;await f.flush();f.screen.querySelector('.focus-duration-apply').click();await f.flush();assert.deepEqual(f.configurations,[{focus:30,shortBreak:6,longBreak:20}]);assert.equal(f.media[0].paused,false,'applying durations does not interrupt background sound')
 }finally{f.close()}
})

test('compact timer resizes proportionally from corners with min/max clamps and opposite-corner anchoring',async()=>{
 const f=fixture();let app
 try{
  f.app.unmount();pinia.setActivePinia(pinia.createPinia())
  const useTimer=pinia.defineStore('resize-ui',()=>{
   const time=vue.ref('25:00'),isRunning=vue.ref(false),durations=vue.ref({focus:25,shortBreak:5,longBreak:15}),modeKey=vue.ref('focus'),sessionSeconds=vue.ref(1500),canReset=vue.ref(false),remote=vue.ref(false),starting=vue.ref(false),clearing=vue.ref(false),error=vue.ref(''),completionSequence=vue.ref(0),currentTarget=vue.ref(null),progressPercentage=vue.ref(0)
   const nextMode=vue.computed(()=>'shortBreak')
   return {openPlanSettings(){},formattedTime:time,isRunning,durations,modeKey,sessionSeconds,canReset,remote,starting,clearing,error,errorMessageKey:'failure',completionSequence,currentTarget,progressPercentage,nextMode,init(){},shutdown(){},async toggleTimer(){},async resetTimer(){},async advanceMode(){},setMode(){},configure(){}}
  })
  f.deps['@/features/pomodoro/stores/pomodoro']={usePomodoroStore:useTimer,normalizeDurations:value=>value}
  f.deps['@/stores/ui']={useUIStore:()=>({addToast(){}})}
  f.deps['@/stores/focusRooms']={useFocusRoomsStore:()=>({dialogOpen:false})}
  f.deps['@/lib/navigationScroll']={workspaceHeaderHeight:56}
  f.deps['@/lib/utils']={isDialogBackdropDoubleClick:()=>false}
  f.deps['./PlanFocusSettings.vue']={default:{setup:()=>()=>null}}
  const Timer=f.compile('PomodoroTimer')
  app=f.renderer.createApp({setup:()=>()=>vue.h(Timer,{docked:false})})
  app.config.globalProperties.$t=key=>key
  app.mount(f.doc.querySelector('main'));await f.flush()
  const compact=f.doc.querySelector('[data-teleport="compact"]')
  const se=compact.querySelector('[data-pomodoro-resize="se"]')
  const nw=compact.querySelector('[data-pomodoro-resize="nw"]')
  assert.ok(se && nw)
  Object.defineProperty(f.doc.documentElement,'clientWidth',{configurable:true,value:1200})
  Object.defineProperty(f.dom.window,'innerHeight',{configurable:true,value:800})
  Object.defineProperties(compact,{
   offsetWidth:{get(){return parseFloat(compact.style.getPropertyValue('--panel-width'))||376}},
   offsetHeight:{get(){return Math.round(((parseFloat(compact.style.getPropertyValue('--panel-width'))||376)/376)*250)}},
   offsetLeft:{get(){return parseFloat(compact.style.getPropertyValue('--panel-x'))||400}},
   offsetTop:{get(){return parseFloat(compact.style.top)||200}},
  })
  const fire=(target,type,props={})=>{const event=new f.dom.window.Event(type,{bubbles:true,cancelable:true});Object.assign(event,{button:0,isPrimary:true,pointerId:1,clientX:0,clientY:0},props);target.dispatchEvent(event)}
  compact.getBoundingClientRect=()=>({left:compact.offsetLeft,top:compact.offsetTop,width:compact.offsetWidth,height:compact.offsetHeight})
  // Grow from bottom-right beyond max and verify 540px clamp and anchored top-left.
  fire(se,'pointerdown',{clientX:776,clientY:450})
  fire(se,'pointermove',{clientX:1100,clientY:450})
  fire(se,'pointerup',{clientX:1100,clientY:450})
  await f.flush()
  assert.equal(compact.style.getPropertyValue('--panel-width'),'540px')
  assert.equal(compact.style.getPropertyValue('--panel-x'),'400px')
  assert.equal(compact.style.top,'200px')
  // Shrink from top-left beyond min and verify 276px clamp and anchored bottom-right.
  const prevRight=compact.offsetLeft+compact.offsetWidth
  const prevBottom=compact.offsetTop+compact.offsetHeight
  fire(nw,'pointerdown',{clientX:compact.offsetLeft,clientY:compact.offsetTop})
  fire(nw,'pointermove',{clientX:compact.offsetLeft+400,clientY:compact.offsetTop})
  fire(nw,'pointerup',{clientX:compact.offsetLeft+400,clientY:compact.offsetTop})
  await f.flush()
  assert.equal(compact.style.getPropertyValue('--panel-width'),'276px')
  assert.equal(compact.offsetLeft+compact.offsetWidth,prevRight)
  assert.ok(Math.abs(compact.offsetTop+compact.offsetHeight-prevBottom)<=1)
  // Double-click resets custom width back to default.
  se.dispatchEvent(new f.dom.window.MouseEvent('dblclick',{bubbles:true,cancelable:true}))
  await f.flush()
  assert.equal(compact.style.getPropertyValue('--panel-width'),'')
 }finally{app?.unmount();f.close()}
})

test('legacy Android WebView opens touch timer menu without Popover API, clamps it and restores trigger on Back',async()=>{
 const f=fixture();let app
 try{
  f.app.unmount();pinia.setActivePinia(pinia.createPinia())
  f.doc.getElementById('app').setAttribute('data-mobile-app','')
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:320})
  Object.defineProperty(f.dom.window,'innerHeight',{configurable:true,value:480})
  const proto=f.dom.window.HTMLElement.prototype
  proto.showPopover=undefined;proto.hidePopover=undefined
  proto.getClientRects=function(){return [{}]}
  const useTimer=pinia.defineStore('legacy-mobile-timer',()=>{
   const formattedTime=vue.ref('25:00'),isRunning=vue.ref(false),durations=vue.ref({focus:25,shortBreak:5,longBreak:15}),modeKey=vue.ref('focus'),sessionSeconds=vue.ref(1500),canReset=vue.ref(false),remote=vue.ref(false),starting=vue.ref(false),clearing=vue.ref(false),error=vue.ref(''),completionSequence=vue.ref(0),currentTarget=vue.ref(null),progressPercentage=vue.ref(0)
   const nextMode=vue.computed(()=>'shortBreak')
   return {openPlanSettings(){},formattedTime,isRunning,durations,modeKey,sessionSeconds,canReset,remote,starting,clearing,error,errorMessageKey:'failure',completionSequence,currentTarget,progressPercentage,nextMode,init(){},shutdown(){},async toggleTimer(){},async resetTimer(){},async advanceMode(){},setMode(){},configure(){}}
  })
  f.deps['@/features/pomodoro/stores/pomodoro']={usePomodoroStore:useTimer,normalizeDurations:value=>value}
  f.deps['@/stores/ui']={useUIStore:()=>({addToast(){}})}
  f.deps['@/stores/focusRooms']={useFocusRoomsStore:()=>({dialogOpen:false})}
  f.deps['@/lib/navigationScroll']={workspaceHeaderHeight:56}
  f.deps['@/lib/utils']={isDialogBackdropDoubleClick:()=>false}
  f.deps['./PlanFocusSettings.vue']={default:{setup:()=>()=>null}}
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false}
  const Timer=f.compile('PomodoroTimer')
  app=f.renderer.createApp({setup:()=>()=>vue.h(Timer,{docked:false})});app.config.globalProperties.$t=key=>key
  app.mount(f.doc.querySelector('main'));await f.flush()
  const menu=f.doc.querySelector('#pomodoro-options'),trigger=f.doc.querySelector('.timer-options-trigger')
  assert.equal(menu.hasAttribute('popover'),false);assert.equal(menu.hidden,true)
  trigger.getBoundingClientRect=()=>({left:270,right:314,top:392,bottom:436})
  Object.defineProperty(menu,'offsetHeight',{configurable:true,value:230})
  const open=async()=>{trigger.click();await f.flush();assert.equal(menu.hidden,false);assert.ok(menu.classList.contains('is-fallback-open'));assert.equal(menu.dataset.mobilePopoverOpen,'true')}
  await open()
  assert.equal(trigger.getAttribute('aria-expanded'),'true')
  assert.ok(parseFloat(menu.style.left)>=8)
  assert.ok(parseFloat(menu.style.left)+parseFloat(menu.style.width)<=312)
  assert.ok(parseFloat(menu.style.top)>=8)
  assert.ok(parseFloat(menu.style.top)+230<=472)
  const back=new f.dom.window.Event('pomodolist:mobile-popover-back',{cancelable:true});menu.dispatchEvent(back);await f.flush()
  assert.equal(back.defaultPrevented,true);assert.equal(menu.hidden,true);assert.equal(trigger.getAttribute('aria-expanded'),'false')
  assert.equal(f.doc.activeElement,trigger)
  await open();f.doc.getElementById('origin').dispatchEvent(new f.dom.window.Event('pointerdown',{bubbles:true}));await f.flush();assert.equal(menu.hidden,true)
  await open();const button=Array.from(menu.querySelectorAll('button')).find(button=>button.textContent.includes('pomodoro.timerSettings'));assert.ok(button);button.click();await f.flush()
  assert.equal(menu.hidden,true);assert.equal(f.doc.querySelector('.pomodoro-dialog').open,true)
 }finally{app?.unmount();f.close()}
})
