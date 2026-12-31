from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
import os, threading, time, json, base64, traceback, argparse, sys
from pathlib import Path

# Build with VITE_SUPABASE_URL=https://synthetic.invalid and a dummy anon key.
# This test never uses real accounts/data; all external traffic is intercepted.
parser=argparse.ArgumentParser(description="Synthetic-data local mobile browser smoke")
parser.add_argument("--dist",required=True,help="Isolated Vite build with synthetic.invalid backend")
parser.add_argument("--chromium",required=True,help="Path to a locally installed Chromium or headless shell")
parser.add_argument("--screenshots",required=True,help="Directory for synthetic-only QA screenshots")
parser.add_argument("--locale",choices=["en","tr"],default="en")
parser.add_argument("--theme",choices=["classic","graphite"],default="classic")
parser.add_argument("--mode",choices=["light","dark"],default="light")
args=parser.parse_args()
dist=Path(args.dist).resolve(); screenshots=Path(args.screenshots).resolve(); screenshots.mkdir(parents=True,exist_ok=True)
if not (dist/"index.html").is_file() or not any(b"https://synthetic.invalid" in f.read_bytes() for f in (dist/"assets").glob("*.js")):
    sys.exit("Refusing a build without its synthetic backend marker; rebuild with explicit test env.")
user_id='10000000-0000-4000-8000-000000000001'
peer_id='20000000-0000-4000-8000-000000000002'
workspace_id='30000000-0000-4000-8000-000000000003'
conversation_id='40000000-0000-4000-8000-000000000004'
stamp='2026-12-31T20:00:00Z'
user={'id':user_id,'aud':'authenticated','role':'authenticated','email':'smoke@example.invalid','email_confirmed_at':stamp,'confirmed_at':stamp,'created_at':stamp,'updated_at':stamp,'app_metadata':{'provider':'email','providers':['email']},'user_metadata':{'display_name':'Synthetic QA'},'identities':[],'factors':[]}
def b64(o):return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
jwt=b64({'alg':'HS256','typ':'JWT'})+'.'+b64({'sub':user_id,'aud':'authenticated','role':'authenticated','aal':'aal1','exp':int(time.time()+3600),'session_id':'50000000-0000-4000-8000-000000000005'})+'.syntheticsignature'
session={'access_token':jwt,'token_type':'bearer','expires_in':3600,'expires_at':int(time.time()+3600),'refresh_token':'synthetic-refresh-token','user':user}
modules=['plans','tasks','detailed','secure','code','pomodoro','learning','flashcards','workout','periodic','activities','finance']
profile={'id':user_id,'username':'synthetic.qa','username_is_custom':True,'display_name':'Synthetic QA','bio':'Browser test fixture'}
peer={'id':peer_id,'username':'synthetic.peer','display_name':'Synthetic Peer','bio':'Fixture profile'}
conv={'id':conversation_id,'kind':'dm','title':'Synthetic Peer','peer_user_id':peer_id,'peer_username':'synthetic.peer','peer_display_name':'Synthetic Peer','unread_count':0,'message_count':0,'can_send_message':True,'created_at':stamp}
plan_entries=[{'id':'60000000-0000-4000-8000-000000000006','title':'Synthetic planning item','notes':'Example QA entry','period':'timeless','period_date':'1970-01-01','completed':False,'created_at':stamp,'version':1,'history':[],'source':'plans','can_write':True,'focus':None}]
work_page={'items':[],'cursor':None,'has_more':False,'total':0,'counts':{'todo':0,'doing':0,'done':0}}
rooms={'rooms':[{'title':'Synthetic Study Room','category':'study','description':'A synthetic listener-first room for interface QA','mode':'listen','code':'QATEST','hostName':'Synthetic Peer','hostOnline':True,'participantCount':3,'speakerCount':1,'speakerNames':['Synthetic Peer'],'previewParticipants':[{'name':'Synthetic Peer','role':'host'}]}]}
rpc_map={'plan_entries_load':plan_entries,'work_load':{'projects':[],'collaborators':[],'teams':[],'tasks':work_page},'work_calendar':{'blocks':[],'deadlines':[]},'focus_context':{'version':1,'active':None,'closed':[]},'save_user_preferences':{},'ensure_default_workspace':workspace_id,'sharing_context':[],'get_my_profile':profile,'list_chat_conversations':[conv],'list_chat_history_page':[],'list_my_invitations':{'incoming':[],'outgoing':[]},'list_my_connections':[],'list_notifications':[],'list_my_focus_rooms':[],'get_public_profile':peer,'get_public_profile_by_username':peer,'list_chat_custom_lists':[],'vault_acknowledged':False}
calls=[]; blocked=[]; errors=[]; steps=[]; failed=False
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(dist),**kw)
 def log_message(self,*a):pass
 def do_GET(self):
  if urlparse(self.path).path not in ('/',) and not os.path.exists(self.translate_path(self.path)):self.path='/index.html'
  super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
