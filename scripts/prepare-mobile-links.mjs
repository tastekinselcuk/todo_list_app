#!/usr/bin/env node
import { mkdir, writeFile, lstat, realpath } from 'node:fs/promises'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

// Keep the local release package out of the web assets and actual native target.
// These are canonical read/navigation routes understood by appRouter.ts. Dynamic
// profile prefixes are additionally validated by nativeAuthLinks.ts at delivery.
// Never associate search/trash actions or arbitrary wildcard routes.
export const CALLBACK_PATH = '/auth/mobile-callback'
export const CONTENT_PATHS = Object.freeze([
  '/plans','/plans/daily','/plans/weekly','/plans/monthly','/plans/yearly',
  '/notes','/vault','/code','/tasks','/tasks/list','/tasks/board','/routines',
  '/learning','/learning/mistakes','/flashcards','/workout','/lists',
  '/finance','/finance/positions','/voice-rooms','/chat','/analytics',
  '/analytics/finance','/settings','/settings/security','/settings/social',
  '/settings/workspaces','/settings/modules','/settings/teams','/myprofile',
])
export const PROFILE_PREFIXES = Object.freeze(['/@','/u/'])
const CURRENT_BUNDLE = 'app.pomodolist.mobile'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function domainOrigin(raw) {
  // Strict ASCII fully-qualified host, explicit HTTPS; reject URL ambiguity
  // (credentials, ports, path, query, fragment, escaped/encoded or IP address).
  if (typeof raw !== 'string' || !/^https:\/\/[A-Za-z0-9.-]+\/?$/.test(raw)) throw Error('Use a verified owner HTTPS origin, without path, port, or credentials.')
  const u = new URL(raw)
  const host = u.hostname
  const labels = host.split('.')
  if (host.length > 253 || labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(labels.at(-1)) || labels.some(label => label.startsWith('xn--'))
    || /\.(?:localhost|local|internal|test|example|invalid)$/.test(host)
    || /^(?:example\.(?:com|org|net))$/.test(host)) throw Error('A real, verified, public owner domain is required.')
  return u.origin
}
function fingerprint(raw) {
  if (typeof raw !== 'string' || !/^(?:[a-f0-9]{64}|(?:[a-f0-9]{2}:){31}[a-f0-9]{2})$/i.test(raw)) throw Error('Provide the release signing certificate SHA-256 fingerprint (not a password or private key).')
  const hex = raw.replace(/:/g,'').toUpperCase()
  if (/^(..)(?:\1){31}$/.test(hex)) throw Error('Placeholder fingerprints are not allowed.')
  return hex.match(/../g).join(':')
}

