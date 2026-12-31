const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'),ts=require('typescript')
const fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const modulePromise=import('../scripts/prepare-mobile-links.mjs')
// Synthetic data used only in unit tests. No asserted ownership or actual
// association/signing: all generated fixture files are removed in finally.
const fixture={
  origin:'https://fixture-mobile-links-unit.net',
  androidPackage:'app.pomodolist.mobile',iosBundleId:'app.pomodolist.mobile',
  androidSha256:'0123456789abcdef112233445566778899aabbccddeeff00778899aabbccddee',
  iosTeamId:'F1X7U2R3E4',confirmVerifiedIdentities:true,
}
function load(file,deps={}){
  const exports={}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,URL,URLSearchParams,require:k=>deps[k]||require(k)})
  return exports
}
const router=load('src/lib/appRouter.ts',{'./username':load('src/lib/username.ts')})
const native=load('src/lib/nativeAuthLinks.ts',{'./appRouter':router})
test('preparation refuses default, ambiguous domains, ids, placeholders, bad fingerprints and paths',async()=>{
 const {validateReleaseInputs}=await modulePromise
 for(const changes of [
   {confirmVerifiedIdentities:false},{origin:undefined},{origin:'http://owner.net'},
   {origin:'https://owner.net:443'},{origin:'https://owner.net/x'},
   {origin:'https://owner.net/?x=1'},{origin:'https://owner.net/#x'},
   {origin:'https://person@owner.net'},{origin:'https://*owner.net'},
   {origin:'https://localhost'},{origin:'https://127.0.0.1'},{origin:'https://owner.test'},
   {origin:'https://example.com'},{origin:'https://owner.net.'},{origin:'https://a..owner.net'},
   {androidPackage:'app.other.release'},{iosBundleId:'app.other.release'},
   {androidSha256:'ABC'},{androidSha256:'0'.repeat(64)},{androidSha256:'7z'.repeat(32)},
   {iosTeamId:'ABCDEFGHIJ'},{iosTeamId:'1234'},{iosTeamId:'AAAAAAAAAA'},
   {outName:'../public'},{outName:'/tmp/release'},{outName:'.'},
 ])assert.throws(()=>validateReleaseInputs({...fixture,...changes}))
 const validated=validateReleaseInputs(fixture)
 assert.equal(validated.origin,fixture.origin)
 assert.equal(validated.androidSha256.split(':').length,32)
 assert.equal(native.verifiedOrigin(validated.origin),validated.origin)
})
test('generated native release association paths match canonical app router and exact callback; do not include action routes',async()=>{
 const {buildReleaseFiles,CALLBACK_PATH,CONTENT_PATHS,PROFILE_PREFIXES}=await modulePromise
 const {files}=buildReleaseFiles(fixture)
 const storage={getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}}
 const runtime=native.createNativeAuthLinks({origin:fixture.origin,authEnabled:false,supabaseUrl:'https://fixture.invalid',storage,storageKey:'test',open:async()=>{},close:async()=>{}})
 assert.equal(runtime.callback,fixture.origin+CALLBACK_PATH)
 const manifest=files['android-release/AndroidManifest.xml']
 const exact=[...manifest.matchAll(/android:path="([^"]+)"/g)].map(m=>m[1])
 const prefixes=[...manifest.matchAll(/android:pathPrefix="([^"]+)"/g)].map(m=>m[1])
 assert.deepEqual(exact,[CALLBACK_PATH,...CONTENT_PATHS]);assert.deepEqual(prefixes,PROFILE_PREFIXES)
 assert.equal([...manifest.matchAll(/android:autoVerify="true"/g)].length,exact.length+prefixes.length)
 assert.doesNotMatch(manifest,/android:scheme="http"|android:path="\/\*"|android:pathPrefix="\/"|android:path="\/(?:search|trash)"/)
 for(const routePath of CONTENT_PATHS){
   const parsed=router.parseAppPath(routePath)
   assert.ok(parsed,routePath);assert.equal(router.buildAppPath(parsed),routePath)
   assert.notEqual(parsed.action,'search');assert.notEqual(parsed.action,'trash')
   assert.equal((await runtime.handle(fixture.origin+routePath,null,async()=>{throw Error('unexpected auth')})).kind,'ignored')
   assert.equal((await runtime.handle(fixture.origin+routePath,'fixture-account',async()=>{throw Error('unexpected auth')})).kind,'content')
 }
 const apple=JSON.parse(files['.well-known/apple-app-site-association'])
 assert.deepEqual(apple.applinks.details[0].appIDs,[fixture.iosTeamId+'.'+fixture.iosBundleId])
 assert.deepEqual(apple.applinks.details[0].components.map(x=>x['/']),[CALLBACK_PATH,...CONTENT_PATHS,...PROFILE_PREFIXES.map(p=>p+'*')])
 const android=JSON.parse(files['.well-known/assetlinks.json'])
 assert.equal(android.length,1);assert.deepEqual(android[0].relation,['delegate_permission/common.handle_all_urls'])
 assert.equal(android[0].target.package_name,fixture.androidPackage)
 assert.equal(android[0].target.sha256_cert_fingerprints[0].split(':').length,32)
 assert.match(files['ios-release/AppLinks.entitlements'],/applinks:fixture-mobile-links-unit\.net/)
 assert.match(files['native-link-options.env.example'],/VITE_NATIVE_AUTH_ENABLED=false/)
 // The checked-in main defaults remain unlinked; upload requires manual release review.
 assert.doesNotMatch(fs.readFileSync('android/app/src/main/AndroidManifest.xml','utf8'),/autoVerify|BROWSABLE/)
 assert.doesNotMatch(fs.readFileSync('ios/App/App.xcodeproj/project.pbxproj','utf8'),/CODE_SIGN_ENTITLEMENTS/)
})
test('release files are isolated under a new local folder; no overwrite, public tree, or symlink destination',async()=>{
 const {prepareRelease}=await modulePromise
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'mobile-link-unit-'))
 const external=await fsp.mkdtemp(path.join(os.tmpdir(),'mobile-link-external-'))
 try{
   const out=await prepareRelease({...fixture,outName:'unit-release'},root)
   assert.equal(out,path.join(await fsp.realpath(root),'.local','unit-release'))
   assert.equal(await fsp.readFile(path.join(out,'.well-known','assetlinks.json'),'utf8').then(s=>JSON.parse(s).length),1)
   await assert.rejects(prepareRelease({...fixture,outName:'unit-release'},root),/EEXIST/)
   assert.deepEqual(await fsp.readdir(root),['.local'])
   await fsp.rm(path.join(root,'.local'),{recursive:true,force:true})
   await fsp.symlink(external,path.join(root,'.local'),'dir')
   await assert.rejects(prepareRelease(fixture,root),/Refusing symlink/)
   assert.deepEqual(await fsp.readdir(external),[])
 }finally{await fsp.rm(root,{recursive:true,force:true});await fsp.rm(external,{recursive:true,force:true})}
})
test('CLI refuses non-attested run and exposes release preparation help',()=>{
 assert.throws(()=>execFileSync(process.execPath,['scripts/prepare-mobile-links.mjs'],{stdio:'pipe'}),err=>err.status===1)
 const help=execFileSync(process.execPath,['scripts/prepare-mobile-links.mjs','--help'],{encoding:'utf8'})
 assert.match(help,/does not verify or publish/)
})

test('platform-only preparation requires no enrollment or guessed identifiers for the other OS',async()=>{
 const {buildReleaseFiles}=await modulePromise
 const android=buildReleaseFiles({...fixture,platform:'android',iosBundleId:undefined,iosTeamId:undefined})
 assert.ok(android.files['.well-known/assetlinks.json'])
 assert.equal(android.files['.well-known/apple-app-site-association'],undefined)
 assert.equal(android.files['ios-release/AppLinks.entitlements'],undefined)
 const ios=buildReleaseFiles({...fixture,platform:'ios',androidPackage:undefined,androidSha256:undefined})
 assert.ok(ios.files['.well-known/apple-app-site-association'])
 assert.equal(ios.files['.well-known/assetlinks.json'],undefined)
 assert.equal(ios.files['android-release/AndroidManifest.xml'],undefined)
 assert.throws(()=>buildReleaseFiles({...fixture,platform:'android'}))
 assert.throws(()=>buildReleaseFiles({...fixture,platform:'unknown'}))
})
