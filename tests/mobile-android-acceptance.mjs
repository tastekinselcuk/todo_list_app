// Actual installed debug APK acceptance on an isolated official Android AVD.
// No production credentials, native bridge stubbing, release instrumentation or
// external service. The WebView's debug-only CDP Fetch domain supplies fake data;
// ADB performs real screen touches, system keyboard input and hardware Back.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const host='mobile-fixture.invalid'
const base='https://'+host
const app='app.pomodolist.mobile'
const adbSerial=process.env.ANDROID_SERIAL
const dump='/sdcard/pomodolist-native-acceptance.xml'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const adb=(...args)=>execFileSync('adb',['-s',adbSerial,...args],{encoding:'utf8',timeout:30000,maxBuffer:5*1024*1024}).trim()
assert.match(adbSerial||'',/^emulator-\d+$/,'Emulator-only fixture; never run against a real phone')
assert.equal(process.env.VITE_SUPABASE_URL,base,'Refuse a build using any non-fixture backend')
assert.equal(process.env.VITE_SUPABASE_ANON_KEY,'mobile-build-fixture-only','Explicit synthetic credential marker required')
const assetCount=Number(execFileSync('grep',['-rlF',base,'dist-mobile/assets'],{encoding:'utf8'}).trim().split('\n').filter(Boolean).length)
assert.ok(assetCount,'Fixture address missing from native bundle')
assert.match(adb('shell','getprop','ro.kernel.qemu'),/^1$/,'Refuse any non-emulator device')
assert.match(adb('shell','pm','path',app),/^package:/,'Install the real debug APK before acceptance')
assert.match(adb('shell','dumpsys','package',app),/DEBUGGABLE/,'Refuse release/non-debug APK instrumentation')
const userId='10000000-0000-4000-8000-000000000001'
const peerId='20000000-0000-4000-8000-000000000002'
const workspaceId='30000000-0000-4000-8000-000000000003'
const conversationId='40000000-0000-4000-8000-000000000004'
const stamp='2026-12-31T20:00:00Z'
const user={id:userId,aud:'authenticated',role:'authenticated',email:'smoke@example.invalid',email_confirmed_at:stamp,confirmed_at:stamp,created_at:stamp,updated_at:stamp,app_metadata:{provider:'email',providers:['email']},user_metadata:{display_name:'Synthetic QA'},identities:[],factors:[]}
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
const exp=Math.floor(Date.now()/1000)+3600
const jwt=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:userId,aud:'authenticated',role:'authenticated',aal:'aal1',exp,session_id:'50000000-0000-4000-8000-000000000005'})+'.syntheticsignature'
const session={access_token:jwt,token_type:'bearer',expires_in:3600,expires_at:exp,refresh_token:'synthetic-refresh-token',user}
const modules=['plans','tasks','detailed','secure','code','pomodoro','learning','flashcards','workout','periodic','activities','finance']
const profile={id:userId,username:'synthetic.qa',username_is_custom:true,display_name:'Synthetic QA',bio:'Native test fixture'}
const peer={id:peerId,username:'synthetic.peer',display_name:'Synthetic Peer',bio:'Fixture profile'}
const conv={id:conversationId,kind:'dm',title:'Synthetic Peer',peer_user_id:peerId,peer_username:'synthetic.peer',peer_display_name:'Synthetic Peer',unread_count:0,message_count:0,can_send_message:true,created_at:stamp}
const planEntries=[{id:'60000000-0000-4000-8000-000000000006',title:'Synthetic planning item',notes:'Example QA entry',period:'timeless',period_date:'1970-01-01',completed:false,created_at:stamp,version:1,history:[],source:'plans',can_write:true,focus:null}]
const workPage={items:[],cursor:null,has_more:false,total:0,counts:{todo:0,doing:0,done:0}}
const rooms={rooms:[{title:'Synthetic Study Room',category:'study',description:'Synthetic listener-first room for native interface QA',mode:'listen',code:'QATEST',hostName:'Synthetic Peer',hostOnline:true,participantCount:3,speakerCount:1,speakerNames:['Synthetic Peer'],previewParticipants:[{name:'Synthetic Peer',role:'host'}]}]}
const rpcMap={plan_entries_load:planEntries,work_load:{projects:[],collaborators:[],teams:[],tasks:workPage},work_calendar:{blocks:[],deadlines:[]},focus_context:{version:1,active:null,closed:[]},save_user_preferences:{},ensure_default_workspace:workspaceId,sharing_context:[],get_my_profile:profile,list_chat_conversations:[conv],list_chat_history_page:[],list_my_invitations:{incoming:[],outgoing:[]},list_my_connections:[],list_notifications:[],list_my_focus_rooms:[],get_public_profile:peer,get_public_profile_by_username:peer,list_chat_custom_lists:[],vault_acknowledged:false}
const calls=[], unexpected=[], assertions=[], failedChecks=[], exceptionMessages=[]
let signupRequest=null
function fixture(req){
  const url=new URL(req.url), path=url.pathname, method=req.method
  if(url.protocol!=='https:'||url.hostname!==host||url.port)return null
  calls.push(method+' '+path)
  if(method==='OPTIONS')return [204,null]
  let body={}
  try{body=JSON.parse(req.postData||'{}')}catch{}
  if(path==='/auth/v1/settings')return [200,{external:{}}]
  if(path==='/auth/v1/signup'&&method==='POST'){
    // Validate only fixture values and redirect origin. Never print the credentials/body.
    assert.equal(body.email,'smoke@example.invalid')
    assert.equal(body.password,'synthetic-password')
    signupRequest={redirect:url.searchParams.get('redirect_to')||body.redirect_to||null}
    return [200,{...user,email_confirmed_at:null,confirmed_at:null,confirmation_sent_at:stamp}]
  }
  if(path==='/auth/v1/token'&&method==='POST'){
    if(url.searchParams.get('grant_type')==='password'){
      assert.equal(body.email,'smoke@example.invalid');assert.equal(body.password,'synthetic-password')
    }
    return [200,session]
  }
  if(path==='/auth/v1/user')return [200,user]
  if(path==='/auth/v1/logout')return [204,null]
  if(path==='/rest/v1/user_preferences')return [200,[{preferences:{language:'en',theme:'light',themePalette:'classic',pomodoroPlacement:'card',pomodoroDurations:{focus:25,shortBreak:5,longBreak:15}}}]]
  if(path==='/rest/v1/workspaces')return [200,[{id:workspaceId,user_id:userId,name:'Synthetic Workspace',active_modules:modules,archived_at:null,is_default:true,created_at:stamp}]]
  if(path.startsWith('/rest/v1/rpc/')){
    const name=path.split('/').pop()
    if(Object.hasOwn(rpcMap,name))return [200,rpcMap[name]]
    if(/^(list_|get_|visible_|search_|read_)/.test(name))return [200,[]]
    if(/^(mark_|heartbeat_|drop_|ensure_)/.test(name))return [200,true]
    return [400,{message:'Unsupported synthetic fixture RPC',code:'QA_UNSUPPORTED'}]
  }
  if(path==='/functions/v1/voice-rooms'&&body.action==='list')return [200,rooms]
  if(path.startsWith('/rest/v1/')&&['GET','HEAD'].includes(method))return [200,[]]
  return [403,{message:'Request intentionally blocked by synthetic fixture',code:'QA_BLOCKED'}]
}
let ws,port,sequence=0,localOrigin=null
const pending=new Map()
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++sequence
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timed out: '+method))},15000)
    pending.set(id,{resolve,reject,timer})
    ws.send(JSON.stringify({id,method,params}))
  })
}
async function onPaused(event){
  const {requestId,request}=event
  try{
    const u=new URL(request.url)
    if(u.origin===localOrigin){await send('Fetch.continueRequest',{requestId});return}
    const response=fixture(request)
    if(!response){unexpected.push(u.origin);await send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});return}
    const [status,data]=response
    const headers={'access-control-allow-origin':localOrigin,'access-control-allow-headers':'authorization,apikey,content-type,x-client-info,x-supabase-api-version,range,prefer,accept-profile,content-profile','access-control-allow-methods':'GET,POST,OPTIONS,PATCH,DELETE','content-type':'application/json','content-range':'0-0/1'}
    await send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:Object.entries(headers).map(([name,value])=>({name,value})),body:status===204?'':Buffer.from(JSON.stringify(data)).toString('base64')})
  }catch(error){
    exceptionMessages.push('Synthetic interception failed: '+String(error?.message||error).slice(0,200))
    try{await send('Fetch.failRequest',{requestId,errorReason:'Failed'})}catch{}
  }
}
async function evaluate(expression){
  const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
  if(r.exceptionDetails)throw new Error('WebView evaluation failed')
  return r.result.value
}
async function wait(name,operation,timeout=20000){
  const end=Date.now()+timeout
  while(Date.now()<end){
    try{const value=await operation();if(value)return value}catch{}
    await sleep(300)
  }
  throw new Error('Timed out: '+name)
}
const sel=selector=>JSON.stringify(selector)
function check(name,value){assert.ok(value,name);assertions.push(name);console.log('PASS',name)}
async function rectOf(selector){
  return evaluate(`(()=>{const e=document.querySelector(${sel(selector)});if(!e||e.disabled||e.getClientRects().length===0)return null;const r=e.getBoundingClientRect();const v=window.visualViewport;const w=v?.width||innerWidth,h=v?.height||innerHeight;const x=r.left+r.width/2,y=r.top+r.height/2;if(x<0||y<0||x>w||y>h)return null;return {x,y,width:w,height:h,dpr:devicePixelRatio}})()`)
}
function nativeNodes(){
  adb('shell','uiautomator','dump',dump)
  return [...adb('shell','cat',dump).matchAll(/<node\b[^>]*>/g)].map(x=>x[0])
}
function bounds(node){
  const match=node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  return match?match.slice(1).map(Number):null
}
function webViewBounds(){
  const result=bounds(nativeNodes().find(x=>x.includes('class="android.webkit.WebView"')))
  if(!result)throw new Error('Native UIAutomator WebView bounds not available')
  return result
}
async function tapNativeRecoveryLabel(){
  const node=nativeNodes().find(x=>/(?:text|content-desc)="(?:Forgot your password\?|Şifreni mi unuttun[^"]*|Şifremi unuttum[^"]*)"/i.test(x)&&!x.includes('enabled="false"'))
  const coords=bounds(node)
  if(!coords)throw new Error('Forgot-password accessibility node unavailable')
  const [l,t,r,b]=coords
  assert.ok(r>l&&b>t,'Forgot-password node has no visible tap target')
  console.log('Native recovery accessibility tap bounds',coords)
  adb('shell','input','tap',String(Math.round((l+r)/2)),String(Math.round((t+b)/2)))
  await sleep(350)
}
async function tap(selector){
  let rect=await rectOf(selector)
  // Reach below/above-fold inputs with real native scrolling, not a scripted click.
  for(let i=0;!rect&&i<4;i++){
    const position=await evaluate(`(()=>{const e=document.querySelector(${sel(selector)});if(!e||e.disabled||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {y:r.top+r.height/2,h:window.visualViewport?.height||innerHeight}})()`)
    if(position&&(position.y<0||position.y>position.h)){
      const [l,t,r,b]=webViewBounds(),x=Math.round((l+r)/2),a=Math.round(t+(b-t)*.7),z=Math.round(t+(b-t)*.3)
      adb('shell','input','swipe',String(x),String(position.y<0?z:a),String(x),String(position.y<0?a:z),'400')
    }
    await sleep(350);rect=await rectOf(selector)
  }
  rect=rect||await wait('touchable '+selector,()=>rectOf(selector))
  const [left,top,right,bottom]=webViewBounds()
  // UIAutomator takes about a second. Re-measure after the dump to avoid
  // injecting a stale center when signup status or layout just changed.
  rect=await wait('stable touchable '+selector,()=>rectOf(selector))
  const hits=await evaluate(`(()=>{const e=document.querySelector(${sel(selector)});const r=e?.getBoundingClientRect();const hit=r?document.elementFromPoint(r.left+r.width/2,r.top+r.height/2):null;return !!(e&&hit&&e.contains(hit))})()`)
  check('actual touch target is exposed: '+selector,hits)
  const sx=(right-left)/rect.width,sy=(bottom-top)/rect.height
  assert.ok(Math.abs(sx-rect.dpr)<.8&&Math.abs(sy-rect.dpr)<.8,'Viewport and native WebView bounds mismatch')
  adb('shell','input','tap',String(Math.round(left+rect.x*sx)),String(Math.round(top+rect.y*sy)))
  await sleep(250)
}
async function visible(selector){
  return evaluate(`(()=>{const e=document.querySelector(${sel(selector)});if(!e||!e.getClientRects().length)return false;const r=e.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth})()`)
}
const viewport=()=>evaluate('window.visualViewport?.height||window.innerHeight')
async function keyboardSnapshot(){
  const state=await evaluate('({viewport:window.visualViewport?.height||innerHeight,inner:innerHeight,nativeKeyboard:document.documentElement.dataset.mobileKeyboard||null})')
  const dump=adb('shell','dumpsys','input_method')
  // IMMS mInputShown is a requested/served state and can lag real window
  // visibility. Use current WindowManager IME InsetsSource and window state
  // when present, and record both instead of assuming either proves dismissal.
  const current=dump.split('\n').find(line=>/^\s*mInputShown\s*=\s*(?:true|false)\b/i.test(line))
    ||dump.split('\n').find(line=>/^\s*mIsInputViewShown\s*=\s*(?:true|false)\b/i.test(line))
  const match=current?.match(/=\s*(true|false)/i)
  const displays=adb('shell','dumpsys','window','displays')
  const insetLines=displays.split('\n').filter(line=>/InsetsSource/i.test(line)&&/\b(?:type|mType)\s*=\s*(?:ITYPE_)?ime\b/i.test(line)&&/\b(?:visible|mVisible)\s*=\s*(true|false)/i.test(line))
  const visibility=insetLines.map(line=>line.match(/\b(?:visible|mVisible)\s*=\s*(true|false)/i)[1].toLowerCase()==='true')
  const insetsIme=visibility.length?visibility.some(Boolean):null
  const windows=adb('shell','dumpsys','window','windows')
  const imeWindow=windows.split(/(?=^\s*Window #\d+ Window\{)/m).find(block=>/^\s*Window #\d+ Window\{[^\n]*\bInputMethod(?:\}|[: ])[^\n]*$/im.test(block.trimStart().split('\n')[0]||''))
  const windowLines=imeWindow?.split('\n').filter(line=>/mHasSurface\s*=|\bisVisible\s*=|\bisOnScreen\s*=|mViewVisibility\s*=|mPolicyVisibility\s*=/.test(line)).slice(0,8)||[]
  const windowVisibility=windowLines.join(' ').match(/\bisVisible\s*=\s*(true|false)/i)||windowLines.join(' ').match(/\bisOnScreen\s*=\s*(true|false)/i)
  const windowIme=windowVisibility?windowVisibility[1].toLowerCase()==='true':null
  return {...state,osIme:match?match[1].toLowerCase()==='true':null,insetsIme,windowIme,insetLines:insetLines.slice(0,3).map(line=>line.trim().slice(0,200)),windowLines:windowLines.map(line=>line.trim().slice(0,180))}
}
async function captureDiagnostic(name,states){
  console.log('Native diagnostic',name,JSON.stringify(states))
  try{
    adb('shell','uiautomator','dump',dump)
    const xml=adb('shell','cat',dump)
    writeFileSync('/tmp/pomodolist-native-'+name+'.xml',xml)
    // Show only element classes and bounds (no field values or request data).
    const nodes=[...xml.matchAll(/<node\b[^>]*>/g)].filter(x=>/android.webkit.WebView|android.widget.EditText|com.android.inputmethod/.test(x[0])).slice(0,12)
    console.log('Native UI bounds',nodes.map(x=>[x[0].match(/class="([^"]+)"/)?.[1],x[0].match(/bounds="([^"]+)"/)?.[1]]))
    const png=execFileSync('adb',['-s',adbSerial,'exec-out','screencap','-p'],{timeout:15000,maxBuffer:10*1024*1024})
    writeFileSync('/tmp/pomodolist-native-'+name+'.png',png)
    console.log('Synthetic screenshot captured',png.length,'bytes SHA256',createHash('sha256').update(png).digest('hex'))
  }catch(error){console.log('Native diagnostic capture unavailable',String(error?.message||error).slice(0,120))}
}
async function back(){adb('shell','input','keyevent','4');await sleep(350)}
async function field(selector,value,checkKeyboard=false){
  const initial=checkKeyboard?await keyboardSnapshot():null
  await tap(selector)
  let opened=null
  if(checkKeyboard){
    try{
      opened=await wait('system keyboard',async()=>{
        const state=await keyboardSnapshot()
        return state.insetsIme===true||state.windowIme===true||state.osIme===true||state.nativeKeyboard==='open'&&state.viewport<initial.viewport-40?state:null
      },10000)
      check('real Android keyboard opens',opened)
    }catch(error){
      failedChecks.push('system keyboard did not demonstrably open')
      opened=await keyboardSnapshot()
      await captureDiagnostic('keyboard-opening',{initial,opened})
    }
  }
  // ADB text is synthetic only; no production password or token ever enters the harness.
  adb('shell','input','text',value)
  const retained=()=>evaluate(`document.querySelector(${sel(selector)})?.value===${JSON.stringify(value)}`)
  await wait('field receives native input '+selector,retained)
  await back()
  if(checkKeyboard){
    const observedShrink=opened.viewport<initial.viewport-40
    let latest=null
    try{
      const closed=await wait('keyboard dismissed',async()=>{
        latest=await keyboardSnapshot()
        // When the keyboard actually resized the viewport, require restoration.
        // If the OS flag is unavailable, both native flag and viewport are required.
        const recovered=!observedShrink||latest.viewport>=initial.viewport-60
        const visualIme=latest.insetsIme===true||latest.windowIme===true?true:latest.insetsIme===false||latest.windowIme===false?false:null
        const currentImeGone=visualIme===false||(visualIme===null&&(latest.osIme===false||latest.osIme===null&&latest.nativeKeyboard!=='open'&&recovered))
        return currentImeGone&&recovered&&latest.nativeKeyboard!=='open'?latest:null
      },18000)
      console.log('Native keyboard states',JSON.stringify({initial,opened,closed}))
      check('Android Back closes keyboard and restores form viewport',closed)
      check('hardware Back preserves entered signup email',await retained())
    }catch(error){
      failedChecks.push('hardware Back did not demonstrably dismiss keyboard and restore viewport')
      await captureDiagnostic('keyboard-dismissal',{initial,opened,latest})
      // Preserve independent signup/profile/navigation evidence. If Android's
      // actual current IME window is still visibly open, make one more real
      // hardware Back attempt; never manufacture a passing keyboard assertion.
      if(latest?.insetsIme===true||latest?.windowIme===true){await back()}
      check('signup form and entered email survive keyboard diagnostic',await retained())
    }
  }
}
async function swipeProfile(direction){
  const rect=await wait('profile sheet handle',()=>rectOf('#mobile-account-sheet [data-sheet-grip],#mobile-account-sheet .mobile-sheet-handle'))
  const [left,top,right,bottom]=webViewBounds()
  const x=Math.round(left+rect.x*(right-left)/rect.width)
  const y=Math.round(top+rect.y*(bottom-top)/rect.height)
  const proposed=Math.round(y+(direction==='up'?-1:1)*(bottom-top)*.48)
  const end=Math.max(top+30,Math.min(bottom-30,proposed))
  assert.ok(Math.abs(y-end)>100,'Profile swipe distance too short')
  adb('shell','input','swipe',String(x),String(y),String(x),String(end),'450')
  await sleep(400)
}
try{
  // PID and debug socket belong to the already installed, launched APK.
  const pid=await wait('native process',()=>{try{return adb('shell','pidof',app).split(/\s+/)[0]}catch{return null}})
  port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
  assert.match(port,/^\d+$/,'ADB WebView debug port')
  const target=await wait('debug WebView target',async()=>{
    const list=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
    return list.find(x=>x.type==='page'&&x.webSocketDebuggerUrl&&/^https?:\/\/localhost(?:\/|$)/.test(x.url))
  })
  localOrigin=new URL(target.url).origin
  const debuggerURL=new URL(target.webSocketDebuggerUrl)
  debuggerURL.hostname='127.0.0.1'
  debuggerURL.port=port
  ws=new WebSocket(debuggerURL.href)
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})})
  ws.addEventListener('message',e=>{
    const message=JSON.parse(e.data)
    if(message.id){const p=pending.get(message.id);if(p){clearTimeout(p.timer);pending.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result||{})}return}
    if(message.method==='Fetch.requestPaused')void onPaused(message.params)
    if(message.method==='Runtime.exceptionThrown')exceptionMessages.push(String(message.params?.exceptionDetails?.exception?.description||message.params?.exceptionDetails?.text||'WebView exception').slice(0,200))
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]})
  await send('Page.reload',{ignoreCache:true})
  check('actual native APK login form opens',await wait('login fields',()=>visible('#email')))
  const signup='.auth-tabs button:nth-child(2)'
  check('email registration is enabled even with native-link feature disabled',await evaluate(`document.querySelector(${sel(signup)})?.disabled===false`))
  await tap(signup)
  check('email registration shows confirmation password',await wait('signup confirmation input',()=>visible('#confirmPassword')))
  await field('#email','smoke@example.invalid',true)
  await field('#password','synthetic-password')
  await field('#confirmPassword','synthetic-password')
  // The signup submit must be directly reachable without JavaScript clicking.
  await tap('.auth-card .auth-submit')
  check('synthetic signup request sent (no production account)',await wait('signup endpoint',()=>signupRequest))
  assert.ok(signupRequest.redirect,'Signup must send a trusted confirmation destination')
  const destination=new URL(signupRequest.redirect)
  check('signup confirmation uses trusted HTTPS origin',destination.origin==='https://pomodolist.netlify.app'&&destination.pathname==='/'&&!destination.username&&!destination.password&&!destination.hash&&Array.from(destination.searchParams.keys()).every(key=>key==='sb_flow_id'))
  check('signup confirmation UI returns to login',await wait('signup success feedback',()=>evaluate('!document.querySelector("#confirmPassword")&&!!document.querySelector(".auth-message[role=status]")')))
  check('signup cleared password and retained synthetic email',await evaluate('document.querySelector("#password").value===""&&document.querySelector("#email").value==="smoke@example.invalid"'))
  // Recovery is independent of the actual signup and authenticated UI tests.
  // Observe trusted clicks and the real native accessibility node, never script-click.
  await evaluate(`(()=>{window.__nativeQaRecoveryClicks=[];document.addEventListener('click',e=>{const t=e.target;window.__nativeQaRecoveryClicks.push({trusted:e.isTrusted,tag:t?.tagName,cls:typeof t?.className==='string'?t.className.slice(0,100):'',x:e.clientX,y:e.clientY})},true);return true})()`)
  const recoveryOpen=()=>evaluate('document.querySelector(".auth-reset")?.open&&Boolean(document.querySelector(".auth-reset .auth-submit")?.innerText.match(/Open web app|Web uygulamasını aç/i))')
  let recoveryPassed=false
  try{
    await tap('.auth-card .auth-forgot')
    try{await wait('recovery dialog',recoveryOpen,5000)}catch{
      await tapNativeRecoveryLabel()
      await wait('recovery dialog after native accessibility tap',recoveryOpen,7000)
    }
    check('password recovery opens web-handoff dialog without opening live website',await recoveryOpen())
    recoveryPassed=true
  }catch(error){
    failedChecks.push('password recovery handoff dialog did not demonstrably open')
    const diagnostic=await evaluate(`(()=>{const e=document.querySelector('.auth-forgot'),d=document.querySelector('.auth-reset'),r=e?.getBoundingClientRect();return {forgotDisabled:e?.disabled,forgotBounds:r?{x:r.x,y:r.y,w:r.width,h:r.height}:null,dialogOpen:d?.open,dialogText:d?.innerText?.slice(0,300),clicks:window.__nativeQaRecoveryClicks?.slice(-6)}})()`)
    await captureDiagnostic('recovery-dialog',diagnostic)
  }
  if(await evaluate('Boolean(document.querySelector(".auth-reset")?.open)')){
    await back()
    try{check('hardware Back dismisses password recovery',await wait('recovery closed',()=>evaluate('!document.querySelector(".auth-reset")?.open'),5000))}catch{failedChecks.push('hardware Back did not dismiss recovery dialog')}
  }
  check('login form remains visible after independent recovery check',await visible('#password'))
  await field('#password','synthetic-password')
  await tap('.auth-card .auth-submit')
  check('synthetic login renders authenticated app',await wait('mobile workspace',()=>visible('[data-mobile-app]'),30000))
  check('native bottom navigation contains four labeled tabs',await evaluate('Array.from(document.querySelectorAll("[data-mobile-navigation] button")).length===4&&Array.from(document.querySelectorAll("[data-mobile-navigation] button")).every(e=>e.innerText.trim())'))
  check('synthetic plan entry visible',await wait('plan fixture',()=>evaluate('document.body.innerText.includes("Synthetic planning item")')))
  await tap('.mobile-account-trigger')
  check('profile sheet opens',await wait('profile dialog',()=>evaluate('document.getElementById("mobile-account-sheet")?.open')))
  await swipeProfile('up')
  check('profile sheet expands to at least 90% viewport via real swipe',await wait('expanded profile sheet',()=>evaluate('(()=>{const e=document.getElementById("mobile-account-sheet");return e?.open&&e.dataset.sheetState==="expanded"&&e.getBoundingClientRect().height>=innerHeight*.9})()')))
  check('expanded sheet exposes profile settings and logout actions within screen',await evaluate('(()=>{const actions=[...document.querySelectorAll("#mobile-account-sheet .mobile-module")];return actions.length>=3&&actions.every(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})})()'))
  await swipeProfile('down')
  check('downward native swipe collapses profile sheet',await wait('profile compact after swipe',()=>evaluate('document.getElementById("mobile-account-sheet")?.open&&document.getElementById("mobile-account-sheet")?.dataset.sheetState==="compact"')))
  await swipeProfile('up')
  check('profile expands again after collapse',await wait('profile expanded again',()=>evaluate('document.getElementById("mobile-account-sheet")?.dataset.sheetState==="expanded"')))
  await back()
  check('hardware Back collapses expanded profile sheet',await wait('profile collapsed',()=>evaluate('document.getElementById("mobile-account-sheet")?.open&&document.getElementById("mobile-account-sheet")?.dataset.sheetState==="compact"')))
  await back()
  check('second hardware Back dismisses profile sheet',await wait('profile closed',()=>evaluate('!document.getElementById("mobile-account-sheet")?.open')))
  await tap('[data-mobile-navigation] button:nth-child(1)')
  check('modules sheet opens',await wait('catalog',()=>evaluate('document.getElementById("mobile-module-sheet")?.open')))
  check('module catalog contains actual modules',await evaluate('document.querySelectorAll("#mobile-module-sheet .mobile-module").length>=10'))
  await back()
  check('hardware Back dismisses modules sheet',await wait('catalog closed',()=>evaluate('!document.getElementById("mobile-module-sheet")?.open')))
  await tap('[data-mobile-navigation] button:nth-child(1)')
  await tap('#mobile-module-sheet .mobile-module')
  check('module selection opens actual plan content',await wait('plan content',()=>evaluate('!document.getElementById("mobile-module-sheet")?.open&&document.body.innerText.includes("Synthetic planning item")')))
  for(const [index,label] of [[2,'Calendar'],[3,'Messages'],[4,'Voice rooms']]){
    await tap('[data-mobile-navigation] button:nth-child('+index+')')
    check(label+' selected through native touch',await wait(label+' active',()=>evaluate('document.querySelector("[data-mobile-navigation] button:nth-child('+index+')")?.getAttribute("aria-current")==="page"')))
  }
  check('synthetic voice lobby room visible (no live join)',await wait('voice room fixture',()=>evaluate('document.body.innerText.includes("Synthetic Study Room")')))
  assert.deepEqual(unexpected,[],'No non-fixture external requests permitted')
  assert.deepEqual(exceptionMessages,[],'No uncaught WebView exceptions')
  console.log('NATIVE ACCEPTANCE CHECKS',JSON.stringify({passed:assertions.length,failed:failedChecks,syntheticRoutes:[...new Set(calls)].sort()}))
  assert.deepEqual(failedChecks,[],'Independent native acceptance failure(s)')
  console.log('NATIVE ACCEPTANCE PASSED',JSON.stringify({assertions:assertions.length,syntheticRoutes:[...new Set(calls)].sort()}))
}catch(error){
  console.error('NATIVE ACCEPTANCE FAILED',String(error?.message||error).slice(0,300))
  // Output only synthetic UI and route names; never include tokens/request bodies.
  console.log('completed checks',JSON.stringify(assertions))
  console.log('independent failed checks',JSON.stringify(failedChecks))
  console.log('fixture paths',JSON.stringify([...new Set(calls)].sort()))
  if(ws?.readyState===WebSocket.OPEN)try{console.log('fixture UI',String(await evaluate('document.body.innerText')).slice(0,1800))}catch{}
  process.exitCode=1
}finally{
  if(ws?.readyState===WebSocket.OPEN)ws.close()
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('CDP disconnected'))}
  pending.clear()
  if(port)try{adb('forward','--remove','tcp:'+port)}catch{}
  // Remove synthetic local data from the isolated emulator.
  try{adb('shell','pm','clear',app)}catch{}
}