export function validateReleaseInputs(input) {
  if (input.confirmVerifiedIdentities !== true) throw Error('Explicit owner attestation is required: verify the domain and actual app signing identities before preparing files.')
  const platform=input.platform||'both'
  if(!['both','android','ios'].includes(platform))throw Error('Choose android, ios, or both.')
  const android=platform!=='ios',ios=platform!=='android'
  if ((android&&input.androidPackage !== CURRENT_BUNDLE)||(ios&&input.iosBundleId !== CURRENT_BUNDLE)) throw Error('Identifiers must match the current native project. If the provisional identifier changes, align all native and Capacitor settings first.')
  if((!android&&(input.androidPackage||input.androidSha256))||(!ios&&(input.iosBundleId||input.iosTeamId)))throw Error('Provide signing identities only for the selected platform.')
  const origin = domainOrigin(input.origin)
  const team = input.iosTeamId
  if (ios&&(typeof team !== 'string' || !/^[A-Z0-9]{10}$/.test(team) || /^(.)\1{9}$/.test(team) || /^(?:ABCDEFGHIJ|0123456789|1234567890|TEAMID[A-Z0-9]*)$/.test(team))) throw Error('Provide the actual 10-character Apple Team ID from the verified distribution identity.')
  const outName=input.outName||'mobile-link-release'
  if(typeof outName!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(outName)||outName==='.'||outName==='..')throw Error('Output must be a new simple directory name under .local/.')
  return {platform,android,ios,origin,host:new URL(origin).hostname,androidPackage:android?input.androidPackage:null,androidSha256:android?fingerprint(input.androidSha256):null,iosBundleId:ios?input.iosBundleId:null,iosTeamId:ios?team:null,outName}
}
const json = value => JSON.stringify(value,null,2)+'\n'
function manifest(config) {
  const filter = (attr,path) => `        <intent-filter android:autoVerify="true">
          <action android:name="android.intent.action.VIEW" />
          <category android:name="android.intent.category.DEFAULT" />
          <category android:name="android.intent.category.BROWSABLE" />
          <data android:scheme="https" android:host="${config.host}" android:${attr}="${path}" />
        </intent-filter>`
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Opt-in RELEASE overlay, merge only after owning domain and signing verification. -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application>
    <activity android:name=".MainActivity">
${[CALLBACK_PATH,...CONTENT_PATHS].map(p=>filter('path',p)).concat(PROFILE_PREFIXES.map(p=>filter('pathPrefix',p))).join('\n')}
    </activity>
  </application>
</manifest>
`
}
function entitlements(config) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.developer.associated-domains</key>
  <array>
    <string>applinks:${config.host}</string>
  </array>
</dict>
</plist>
`
}
export function buildReleaseFiles(input) {
  const c=validateReleaseInputs(input)
  const appId=c.ios?`${c.iosTeamId}.${c.iosBundleId}`:null
  const content=[...CONTENT_PATHS,...PROFILE_PREFIXES.map(prefix=>prefix+'*')]
  const files={
    ...(c.android?{'.well-known/assetlinks.json':json([{
      relation:['delegate_permission/common.handle_all_urls'],
      target:{namespace:'android_app',package_name:c.androidPackage,sha256_cert_fingerprints:[c.androidSha256]},
    }]),'android-release/AndroidManifest.xml':manifest(c)}:{}),
    ...(c.ios?{'.well-known/apple-app-site-association':json({
      applinks:{details:[{appIDs:[appId],components:[
        {'/':CALLBACK_PATH,comment:'Exact native PKCE callback; app validates flow and parameters.'},
        ...content.map(path=>({'/':path,comment:'Authenticated content navigation only.'})),
      ]}]},
    }),
    'ios-release/AppLinks.entitlements':entitlements(c),
    'ios-release/AppLinks.release.xcconfig':`// Enable on the signed Release target only, after identity and profile verification.\nDEVELOPMENT_TEAM = ${c.iosTeamId}\nPRODUCT_BUNDLE_IDENTIFIER = ${c.iosBundleId}\nCODE_SIGN_ENTITLEMENTS = App/AppLinks.entitlements\n`}:{}),
    'native-link-options.env.example':`# Only in the native release build after association and callback verification.\nVITE_NATIVE_LINK_ORIGIN=${c.origin}\nVITE_NATIVE_AUTH_ENABLED=false\n# Enable only in a controlled native candidate after association and callback allowlist verification; ship only after provider + email PKCE acceptance tests.\n`,
    'release-checklist.txt':`LOCAL PREPARATION ONLY — NOTHING PUBLISHED OR ENABLED
Owner-attested origin: ${c.origin}
Callback allowlist: ${c.origin}${CALLBACK_PATH}
Platforms selected: ${c.platform}
Android id: ${c.androidPackage||'not selected'}
iOS id: ${appId||'not selected'}

1. Independently verify the domain is under the owner's control, package and bundle IDs are final, and the supplied Android certificate fingerprint is the actual install/distribution signing key (not an upload/debug key from a different identity). Verify the iOS app identifier and associated domains are included in the signed provisioning profile. These files validate input form only; they do not prove ownership or signing.
2. Review generated .well-known files for selected platforms; merge rather than overwrite any existing valid site associations. Publish only with explicit release approval. Serve them as direct HTTPS 200 responses, application/json, no redirects, without authentication, on the same exact host. Do not use this script as a deployment step.
3. For Android only, continue to use default builds with no native-link manifest/entitlements and no VITE_NATIVE_LINK_ORIGIN. After verified association, copy the Android release manifest into android/app/src/release/AndroidManifest.xml in a release checkout; leave src/main unchanged. Inspect merged Release manifest, signed artifact and path rules. Confirm android app links using actual device OS association status.
4. For iOS only, on an authorized Mac with Xcode, merge the generated associated-domains entitlement into the Release target's existing entitlements (do not replace unrelated entitlements); use the provided xcconfig values as reference and confirm final Release settings/signed entitlements. Do not change Debug or default project settings.
5. Review native-link-options.env.example. Set VITE_NATIVE_LINK_ORIGIN only in the opt-in native release environment. Leave VITE_NATIVE_AUTH_ENABLED=false until exact HTTPS callback is independently allowlisted in Supabase/provider console and the callback web fallback verified. Then enable auth only for a verified native release candidate. Never add a wildcard callback or custom unverified scheme; retain the existing web auth behavior.
6. Verify cold/warm callback for Google, GitHub, signup, recovery and email change with authorized test accounts; verify malformed/expired/duplicated/foreign callback rejection, verified account binding, cancel flow, offline/retry, existing web fallback and content links. Links never directly perform a workspace mutation.
7. Test opening approved routes (including public profile) in installed Android/iOS signed apps, signed-out behavior, wrong origin and invalid paths. Search/trash and arbitrary routes remain unassociated. Dynamic profile prefixes are narrowed by the runtime parser. Do not infer verified association from a successful local build.
8. Cost control: developer enrollment, hosted domain or paid provisioning is not part of this preparation; do not purchase anything without separate permission.

Official references:
https://developer.android.com/training/app-links/add-applinks
https://developer.android.com/training/app-links/configure-assetlinks
https://developer.android.com/training/app-links/verify-applinks
https://developer.apple.com/documentation/xcode/supporting-associated-domains
https://developer.apple.com/documentation/xcode/allowing-apps-and-websites-to-link-to-your-content
`,
  }
  return {config:c,files}
}