def route(r):
 req=r.request;url=urlparse(req.url)
 if req.url.startswith(origin+'/'):return r.continue_()
 if url.hostname!='synthetic.invalid':
  blocked.append(url.hostname or 'external');return r.abort()
 path=url.path;calls.append(f'{req.method} {path}');print('request',req.method,path,flush=True)
 headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,x-supabase-api-version,range,prefer,accept-profile,content-profile','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json','content-range':'0-0/1'}
 def fulfill(data,status=200):return r.fulfill(status=status,headers=headers,body=json.dumps(data))
 if req.method=='OPTIONS':return r.fulfill(status=204,headers=headers,body='')
 if path=='/auth/v1/settings':return fulfill({'external':{}})
 if path=='/auth/v1/token':return fulfill(session)
 if path=='/auth/v1/user':return fulfill(user)
 if path=='/rest/v1/user_preferences':return fulfill([{'preferences':{'language':args.locale,'theme':args.mode,'themePalette':args.theme,'pomodoroPlacement':'card','pomodoroDurations':{'focus':25,'shortBreak':5,'longBreak':15}}}])
 if path=='/rest/v1/workspaces':return fulfill([{'id':workspace_id,'user_id':user_id,'name':'Synthetic Workspace','active_modules':modules,'archived_at':None,'is_default':True,'created_at':stamp}])
 if path.startswith('/rest/v1/rpc/'):
  name=path.rsplit('/',1)[-1]
  if name in rpc_map:return fulfill(rpc_map[name])
  if name.startswith(('list_','get_','visible_','search_','read_')):return fulfill([])
  if name.startswith(('mark_','heartbeat_','drop_','ensure_')):return fulfill(True)
  return fulfill({'message':'Unsupported synthetic fixture RPC','code':'QA_UNSUPPORTED'},400)
 if path=='/functions/v1/voice-rooms' and (req.post_data_json or {}).get('action')=='list':return fulfill(rooms)
 if path.startswith('/rest/v1/') and req.method in ('GET','HEAD'):return fulfill([])
 return fulfill({'message':'Request intentionally blocked by synthetic test','code':'QA_BLOCKED'},403)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
 page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1,reduced_motion='reduce')
 page.route('**/*',route)
 page.route_web_socket('**/*',lambda ws:print('websocket blocked',flush=True))
 page.on('console',lambda msg:print('console',msg.type,msg.text[:300],flush=True) if msg.type in ('error','warning') else None)
 page.on('pageerror',lambda err:errors.append(str(err)))
 def check(name,condition):
  steps.append((name,bool(condition)));print(name,bool(condition),flush=True)
 def screen(name):
  page.wait_for_timeout(350)
  page.screenshot(path=str(screenshots/f'{name}.png'),full_page=False,animations='disabled')
 def swipe(locator,dy):
  box=locator.bounding_box()
  assert box, 'gesture target must be visible'
  x=round(box['x']+box['width']/2); y=round(box['y']+box['height']/2)
  session=page.context.new_cdp_session(page)
  try:
   session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':0}]})
   for step in range(1,9):
    session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':max(6,min(page.viewport_size['height']-6,round(y+dy*step/8))),'id':0}]})
    page.wait_for_timeout(14)
   session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
  finally:session.detach()
  page.wait_for_timeout(350)
 def widthcheck(name):
  w=page.evaluate('({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,shell:document.querySelector("[data-mobile-app]")?.getBoundingClientRect().width??null})')
  check(name,w['sw']<=w['cw']+2)
  if w['shell'] is not None:check(name+' (shell uses viewport)',w['shell']>=w['cw']*.92)
 try:
  page.goto(origin,wait_until='domcontentloaded')
  page.locator('#email').wait_for(timeout=15000)
  check('login mounted',page.locator('#password').is_visible())
  widthcheck('login no horizontal overflow')
  screen('login')
  page.set_viewport_size({'width':390,'height':460})
  check('keyboard-sized viewport submit present',page.locator('.auth-card .auth-submit').is_visible())
  widthcheck('keyboard-sized login no horizontal overflow')
  page.locator('#email').fill('smoke@example.invalid');page.locator('#password').fill('synthetic-password')
  page.set_viewport_size({'width':390,'height':844})
  print('about to submit',flush=True);page.locator('.auth-card .auth-submit').click(no_wait_after=True,timeout=5000);print('submit clicked',flush=True)
  page.locator('[data-mobile-app]').wait_for(timeout=20000)
  page.wait_for_timeout(500)
  nav=page.locator('[data-mobile-navigation]')
  check('4 bottom tabs',nav.locator('button').count()==4)
  check('configured theme palette applied',page.locator('html').get_attribute('data-palette')==args.theme)
  names=nav.locator('button').all_text_contents()
  print('NAV',names)
  check('4 bottom tabs labeled',all(x.strip() for x in names))
  check('4 bottom tab touch targets',all(b.bounding_box()['height']>=44 for b in nav.locator('button').all()))
  widthcheck('workspace no horizontal overflow');check('synthetic plan visible',page.get_by_text('Synthetic planning item',exact=True).count()>0);screen('workspace')
  page.locator('.mobile-account-trigger').click()
  sheet=page.locator('#mobile-account-sheet')
  page.wait_for_timeout(350)
  check('profile sheet opens',sheet.evaluate('(e)=>e.open'))
  check('profile sheet has accessible label',bool(sheet.get_attribute('aria-labelledby')))
  check('profile sheet bottom aligned',sheet.bounding_box()['y']+sheet.bounding_box()['height']>=840)
  check('profile last action visible',sheet.locator('.mobile-module').last.bounding_box()['y']+sheet.locator('.mobile-module').last.bounding_box()['height']<=844)
  check('profile initially compact',sheet.get_attribute('data-sheet-state')=='compact')
  screen('profile')
  swipe(sheet.locator('.mobile-profile-card h3'),-220)
  check('physical profile body swipe settles expanded',sheet.get_attribute('data-sheet-state')=='expanded' and sheet.bounding_box()['height']>=844*.94)
  check('expanded profile close and actions visible',sheet.locator('header button').is_visible() and sheet.locator('.mobile-module').first.is_visible())
  screen('profile-expanded')
  swipe(sheet.locator('[data-sheet-grip]'),170)
  check('physical downward grip swipe collapses full sheet',sheet.get_attribute('data-sheet-state')=='compact' and sheet.evaluate('(e)=>e.open'))
  swipe(sheet.locator('[data-sheet-grip]'),160)
  check('physical downward compact swipe dismisses sheet',not sheet.evaluate('(e)=>e.open'))
  page.locator('.mobile-account-trigger').click();page.wait_for_timeout(350)
  sheet.locator('[data-sheet-grip]').click();page.wait_for_timeout(350)
  check('accessible grip expands without swipe',sheet.get_attribute('data-sheet-state')=='expanded')
  page.keyboard.press('Escape');page.wait_for_timeout(350)
  check('Escape/back collapses expanded sheet',sheet.evaluate('(e)=>e.open') and sheet.get_attribute('data-sheet-state')=='compact')
  page.keyboard.press('Escape');page.wait_for_timeout(350)
  check('Escape/back closes compact sheet',not sheet.evaluate('(e)=>e.open'))
  page.locator('.mobile-account-trigger').click();page.wait_for_timeout(350)
  sheet.locator('.mobile-module').nth(1).click()
  page.locator('[data-app-screen=settings]').wait_for();page.wait_for_timeout(350)
  check('profile settings opens explicitly',page.locator('[data-app-screen=settings]').is_visible())
  screen('settings')
  nav.locator('button').nth(0).click()
  catalog=page.locator('#mobile-module-sheet')
  page.wait_for_timeout(350)
  check('module catalog opens',catalog.evaluate('(e)=>e.open'))
  print('MODULES',catalog.locator('.mobile-module').all_text_contents())
  check('module catalog lists modules',catalog.locator('.mobile-module').count()>=10)
  check('catalog settled within 88vh maximum',catalog.bounding_box()['height']<=844*.88+2 and catalog.bounding_box()['height']>844*.7)
  scroll_area=catalog.locator('.mobile-sheet-content')
  check('catalog has actual vertical scroll',scroll_area.evaluate('(e)=>e.scrollHeight>e.clientHeight'))
  screen('catalog')
  scroll_area.evaluate('(e)=>{e.scrollTop=e.scrollHeight}')
  page.wait_for_timeout(350)
  last_box=catalog.locator('.mobile-module').last.bounding_box()
  check('catalog can scroll to last action',last_box['y']>=0 and last_box['y']+last_box['height']<=844)
  screen('catalog-bottom')
  scroll_area.evaluate('(e)=>{e.scrollTop=0}')
  swipe(catalog.locator('[data-sheet-grip]'),-180)
  check('catalog swipe expands without losing scroll container',catalog.get_attribute('data-sheet-state')=='expanded' and scroll_area.evaluate('(e)=>e.scrollHeight>e.clientHeight'))
  scroll_area.evaluate('(e)=>{e.scrollTop=e.scrollHeight}')
  check('expanded catalog still scrolls to last action',catalog.locator('.mobile-module').last.is_visible())
  scroll_area.evaluate('(e)=>{e.scrollTop=0}')
  catalog.locator('.mobile-module').first.click()
  page.wait_for_timeout(350)
  check('module selection opens real Plans view',page.get_by_text('Synthetic planning item',exact=True).is_visible())
  nav.locator('button').nth(1).click()
  page.wait_for_timeout(600);widthcheck('calendar no horizontal overflow');screen('calendar')
  check('calendar tab selected',nav.locator('button').nth(1).get_attribute('aria-current')=='page')
  nav.locator('button').nth(2).click()
  page.locator('[data-app-screen=chat]').wait_for();page.wait_for_timeout(500)
  check('chat tab selected',nav.locator('button').nth(2).get_attribute('aria-current')=='page')
  widthcheck('chat no horizontal overflow');screen('chat')
  touch_buttons=page.locator('[data-chat-list-toolbar] button:visible').all()
  check('chat list toolbar buttons have 44px touch targets',len(touch_buttons)>=7 and all(b.bounding_box()['height']>=44 and b.bounding_box()['width']>=44 for b in touch_buttons))
  filters=page.locator('[data-chat-list-filters] button:visible').all()
  check('390px chat filters fit a single compact row',max(b.bounding_box()['y'] for b in filters)-min(b.bounding_box()['y'] for b in filters)<2)
  page.set_viewport_size({'width':320,'height':720});page.wait_for_timeout(200)
  widthcheck('narrow chat toolbar no horizontal overflow')
  check('narrow filters remain within actual viewport',all(b.bounding_box()['x']>=0 and b.bounding_box()['x']+b.bounding_box()['width']<=320 for b in page.locator('[data-chat-list-filters] button:visible').all()))
  page.locator('[data-chat-filter-overflow-btn]').click()
  check('narrow filter menu remains reachable',page.locator('[data-chat-filter-overflow-menu]').is_visible())
  page.locator('[data-chat-filter-overflow-btn]').click()
  page.set_viewport_size({'width':390,'height':844})
  page.get_by_text('Synthetic Peer',exact=True).first.click()
  page.locator('[data-mobile-chat-detail=true]').wait_for(timeout=5000)
  check('native-style detail hides app chrome',not nav.is_visible())
  page.locator('[data-chat-header-info]').click()
  panel=page.locator('[role=dialog]').filter(has_text='Synthetic Peer')
  check('contact info bottom sheet',panel.count()==1 and 'rounded-t-3xl' in panel.get_attribute('class'))
  screen('contact')
  swipe(panel.locator('[data-sheet-grip]'),-220)
  check('contact sheet swipe reaches full height',panel.get_attribute('data-sheet-state')=='expanded' and panel.bounding_box()['height']>=844*.94)
  screen('contact-expanded')
  page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
  check('native back closes contact',panel.count()==0)
  page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
  page.wait_for_timeout(300)
  check('native back shows conversation list',nav.is_visible())
  nav.locator('button').nth(3).click()
  page.locator('[data-app-screen=voice]').wait_for();page.wait_for_timeout(700)
  check('voice tab selected',nav.locator('button').nth(3).get_attribute('aria-current')=='page')
  widthcheck('voice lobby no horizontal overflow');page.get_by_text('Synthetic Study Room',exact=True).wait_for(timeout=5000);check('synthetic voice room visible',page.get_by_text('Synthetic Study Room',exact=True).is_visible());check('voice card layout width',page.get_by_text('Synthetic Study Room',exact=True).bounding_box()['width']>=page.viewport_size['width']*.7);screen('voice')
 except Exception as exc:
  failed=True
  try:
   screen('failure')
   print('VOICE_GEOMETRY',page.evaluate("() => {let e=Array.from(document.querySelectorAll('h3')).find(x=>x.textContent.trim()==='Synthetic Study Room');const out=[];while(e){let r=e.getBoundingClientRect(),s=getComputedStyle(e);out.push({tag:e.tagName,cls:e.className?.toString(),width:r.width,height:r.height,x:r.x,y:r.y,display:s.display,visibility:s.visibility,overflow:s.overflow});e=e.parentElement}return out}"))
  except Exception:pass
  print('BLOCKED',repr(exc));print('BODY',page.locator('body').inner_text()[:1400]);traceback.print_exc()
 finally:
  print('STEPS',json.dumps(steps));print('CALLS',sorted(set(calls)));print('BLOCKED_HOSTS',sorted(set(blocked)));print('PAGE_ERRORS',errors)
  browser.close()
server.shutdown()
if failed or errors or blocked or not steps or not all(passed for _,passed in steps):sys.exit(1)
