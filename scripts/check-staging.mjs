import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import {spawnSync} from 'node:child_process'
import ts from 'typescript'
import {baselineTransaction} from './database-baseline.mjs'
import {migrationFiles,migrationTransaction} from './migration-contract.mjs'
// No hosted credentials, production data or externally reachable ports are used.
const id='pomodolist-check-'+crypto.randomBytes(6).toString('hex'),directory=fs.mkdtempSync(path.join(os.tmpdir(),id+'-'))
const secret=crypto.randomBytes(40).toString('hex'),password=crypto.randomBytes(32).toString('hex'),containers=[]
const images={db:'public.ecr.aws/supabase/postgres:17.11.0.018@sha256:7c31363a3f7434ff14945f1b8a4880e6eca8b362e197e88b87c476c77aa3cf8c',auth:'supabase/gotrue:v2.197.0@sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b',rest:'postgrest/postgrest:v14.18@sha256:c7cd7e265a85b05248abf53f4473fcec7e327c282d0bd0cf60f1551996d09fcf',realtime:'supabase/realtime:v2.190.20@sha256:c03efad6d4911c7e55aeeb295528371a627a3ae6be88a19144f3ed243650c6bc',storage:'supabase/storage-api:v1.89.12@sha256:8526956cb462e9f7d392e9848ec77133b2769982ed614e9753cc687e8e4339a6'}
const proof={database:false,authentication:false,isolation:false,mfa:false,vault:false,storage:false,realtime:false,cleaned:false}
const archiveIndex=process.argv.indexOf('--backup-archive'),archive=archiveIndex<0?undefined:process.argv[archiveIndex+1]
let networkCreated=false,stage='initialization',diagnostic='',cancelled=false
process.once('SIGINT',()=>{cancelled=true});process.once('SIGTERM',()=>{cancelled=true})
function docker(args,input){const r=spawnSync('docker',args,{input,encoding:'utf8',windowsHide:true,maxBuffer:8000000,timeout:180000});if(r.status!==0){diagnostic=r.stderr||r.error?.message||'';throw Error('STAGING_DOCKER_FAILED')}return r.stdout.trim()}
function jwt(role){const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role,iss:'supabase',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600});return body+'.'+crypto.createHmac('sha256',secret).update(body).digest('base64url')}
const service=jwt('service_role'),anon=jwt('anon')
function sql(query){return docker(['exec','-i',id+'-db','psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-At'],query)}
function run(name,image,env,port){
 const file=path.join(directory,name+'.env');fs.writeFileSync(file,Object.entries(env).map(([k,v])=>k+'='+v).join('\n'),{mode:0o600})
 const args=['run','--detach','--name',id+'-'+name,'--label','pomodolist.check='+id,'--network',id,'--network-alias',name,'--env-file',file]
 if(name==='realtime-dev')args.push('--network-alias','realtime-dev.supabase-realtime')
 args.push(image);containers.push(id+'-'+name);docker(args)
 if(!port)return ''
 const info=JSON.parse(docker(['inspect',id+'-'+name]))[0]
 if(Object.keys(info.HostConfig.PortBindings||{}).length)throw Error('STAGING_PORT_NOT_PRIVATE')
 return 'http://'+name+':'+port
}
async function fetch(url,options={}){
 if(cancelled)throw Error('STAGING_CANCELLED')
 const input={url,method:options.method||'GET',headers:options.headers||{},body:options.body===undefined?null:Buffer.from(options.body).toString('base64')}
 const worker=`let text='';for await(const chunk of process.stdin)text+=chunk;const q=JSON.parse(text);const r=await fetch(q.url,{method:q.method,headers:q.headers,body:q.body===null?undefined:Buffer.from(q.body,'base64'),signal:AbortSignal.timeout(15000)});process.stdout.write(JSON.stringify({status:r.status,body:Buffer.from(await r.arrayBuffer()).toString('base64')}))`
 const data=JSON.parse(docker(['exec','-i',id+'-client','node','--input-type=module','-e',worker],JSON.stringify(input)))
 return new Response([204,304].includes(data.status)?null:Buffer.from(data.body,'base64'),{status:data.status})
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function wait(url){const deadline=Date.now()+90000;for(let i=0;i<90&&Date.now()<deadline;i++){
 if(cancelled)throw Error('STAGING_CANCELLED')
 const name=id+'-'+new URL(url).hostname
 if(containers.includes(name)&&docker(['inspect','--format','{{.State.Running}}',name])!=='true')throw Error('STAGING_SERVICE_STOPPED')
 try{const r=await fetch(url);if(r.status<500)return}catch{}await pause(500)
 }throw Error('STAGING_SERVICE_NOT_READY')}
async function request(base,route,token,body,method=body===undefined?'GET':'POST'){
 const response=await fetch(base+route,{method,headers:{Authorization:'Bearer '+token,apikey:anon,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
 const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}
 return {status:response.status,data}
}
function requireStatus(result,status){if(result.status!==status)throw Error('STAGING_HTTP_EXPECTATION_FAILED_'+result.status);return result.data}
function otp(seed){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const ch of seed.replace(/=+$/,''))bits+=alphabet.indexOf(ch).toString(2).padStart(5,'0');const key=Buffer.from(Array.from({length:Math.floor(bits.length/8)},(_,i)=>parseInt(bits.slice(i*8,i*8+8),2))),counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const h=crypto.createHmac('sha1',key).update(counter).digest();return ((h.readUInt32BE(h.at(-1)&15)&0x7fffffff)%1000000).toString().padStart(6,'0')}
try{
 if(archiveIndex>=0&&(!archive||process.argv.slice(2).length!==2||archiveIndex!==2))throw Error('Provide exactly --backup-archive followed by its file path')
 if(archiveIndex<0&&process.argv.length>2)throw Error('Unknown staging arguments')
 if(process.platform==='win32'){
  const identity=spawnSync('whoami.exe',['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true}).stdout.match(/S-1-[0-9-]+/)?.[0]
  if(!identity||spawnSync('icacls.exe',[directory,'/inheritance:r','/grant:r','*'+identity+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F'],{windowsHide:true,encoding:'utf8'}).status!==0)throw Error('STAGING_DIRECTORY_NOT_PRIVATE')
 }else fs.chmodSync(directory,0o700)
 docker(['network','create','--internal','--label','pomodolist.check='+id,id]);networkCreated=true
 containers.push(id+'-client');docker(['run','--detach','--name',id+'-client','--label','pomodolist.check='+id,'--network',id,'--entrypoint','node',images.storage,'-e','setInterval(()=>{},1000)'])
 stage='database startup';run('db',images.db,{POSTGRES_PASSWORD:password})
 for(let i=0;;i++){
  if(cancelled)throw Error('STAGING_CANCELLED')
  try{const logs=docker(['logs',id+'-db']);if(!logs.includes('PostgreSQL init process complete'))throw Error('INITIALIZING');sql('select 1');break}
  catch{if(i>=120)throw Error('STAGING_DATABASE_NOT_READY');await pause(500)}
 }
 sql(`do $$ declare r text;begin foreach r in array array['anon','authenticated','service_role','authenticator','supabase_auth_admin','supabase_storage_admin'] loop if not exists(select 1 from pg_roles where rolname=r)then execute format('create role %I',r);end if;end loop;end $$;
 alter role service_role bypassrls;alter role authenticator login noinherit password '${password}';
 alter role supabase_auth_admin login createrole password '${password}';alter role supabase_storage_admin login createrole password '${password}';
 grant anon,authenticated,service_role to authenticator,supabase_storage_admin;
 create schema if not exists auth authorization supabase_auth_admin;alter schema auth owner to supabase_auth_admin;
 create schema if not exists storage authorization supabase_storage_admin;alter schema storage owner to supabase_storage_admin;
 alter role supabase_auth_admin set search_path=auth,public;alter role supabase_storage_admin set search_path=storage,public;
 create or replace function auth.uid() returns uuid language sql stable as 'select coalesce(nullif(current_setting(''request.jwt.claim.sub'',true),''''),(nullif(current_setting(''request.jwt.claims'',true),'''')::jsonb->>''sub''))::uuid';
 create or replace function auth.role() returns text language sql stable as 'select nullif(current_setting(''request.jwt.claims'',true),'''')::jsonb->>''role''';
 create or replace function auth.jwt() returns jsonb language sql stable as 'select nullif(current_setting(''request.jwt.claims'',true),'''')::jsonb';
 create or replace function auth.email() returns text language sql stable as 'select nullif(current_setting(''request.jwt.claims'',true),'''')::jsonb->>''email''';
 alter function auth.uid() owner to supabase_auth_admin;alter function auth.role() owner to supabase_auth_admin;
 alter function auth.jwt() owner to supabase_auth_admin;alter function auth.email() owner to supabase_auth_admin;
 grant usage on schema auth,public to anon,authenticated,service_role,supabase_storage_admin;
 create schema if not exists extensions;create extension if not exists pgcrypto with schema extensions;`)
 stage='Auth startup';const auth=run('auth',images.auth,{GOTRUE_API_HOST:'0.0.0.0',GOTRUE_API_PORT:9999,API_EXTERNAL_URL:'http://auth:9999',GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_DATABASE_URL:`postgres://supabase_auth_admin:${password}@db:5432/postgres`,GOTRUE_SITE_URL:'http://localhost',GOTRUE_DISABLE_SIGNUP:'true',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'true',GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_EXP:3600,GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_ADMIN_ROLES:'service_role',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_MFA_TOTP_ENROLL_ENABLED:'true',GOTRUE_MFA_TOTP_VERIFY_ENABLED:'true'},9999)
 await wait(auth+'/health')
 stage='REST startup';const rest=run('rest',images.rest,{PGRST_DB_URI:`postgres://authenticator:${password}@db:5432/postgres`,PGRST_DB_SCHEMAS:'public,storage',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:secret,PGRST_DB_USE_LEGACY_GUCS:'false'},3000)
 stage='Storage startup';const storage=run('storage',images.storage,{ANON_KEY:anon,SERVICE_KEY:service,POSTGREST_URL:'http://rest:3000',AUTH_JWT_SECRET:secret,DATABASE_URL:`postgres://supabase_storage_admin:${password}@db:5432/postgres`,STORAGE_PUBLIC_URL:'http://localhost',STORAGE_BACKEND:'file',FILE_STORAGE_BACKEND_PATH:'/var/lib/storage',GLOBAL_S3_BUCKET:'local',TENANT_ID:'local',REGION:'local',ENABLE_IMAGE_TRANSFORMATION:'false',FILE_SIZE_LIMIT:10485760},5000)
 await wait(storage+'/status')
 stage='Realtime startup'
 sql('create schema if not exists _realtime authorization supabase_admin;alter schema _realtime owner to supabase_admin')
 if(sql("show wal_level")!=='logical')throw Error('STAGING_REALTIME_WAL_NOT_LOGICAL')
 // Start actual tenant migrations first; the app's private channel migration must see the real schema.
 const realtime=run('realtime-dev',images.realtime,{PORT:'4000',DB_HOST:'db',DB_PORT:'5432',DB_NAME:'postgres',DB_USER:'supabase_admin',DB_PASSWORD:password,DB_AFTER_CONNECT_QUERY:'SET search_path TO _realtime',DB_ENC_KEY:crypto.randomBytes(8).toString('hex'),API_JWT_SECRET:secret,METRICS_JWT_SECRET:secret,SECRET_KEY_BASE:crypto.randomBytes(64).toString('hex'),RELEASE_COOKIE:crypto.randomBytes(28).toString('hex'),ERL_AFLAGS:'-proto_dist inet_tcp',GEN_RPC_SOCKET_IP:'127.0.0.1',CLUSTER_STRATEGIES:'',APP_NAME:'realtime',SEED_SELF_HOST:'true',SELF_HOST_TENANT_NAME:'realtime-dev',RUN_JANITOR:'true',DISABLE_HEALTHCHECK_LOGGING:'true'},4000)
 let realtimeReady=false
 for(let i=0;i<120;i++){
  if(cancelled)throw Error('STAGING_CANCELLED')
  try{
   const ready=await fetch(realtime+'/api/tenants/realtime-dev/health',{headers:{Authorization:'Bearer '+anon}})
   if(ready.ok&&sql("select to_regclass('realtime.messages') is not null and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null")==='t'){realtimeReady=true;break}
  }catch{}
  await pause(500)
 }
 if(!realtimeReady)throw Error('STAGING_REALTIME_NOT_READY')
 stage='application schema';sql(baselineTransaction())
 const contract=JSON.parse(fs.readFileSync(new URL('../supabase/bootstrap/contract.json',import.meta.url)))
 for(const file of migrationFiles().filter(f=>f.version>contract.through))sql(migrationTransaction(file))
 sql("notify pgrst,'reload schema';notify pgrst,'reload config'")
 await pause(1000);await wait(rest+'/')
 if(requireStatus(await request(rest,'/rpc/application_auth_ready',anon,{}),200)!==true)throw Error('STAGING_MFA_GATE_FAILED');proof.database=true
 stage='authentication and isolation'
 const userPassword=crypto.randomBytes(24).toString('base64url')
 const create=async name=>requireStatus(await request(auth,'/admin/users',service,{email:name+'@example.invalid',password:userPassword,email_confirm:true}),200)
 const first=await create('first'),second=await create('second')
 const signin=async name=>requireStatus(await request(auth,'/token?grant_type=password',anon,{email:name+'@example.invalid',password:userPassword}),200)
 const signed=await signin('first'),other=await signin('second');proof.authentication=Boolean(first.id&&second.id&&signed.access_token)
 const wid=requireStatus(await request(rest,'/rpc/ensure_default_workspace',signed.access_token,{}),200)
 const own=requireStatus(await request(rest,'/workspaces?select=id&id=eq.'+wid,signed.access_token),200)
 const foreign=requireStatus(await request(rest,'/workspaces?select=id&id=eq.'+wid,other.access_token),200)
 if(own.length!==1||foreign.length!==0)throw Error('STAGING_USER_ISOLATION_FAILED');proof.isolation=true
 stage='MFA'
 const factor=requireStatus(await request(auth,'/factors',signed.access_token,{factor_type:'totp',issuer:'Pomodolist staging'}),200)
 const challenge=requireStatus(await request(auth,`/factors/${factor.id}/challenge`,signed.access_token,{}),200)
 const verified=requireStatus(await request(auth,`/factors/${factor.id}/verify`,signed.access_token,{challenge_id:challenge.id,code:otp(factor.totp.secret)}),200)
 const blocked=await request(rest,'/workspaces?select=id',signed.access_token)
 if(blocked.status!==403||blocked.data.code!=='MFA_REQUIRED')throw Error('STAGING_MFA_NOT_ENFORCED')
 requireStatus(await request(rest,'/workspaces?select=id',verified.access_token),200);proof.mfa=true
 stage='encrypted vault writes'
 const bindings=await request(rest,'/rpc/ensure_module_bindings',verified.access_token,{wid})
 if(![200,204].includes(bindings.status))throw Error('STAGING_VAULT_BINDING_FAILED')
 const acknowledgement=await request(rest,'/rpc/vault_acknowledge',verified.access_token,{})
 if(![200,204].includes(acknowledgement.status))throw Error('STAGING_VAULT_ACK_FAILED')
 const source=ts.transpileModule(fs.readFileSync(new URL('../src/lib/vaultCrypto.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
 const vault=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
 const sealed=await vault.createRecoverableVault('synthetic staging vault password')
 const vaultId=requireStatus(await request(rest,'/rpc/vault_import',verified.access_token,{wid,new_name:'Staging',metadata:sealed.metadata,notes:[]}),200)
 const renamed=requireStatus(await request(rest,'/rpc/vault_rename',verified.access_token,{sid:vaultId,expected_version:1,new_name:'Renamed'}),200)
 const noteId=crypto.randomUUID(),payload={...await vault.encryptVaultValue(sealed.key,{title:'Encrypted staging proof'},vaultId+':'+noteId),key_id:vault.vaultKeyId(sealed.metadata)}
 const saved=requireStatus(await request(rest,'/rpc/vault_note_save',verified.access_token,{sid:vaultId,nid:noteId,payload,expected_version:null,expected_session_version:renamed.version}),200)
 if(saved.title!=='Encrypted note'||(await vault.decryptVaultValue(sealed.key,saved.encrypted_payload,vaultId+':'+noteId)).title!=='Encrypted staging proof')throw Error('STAGING_VAULT_CIPHERTEXT_FAILED')
 const forbidden=await request(rest,'/rpc/vault_note_save',other.access_token,{sid:vaultId,nid:crypto.randomUUID(),payload,expected_version:null,expected_session_version:renamed.version})
 if(![400,403].includes(forbidden.status)||forbidden.data?.message!=='ACCESS_DENIED')throw Error('STAGING_VAULT_OWNERSHIP_FAILED')
 const rawWrite=await request(rest,'/secure_notes?id=eq.'+noteId,verified.access_token,{title:'must be rejected'},'PATCH')
 if(rawWrite.status!==403||requireStatus(await request(rest,'/rpc/application_vault_writes_ready',anon,{}),200)!==true)throw Error('STAGING_VAULT_DIRECT_WRITE_ALLOWED')
 proof.vault=true
 stage='Realtime privacy smoke'
 const third=await create('third'),thirdSigned=await signin('third')
 docker(['exec',id+'-client','mkdir','-p','/tmp/pomodolist-realtime/node_modules/@supabase'])
 for(const pkg of ['@supabase/realtime-js','@supabase/phoenix','tslib']){
  docker(['cp',path.resolve('node_modules',pkg),id+'-client:/tmp/pomodolist-realtime/node_modules/'+pkg])
 }
 docker(['cp',path.resolve('scripts/check-chat-realtime-fixture.cjs'),id+'-client:/tmp/pomodolist-realtime/check-chat-realtime-fixture.cjs'])
 const realtimeProof=JSON.parse(docker(['exec','-i',id+'-client','node','/tmp/pomodolist-realtime/check-chat-realtime-fixture.cjs'],JSON.stringify({rest,websocket:'ws://realtime-dev.supabase-realtime:4000/socket',anon,a:{id:first.id,token:verified.access_token},b:{id:second.id,token:other.access_token},c:{id:third.id,token:thirdSigned.access_token}})))
 if(!['privateSignal','recipientOnly','reconnect','scopeRevoked','notification','presence'].every(k=>realtimeProof[k]===true))throw Error('STAGING_REALTIME_INCOMPLETE')
 const transportIds=realtimeProof.transportIds
 if(!Array.isArray(transportIds)||transportIds.length>1000||transportIds.some(id=>!(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))))throw Error('STAGING_REALTIME_BAD_TRANSPORT_ID')
 if(transportIds.length){
  const values=transportIds.map(id=>"'"+id+"'::uuid").join(',')
  const found=sql("select count(distinct id) from realtime.messages where id in ("+values+") and private and event='changed' and (payload='{}'::jsonb or payload=jsonb_build_object('id',id))")
  if(Number(found)!==transportIds.length)throw Error('STAGING_REALTIME_TRANSPORT_ID_NOT_VERIFIED')
 }
 // Verify the actual stored event content for these private namespaces, including events not observed by sockets.
 if(sql("select count(*) from realtime.messages where (topic like 'chat-user-v2:%' or topic like 'social-user-v2:%' or topic like 'focus-user-v2:%') and (not private or (payload is distinct from '{}'::jsonb and payload is distinct from jsonb_build_object('id',id)))")!=='0')throw Error('STAGING_REALTIME_APPLICATION_PAYLOAD_EXPOSED')
 delete realtimeProof.transportIds
 proof.realtime={...realtimeProof,transportIdsVerified:transportIds.length}
 stage='Storage round trip'
 requireStatus(await request(storage,'/bucket',service,{id:'restore-check',name:'restore-check',public:false}),200)
 const bytes=crypto.randomBytes(1024),object='/object/restore-check/proof.bin'
 const uploaded=await fetch(storage+object,{method:'POST',headers:{Authorization:'Bearer '+service,'Content-Type':'application/octet-stream'},body:bytes,signal:AbortSignal.timeout(15000)})
 if(!uploaded.ok)throw Error('STAGING_STORAGE_UPLOAD_FAILED')
 const downloaded=await fetch(storage+object,{headers:{Authorization:'Bearer '+service},signal:AbortSignal.timeout(15000)})
 if(!downloaded.ok||!Buffer.from(await downloaded.arrayBuffer()).equals(bytes))throw Error('STAGING_STORAGE_RESTORE_FAILED')
 const denied=await fetch(storage+object,{headers:{Authorization:'Bearer '+anon},signal:AbortSignal.timeout(15000)})
 if(denied.ok)throw Error('STAGING_PRIVATE_STORAGE_EXPOSED');proof.storage=true
 if(archive){
  stage='encrypted backup assets'
  if(process.platform!=='win32')throw Error('WINDOWS_DPAPI_REQUIRED')
  const extracted=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.resolve('scripts/read-backup-assets.ps1'),'-ArchivePath',path.resolve(archive)],{encoding:'utf8',windowsHide:true,maxBuffer:100000000})
  if(extracted.status!==0)throw Error('BACKUP_ASSETS_UNAVAILABLE')
  const records=JSON.parse(extracted.stdout).records,buckets=new Set()
  if(!Array.isArray(records)||records.length>10000)throw Error('INVALID_BACKUP_ASSETS')
  for(const record of records){
   if(!/^[a-zA-Z0-9._-]{1,100}$/.test(record.bucket)||typeof record.path!=='string'||record.path.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('INVALID_BACKUP_PATH')
   if(!buckets.has(record.bucket)){requireStatus(await request(storage,'/bucket',service,{id:record.bucket,name:record.bucket,public:false}),200);buckets.add(record.bucket)}
   const objectPath='/object/'+encodeURIComponent(record.bucket)+'/'+record.path.split('/').map(encodeURIComponent).join('/')
   const content=Buffer.from(record.base64,'base64');record.base64=''
   try{
    const upload=await fetch(storage+objectPath,{method:'POST',headers:{Authorization:'Bearer '+service,'Content-Type':record.contentType||'application/octet-stream'},body:content})
    if(!upload.ok)throw Error('BACKUP_ASSET_UPLOAD_FAILED')
    const download=await fetch(storage+objectPath,{headers:{Authorization:'Bearer '+service}})
    if(!download.ok||crypto.createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex')!==record.sha256)throw Error('BACKUP_ASSET_RESTORE_FAILED')
   }finally{content.fill(0)}
  }
  proof.backupAssetsRestored=records.length
 }
 if(!['database','authentication','isolation','mfa','vault','storage','realtime'].every(key=>proof[key]))throw Error('STAGING_INCOMPLETE')
}catch(error){
 proof.failedStage=stage;proof.error=/^(STAGING_[A-Z0-9_]+|WINDOWS_DPAPI_REQUIRED|BACKUP_[A-Z_]+|INVALID_BACKUP_[A-Z_]+)$/.test(error.message)?error.message:'STAGING_UNEXPECTED_FAILURE'
 const safe=text=>text.replaceAll(password,'[redacted]').replaceAll(secret,'[redacted]').replaceAll(service,'[redacted]').replaceAll(anon,'[redacted]').replace(/eyJ[A-Za-z0-9_.-]+/g,'[token]').slice(-2000)
 proof.diagnostic=archive?'Diagnostics suppressed while reading a private backup':safe(diagnostic)
 proof.services={}
 for(const name of ['auth','storage','realtime-dev'])if(!archive&&containers.includes(id+'-'+name)){
  const logs=spawnSync('docker',['logs','--tail','5',id+'-'+name],{encoding:'utf8',windowsHide:true});proof.services[name]=safe((logs.stdout||'')+(logs.stderr||''))
 }
 process.exitCode=1
}
finally{
 let cleaned=true
 for(const container of containers.reverse())try{
  const found=spawnSync('docker',['inspect','--format','{{index .Config.Labels "pomodolist.check"}}',container],{encoding:'utf8',windowsHide:true})
  if(found.status!==0&&/No such (object|container)/i.test(found.stderr))continue
  if(found.status!==0||found.stdout.trim()!==id)throw Error('CLEANUP_OWNERSHIP_MISMATCH');docker(['rm','--force','--volumes',container])
 }catch{cleaned=false}
 if(networkCreated)try{if(docker(['network','inspect','--format','{{index .Labels "pomodolist.check"}}',id])!==id)throw Error('CLEANUP_OWNERSHIP_MISMATCH');docker(['network','rm',id])}catch{cleaned=false}
 const resolved=path.resolve(directory);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith(id+'-'))fs.rmSync(resolved,{recursive:true,force:true});else cleaned=false
 proof.cleaned=cleaned;if(!cleaned)process.exitCode=1
 console.log(JSON.stringify(proof))
}