export async function prepareRelease(input, root=repo) {
  const {config,files}=buildReleaseFiles(input)
  // Only a new directory inside a non-symlink ignored local directory may be
  // created. No release tree, public assets, native source, or existing file
  // is written by this helper.
  const resolvedRoot=await realpath(root)
  const local=join(resolvedRoot,'.local')
  try{await mkdir(local,{mode:0o700})}catch(error){if(error.code!=='EEXIST')throw error}
  const info=await lstat(local)
  if(!info.isDirectory()||info.isSymbolicLink()||await realpath(local)!==local)throw Error('Refusing symlink/non-directory .local path.')
  const target=join(local,config.outName)
  await mkdir(target,{mode:0o700})
  for(const [path,body] of Object.entries(files)){
    const file=join(target,path)
    await mkdir(dirname(file),{recursive:true,mode:0o700})
    await writeFile(file,body,{flag:'wx',mode:0o600})
  }
  return target
}

const invoked = process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)
if(invoked){
  try{
    const {values}=parseArgs({strict:true,allowPositionals:false,options:{
      origin:{type:'string'},platform:{type:'string'},'android-package':{type:'string'},'android-sha256':{type:'string'},
      'ios-bundle-id':{type:'string'},'ios-team-id':{type:'string'},'confirm-verified-identities':{type:'boolean'},
      'out-name':{type:'string'},help:{type:'boolean'},
    }})
    if(values.help){
      console.log('Usage: node scripts/prepare-mobile-links.mjs --origin <verified HTTPS origin> [--platform android|ios|both] [--android-package <actual release package> --android-sha256 <distribution certificate SHA-256>] [--ios-bundle-id <actual bundle ID> --ios-team-id <verified Apple Team ID>] --confirm-verified-identities [--out-name <new local directory>]\nThis generates local-only files; it does not verify or publish a domain, change a build, sign an app, or buy enrollment.')
    }else{
      const target=await prepareRelease({origin:values.origin,platform:values.platform,androidPackage:values['android-package'],androidSha256:values['android-sha256'],iosBundleId:values['ios-bundle-id'],iosTeamId:values['ios-team-id'],confirmVerifiedIdentities:values['confirm-verified-identities'],outName:values['out-name']})
      console.log('Local review package prepared:',target,'(not enabled or published)')
    }
  }catch(error){
    console.error('Mobile link preparation refused:',error instanceof Error?error.message:'invalid input')
    process.exitCode=1
  }
}
