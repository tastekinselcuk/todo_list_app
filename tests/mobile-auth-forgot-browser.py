from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlparse
import threading,json,traceback,argparse
from pathlib import Path
parser=argparse.ArgumentParser(description="Synthetic native-bridge auth UI touch acceptance")
parser.add_argument("--dist",required=True);parser.add_argument("--chromium",required=True)
args=parser.parse_args();dist=Path(args.dist).resolve()
if not (dist/"index.html").is_file() or not any(b"https://synthetic.invalid" in f.read_bytes() for f in (dist/"assets").glob("*.js")):
 raise SystemExit("Refuse non-synthetic build")
class H(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kw):super().__init__(*args,directory=str(dist),**kw)
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}'
blocked=[];calls=[]
def intercept(r):
 if r.request.url.startswith(origin+'/'):return r.continue_()
 u=urlparse(r.request.url)
 if u.hostname!='synthetic.invalid': blocked.append(u.hostname);return r.abort()
 calls.append(u.path)
 headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,x-supabase-api-version','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
 if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=headers,body='')
 if u.path=='/auth/v1/settings':return r.fulfill(headers=headers,body=json.dumps({'external':{}}))
 if u.path=='/auth/v1/signup':return r.fulfill(headers=headers,body=json.dumps({'id':'11111111-1111-4111-8111-111111111111','email':'fake@example.invalid','created_at':'2027-01-01T00:00:00Z','user_metadata':{},'app_metadata':{},'identities':[]}))
 return r.fulfill(status=403,headers=headers,body='{"message":"Synthetic-only"}')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
 page=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 page.route('**/*',intercept);page.route_web_socket('**/*',lambda ws:None)
 page.add_init_script("""
 const st=new Map();window.__opened=[];window.androidBridge={}
 const methods={SecureAuthStorage:['getItem','setItem','removeItem'],App:['getLaunchUrl','getState','addListener','removeListener'],Browser:['open','close','addListener','removeListener'],Keyboard:['hide','addListener','removeListener'],Network:['getStatus','addListener','removeListener']};
 window.Capacitor={PluginHeaders:Object.entries(methods).map(([name,ms])=>({name,methods:ms.map(name=>({name,rtype:name==='addListener'?'callback':'promise'}))})),
  nativeCallback:async()=>1,
  nativePromise:async(name,method,opts={})=>{
   if(name==='SecureAuthStorage'){if(method==='getItem')return {value:st.get(opts.key)??null};if(method==='setItem')st.set(opts.key,opts.value);if(method==='removeItem')st.delete(opts.key);return {};}
   if(name==='App'&&method==='getState')return {isActive:true};if(name==='Network'&&method==='getStatus')return {connected:true,connectionType:'wifi'};
   if(name==='Browser'&&method==='open'){window.__opened.push(opts.url);return {};}
   return {};
  }};
 """)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 try:
  page.goto(origin,wait_until='domcontentloaded');page.locator('#email').wait_for(timeout=10000)
  forgot=page.locator('.auth-forgot').first;assert forgot.is_enabled()
  # Test real browser hit-test/tap on the same visible element after resizing.
  page.set_viewport_size({'width':390,'height':460});forgot.scroll_into_view_if_needed()
  box=forgot.bounding_box(); print('FORGOT_BOX',box,flush=True)
  page.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']/2)
  dialog=page.locator('dialog.auth-reset');dialog.wait_for(state='visible',timeout=5000)
  assert dialog.evaluate('(d)=>d.open')
  assert dialog.get_by_role('button',name='Open web app').is_visible()
  print('FIRST TAP PASS',flush=True)
  dialog.locator('header button').click();assert not dialog.evaluate('(d)=>d.open')
  page.set_viewport_size({'width':390,'height':844})
  page.locator('.auth-tabs button').nth(1).click()
  page.locator('#email').fill('fake@example.invalid');page.locator('#password').fill('fixture-password');page.locator('#confirmPassword').fill('fixture-password');page.locator('.auth-card .auth-submit').click(no_wait_after=True)
  page.get_by_role('status').wait_for(timeout=7000)
  assert 'Signup requested' in page.get_by_role('status').inner_text()
  page.locator('.auth-forgot').first.scroll_into_view_if_needed();box=page.locator('.auth-forgot').first.bounding_box()
  page.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']/2)
  dialog.wait_for(state='visible',timeout=5000);assert dialog.evaluate('(d)=>d.open')
  assert dialog.get_by_role('button',name='Open web app').is_visible()
  dialog.get_by_role('button',name='Open web app').click()
  page.wait_for_timeout(500)
  assert page.evaluate('window.__opened')==['https://pomodolist.netlify.app/']
  assert not dialog.evaluate('(d)=>d.open')
  assert not blocked
  assert not errors
  print('PASS: after signup confirmation, tap opens dialog, CTA invokes only fixed mocked browser; blocked host count 0; page errors',errors)
 finally:b.close();server.shutdown()
