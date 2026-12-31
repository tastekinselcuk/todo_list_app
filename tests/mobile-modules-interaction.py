from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
import os, threading, time, json, base64, traceback, argparse, sys
from pathlib import Path

# Build with VITE_SUPABASE_URL=https://synthetic.invalid and a dummy anon key.
# This test never uses real accounts/data; all external traffic is intercepted.
parser=argparse.ArgumentParser(description="Synthetic-data mobile module interaction acceptance")
parser.add_argument("--dist",required=True,help="Isolated Vite build with synthetic.invalid backend")
parser.add_argument("--chromium",required=True,help="Path to a locally installed Chromium or headless shell")
parser.add_argument("--screenshots",required=True,help="Directory for synthetic-only QA screenshots")
parser.add_argument("--locale",choices=["en","tr"],default="en")
parser.add_argument("--theme",choices=["classic","graphite"],default="classic")
parser.add_argument('--legacy-popover',action='store_true',help='Simulate Android WebView without Popover JS methods')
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
rpc_map['sharing_context']=[{'module':m,'collection_id':f'80000000-0000-4000-8000-{index:012d}','personal_collection_id':f'80000000-0000-4000-8000-{index:012d}','origin_workspace_id':workspace_id,'owner_id':user_id,'role':'owner','shared':False,'epoch':1,'name':'Synthetic Workspace','members':1,'active_modules':modules,'timezone':'UTC','permissions_ready':True} for index,m in enumerate(modules,1)]
finance_page={'items':[],'cursor':None,'has_more':False,'totals':{'count':0,'income':0,'expense':0}}
finance_summary={'currency':'TRY','income':0,'expense':0,'count':0,'locked_currency':False,'monthly':[],'categories':[],'budget_categories':[],'uncategorized_expense':0,'schedules':[],'portfolio':{'count':0,'cost':0,'value':None,'priced_cost':0,'gain':None,'missing':0,'stale':0},'allocation':[],'quote_requests':[]}
rpc_map.update({'personal_workspace_reminders':[],'finance_load':{'summary':finance_summary,'transactions':finance_page,'positions':finance_page},'finance_query':finance_page,'learning_load':{'subjects':[],'progress':[],'due_mistakes':[]},'learning_mistakes_page':{'items':[],'has_more':False,'total':0},'activity_library_load':{'items':[],'collections':[],'categories':[],'memberships':[]},'workout_library_load':{'items':[],'programs':[],'workouts':[]}})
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
 if path=='/rest/v1/plans' and req.method=='POST':
  payload=req.post_data_json or {}
  item={**payload,'id':'70000000-0000-4000-8000-000000000007','completed':False,'history':[],'created_at':stamp,'version':1,'source':'plans','can_write':True}
  plan_entries.append(item)
  return fulfill(item)
 if path=='/rest/v1/plans' and req.method=='PATCH':
  payload=req.post_data_json or {};old=next((p for p in plan_entries if p['id'] in req.url),None)
  if old:old.update(payload);return fulfill(old)
 if path.startswith('/rest/v1/rpc/'):
  name=path.rsplit('/',1)[-1]
  if name=='learning_mutate':
   body=req.post_data_json or {}
   if body.get('operation')=='subject.create':
    subject={'id':body['sid'],'title':body['payload']['title'],'color':body['payload'].get('color','#818cf8'),'topics':[],'version':1,'position':1}
    rpc_map['learning_load']['subjects'].append(subject);return fulfill({'subject':subject})
  if name=='activity_library_mutate':
   body=req.post_data_json or {}
   if body.get('operation')=='collection.create':
    group={'id':body['rid'],'name':body['payload']['name'],'color':body['payload'].get('color','#818cf8'),'created_at':stamp,'updated_at':stamp,'version':1,'archived_at':None,'description':'','image_url':None,'position':1}
    rpc_map['activity_library_load']['collections'].append(group);return fulfill({'collection':group})
  if name in rpc_map:return fulfill(rpc_map[name])
  if name.startswith(('list_','get_','visible_','search_','read_')):return fulfill([])
  if name.startswith(('mark_','heartbeat_','drop_','ensure_')):return fulfill(True)
  return fulfill({'message':'Unsupported synthetic fixture RPC','code':'QA_UNSUPPORTED'},400)
 if path=='/functions/v1/outlook-calendar':return fulfill({'connections':[],'configured':True,'providers':{'outlook':True,'google':True},'events':[]})
 if path=='/functions/v1/voice-rooms' and (req.post_data_json or {}).get('action')=='list':return fulfill(rooms)
 if path.startswith('/rest/v1/') and req.method in ('GET','HEAD'):return fulfill([])
 return fulfill({'message':'Request intentionally blocked by synthetic test','code':'QA_BLOCKED'},403)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
 page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1,reduced_motion='reduce')
 page.set_default_timeout(7000)
 if args.legacy_popover:
  page.add_init_script("for(const name of ['showPopover','hidePopover','togglePopover']) Object.defineProperty(HTMLElement.prototype,name,{value:undefined, configurable:true});")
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
  w=page.evaluate('({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})')
  check(name,w['sw']<=w['cw']+2)

 def module(name):
  page.locator('[data-mobile-navigation] button').nth(0).click()
  sheet=page.locator('#mobile-module-sheet')
  sheet.wait_for(state='visible')
  choices=sheet.locator('.mobile-module').all_text_contents()
  print('catalog choices',choices,flush=True)
  target=sheet.get_by_role('button',name=name,exact=False).first
  target.click(timeout=7000)
  page.wait_for_timeout(200)
 def click_visible(selector):
  item=page.locator(selector).first
  item.wait_for(state='visible',timeout=12000)
  item.click(timeout=6000)
 def attempt(name,fn):
  try:
   fn()
  except Exception as exc:
   check(name+' execution',False)
   print('FAIL',name,repr(exc),page.locator('body').inner_text()[:750],flush=True)
   try:screen('failure-'+name)
   except:pass
   try:
    page.locator('dialog[open]').last.evaluate('(e)=>e.close()')
   except:pass
 try:
  page.goto(origin,wait_until='domcontentloaded')
  page.locator('#email').wait_for(timeout=15000)
  page.locator('#email').fill('smoke@example.invalid');page.locator('#password').fill('synthetic-password')
  page.locator('.auth-card .auth-submit').click(timeout=5000)
  page.locator('[data-mobile-app]').wait_for(timeout=20000)
  page.locator('.plans-shell').wait_for(timeout=15000)
  def plans():
   click_visible('.plans-shell .card-layout-selector button:nth-child(2)')
   check('plans grid toggles',page.locator('.plans-shell .task-list').get_attribute('data-card-layout')=='grid')
   click_visible('.plans-shell .period-tabs button:nth-child(2)')
   check('daily history switch visible',page.locator('.plans-shell .history-switch').is_visible())
   click_visible('.plans-shell .history-switch')
   check('history switch toggles',page.locator('.plans-shell .history-switch').get_attribute('aria-checked')=='true')
   click_visible('.plans-shell .period-tabs button:first-child')
   check('timeless history hidden',not page.locator('.plans-shell .history-switch').is_visible())
   page.locator('.plans-shell .capture input').fill('Synthetic interaction plan')
   click_visible('.plans-shell .capture button.add-button')
   page.get_by_text('Synthetic interaction plan',exact=True).wait_for(timeout=6000)
   check('plan create reached synthetic backend',any(x=='POST /rest/v1/plans' for x in calls))
   row=page.locator('.plans-shell .task-row').filter(has_text='Synthetic interaction plan')
   row.locator('.task-check').click()
   page.wait_for_timeout(250)
   check('plan completion tap changes state',row.locator('.task-check').get_attribute('aria-pressed')=='true')
   widthcheck('plans module overflow')
  attempt('plans',plans)
  def calendar():
   page.locator('[data-mobile-navigation] button').nth(1).click()
   page.locator('.work-calendar').wait_for(timeout=12000)
   check('calendar agenda mounted',page.locator('.work-calendar .mobile-calendar-add').is_visible())
   click_visible('.work-calendar .calendar-date-nav button:nth-child(2)')
   click_visible('.work-calendar .calendar-date-nav button.calendar-control')
   click_visible('.work-calendar .project-trigger')
   menu=page.locator('.project-menu:visible')
   check('project selector opens',menu.is_visible())
   if args.legacy_popover:
    check('legacy project selector fallback active',menu.get_attribute('data-mobile-popover-open')=='true')
   menu.locator('[role=menuitemradio]').nth(1).click()
   check('project selector closes after selection',not menu.is_visible())
   click_visible('.work-calendar .project-trigger')
   if args.legacy_popover:menu.evaluate("e=>e.dispatchEvent(new Event('pomodolist:mobile-popover-back',{cancelable:true}))")
   else:page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
   check('project selector Back closes without stale open',not menu.is_visible())
   click_visible('.work-calendar .project-trigger')
   check('project selector reopens on one tap',menu.is_visible())
   menu.locator('[role=menuitemradio]').first.click()
   click_visible('.mobile-calendar-add')
   check('calendar add opens editor',page.locator('dialog.work-dialog[open]').is_visible())
   click_visible('dialog.work-dialog[open] footer button[type=button]')
   check('calendar cancel closes editor',page.locator('dialog.work-dialog[open]').count()==0)
   click_visible('.work-calendar button[aria-label="Connected calendars"]')
   check('native connected calendars uses explicit web handoff',page.get_by_text('Open web app',exact=True).is_visible())
   click_visible('dialog.connected-dialog[open] header button')
   click_visible('.work-calendar button[aria-label="Display options"]')
   options=page.locator('.calendar-options:visible')
   check('calendar display options open',options.is_visible())
   if args.legacy_popover:
    check('calendar display legacy fallback active',options.get_attribute('data-mobile-popover-open')=='true')
   checkbox=options.locator('input').first
   before=checkbox.is_checked();checkbox.click();check('calendar display option toggles',checkbox.is_checked()!=before)
   if args.legacy_popover:options.evaluate("e=>e.dispatchEvent(new Event('pomodolist:mobile-popover-back',{cancelable:true}))")
   else: page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
   check('calendar display option Back closes',not options.is_visible())
   widthcheck('calendar module overflow')
  attempt('calendar',calendar)
  def notes():
   module('Detailed Notes')
   page.locator('.detailed-notes-content').wait_for(timeout=10000)
   category=page.locator('.detailed-notes-content .category-field>button')
   category.click()
   filter_menu=page.locator('.category-menu:visible')
   check('detailed note category filter opens',filter_menu.is_visible())
   if args.legacy_popover:
    check('legacy note category fallback active',filter_menu.get_attribute('data-mobile-popover-open')=='true')
   filter_menu.locator('[data-category-option]').nth(2).click()
   check('category selection keeps menu open',filter_menu.is_visible())
   if args.legacy_popover:filter_menu.evaluate("e=>e.dispatchEvent(new Event('pomodolist:mobile-popover-back',{cancelable:true}))")
   else:page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
   check('native Back closes category filter',not filter_menu.is_visible())
   category.click()
   check('category filter reopens on one tap',filter_menu.is_visible())
   filter_menu.locator('[data-category-option]').first.click()
   page.evaluate("window.dispatchEvent(new Event('pomodolist:mobile-back',{cancelable:true}))")
   page.locator('.detailed-notes-content .workspace-capture input').fill('Synthetic note draft')
   click_visible('.detailed-notes-content .workspace-capture button[type=submit]')
   dialog=page.locator('dialog.note-edit-dialog[open]')
   dialog.wait_for(timeout=6000)
   check('note create opens focused editor',dialog.is_visible())
   dialog.locator('.select-trigger').first.click()
   option=dialog.locator('.select-option').first
   option.wait_for(timeout=5000)
   check('note category menu visible above dialog',option.is_visible())
   page.wait_for_timeout(250)
   check('note category option has 44px target',option.bounding_box()['height']>=43.5)
   option.click()
   page.wait_for_timeout(200)
   check('category selection closes menu',not dialog.locator('.select-option:visible').count())
   dialog.locator('footer button[type=button]').first.click()
   check('note cancel closes editor',not dialog.is_visible())
   widthcheck('notes module overflow')
  attempt('notes',notes)
  def finance():
   module('Income / Expenses')
   page.locator('.finance-mobile-root').wait_for(timeout=10000)
   page.locator('.finance-entry input').first.wait_for(timeout=6000)
   before=page.locator('.finance-mobile-root input[type=month]').input_value()
   click_visible('.finance-mobile-root button[aria-label="Previous month"]')
   check('finance month switch changes selection',page.locator('.finance-mobile-root input[type=month]').input_value()!=before)
   click_visible('.finance-entry .select-trigger')
   option=page.locator('.select-option:visible').first
   option.wait_for(timeout=4000)
   check('finance dropdown reachable',option.is_visible())
   option.click()
   widthcheck('finance module overflow')
  attempt('finance',finance)
  def learning():
   module('Topics')
   page.locator('.learning-workspace').wait_for(timeout=10000)
   inp=page.locator('.learning-workspace form input').first
   inp.fill('Synthetic learning subject',timeout=5000)
   page.locator('.learning-workspace form button[type=submit]').first.click()
   page.get_by_text('Synthetic learning subject',exact=True).first.wait_for(timeout=5000)
   check('learning subject creation reached backend',any('learning_mutate' in x for x in calls))
   study_dialog=page.locator('dialog.study-dialog[open]')
   check('learning opens subject editor',study_dialog.is_visible())
   study_dialog.get_by_role('button',name='Close',exact=True).first.click()
   study_dialog.wait_for(state='hidden',timeout=4000)
   widthcheck('learning module overflow')
  attempt('learning',learning)
  def lists():
   module('My Lists')
   inp=page.locator('.workspace-content form input').first
   inp.fill('Synthetic collection',timeout=5000)
   page.locator('.workspace-content form button[type=submit]').first.click()
   page.get_by_text('Synthetic collection',exact=True).first.wait_for(timeout=5000)
   check('collection create reached backend',any('activity_library_mutate' in x for x in calls))
   check('collection create opens selected collection',page.locator('.activity-add').is_visible())
   check('collection opens item composer',page.locator('.activity-add').is_visible())
   widthcheck('lists module overflow')
  attempt('lists',lists)
  def routines():
   module('Periodic Reminders')
   page.locator('.routine-mobile-view').wait_for(timeout=10000)
   view=page.locator('.routine-mobile-view [role=group] button')
   view.first.click()
   check('routine today filter active',view.first.get_attribute('aria-pressed')=='true')
   view.nth(1).click()
   check('routine all filter active',view.nth(1).get_attribute('aria-pressed')=='true')
   widthcheck('routines module overflow')
  attempt('routines',routines)
  def mount_only(name,key):
   module(name)
   pane=page.locator(f'.workspace-shell[data-module={key}] .workspace-module-content')
   pane.wait_for(state='visible',timeout=8000)
   check(name+' module viewport present',pane.bounding_box()['height']>80)
   root=page.locator('[data-mobile-app]').bounding_box()
   check(name+' app root keeps full viewport',root['height']>=page.viewport_size['height']*.9)
   widthcheck(name+' module overflow')
  for label,key in [('Secure Vault','secure'),('Code Library','code'),('Flashcards','flashcards'),('Workout Tracker','workout')]:
   attempt('mount-'+key,lambda label=label,key=key:mount_only(label,key))
  def settings():
   page.locator('.mobile-account-trigger').click()
   page.locator('#mobile-account-sheet .mobile-module').nth(1).click()
   page.locator('[data-app-screen=settings]').wait_for(timeout=8000)
   click_visible('.mobile-settings-picker')
   option=page.locator('[data-settings-tab]').last
   option.wait_for(state='visible',timeout=4000);option.click()
   check('settings route selection closes mobile picker',page.locator('.mobile-settings-picker').get_attribute('aria-expanded')=='false')
   widthcheck('settings module overflow')
  attempt('settings',settings)
  def timer():
   page.locator('[data-pomodoro-toggle]').first.click()
   page.locator('#pomodoro-panel').wait_for(timeout=7000)
   check('native compact timer visible',page.locator('#pomodoro-panel').get_attribute('data-teleport')=='compact')
   page.locator('#pomodoro-panel .timer-options-trigger').click()
   menu=page.locator('#pomodoro-options')
   check('timer desktop dock unavailable on native',menu.get_by_text('Expand to navbar',exact=False).count()==0)
   page.locator('#pomodoro-panel .timer-close').click()
   page.locator('#pomodoro-panel').wait_for(state='hidden',timeout=5000)
   check('timer closes',page.locator('#pomodoro-panel:visible').count()==0)
  attempt('timer',timer)
 except Exception as exc:
  failed=True
  print('BLOCKED',repr(exc));traceback.print_exc()
 finally:
  print('STEPS',json.dumps(steps));print('CALLS',sorted(set(calls)));print('BLOCKED_HOSTS',sorted(set(blocked)));print('PAGE_ERRORS',errors)
  browser.close()
server.shutdown()
if failed or errors or blocked or not steps or not all(passed for _,passed in steps):sys.exit(1)
