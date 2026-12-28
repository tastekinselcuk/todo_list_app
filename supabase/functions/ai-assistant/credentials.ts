import type { AiProviderId, AiRuntimeCredentials, AiWriteMode } from './types.ts'

const providers: AiProviderId[] = ['gemini','openai','anthropic']
type Rpc = (name: string, params: Record<string, unknown>) => Promise<unknown>

function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
}
function bytes(encoded: string) {
  return Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
}
async function encryptionKey(secret: string | undefined): Promise<CryptoKey> {
  try {
    const raw=bytes(secret || '')
    if (raw.length !== 32) throw new Error()
    return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
  } catch {
    throw new Error('AI_CREDENTIAL_ENCRYPTION_REQUIRED')
  }
}
function aad(uid: string, provider: AiProviderId) {
  return new TextEncoder().encode(`pomodolist-ai-provider:v1:${uid}:${provider}`)
}
function masked(value: string): string {
  return '••••'+value.slice(-4)
}

export async function sealAiCredential(value: string, secret: string | undefined, uid: string, provider: AiProviderId): Promise<string> {
  const key=await encryptionKey(secret)
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(uid,provider)},key,new TextEncoder().encode(value))
  return `v1.${b64(iv)}.${b64(new Uint8Array(encrypted))}`
}
export async function openAiCredential(ciphertext: string, secret: string | undefined, uid: string, provider: AiProviderId): Promise<string> {
  const key=await encryptionKey(secret)
  try {
    const parts=ciphertext.split('.')
    if(parts.length!==3 || parts[0]!=='v1' || bytes(parts[1]).length!==12) throw new Error()
    const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(parts[1]),additionalData:aad(uid,provider)},key,bytes(parts[2]))
    return new TextDecoder().decode(value)
  } catch {
    throw new Error('AI_CREDENTIAL_DECRYPTION_FAILED')
  }
}

interface CredentialRow {
  provider: AiProviderId
  model: string
  write_mode: AiWriteMode
  api_keys?: Partial<Record<AiProviderId,string>>
  encrypted_keys?: Partial<Record<AiProviderId,string>>
  credential_revision?: number | null
}

/** All raw secrets remain in the authenticated Edge isolate only. A rollout
 * secret must already be provisioned before existing BYOK credentials can run.
 * Legacy keys are removed only after a locally verified round trip and atomic
 * revision-checked replacement. A failed migration never changes the old row. */
export async function resolveProtectedRuntimeCredentials(uid: string, secret: string | undefined, rpc: Rpc): Promise<AiRuntimeCredentials> {
  for(let attempt=0;attempt<3;attempt++){
    const row=(await rpc('ai_resolve_runtime_credentials',{uid}) || {
      provider:'gemini',model:'gemini-3.5-flash-lite',write_mode:'ask_before_write'
    }) as CredentialRow
    const keys: Partial<Record<AiProviderId,string>> = {}
    const ciphertexts: Partial<Record<AiProviderId,string>> = {}
    const hints: Partial<Record<AiProviderId,string>> = {}
    for(const provider of providers){
      const cipher=row.encrypted_keys?.[provider]
      const legacy=row.api_keys?.[provider]
      if(cipher) keys[provider]=await openAiCredential(cipher,secret,uid,provider)
      if(legacy){
        if(cipher && keys[provider]!==legacy) throw new Error('AI_CREDENTIAL_MIGRATION_CONFLICT')
        const verifiedCipher=cipher || await sealAiCredential(legacy,secret,uid,provider)
        if(await openAiCredential(verifiedCipher,secret,uid,provider)!==legacy) throw new Error('AI_CREDENTIAL_DECRYPTION_FAILED')
        ciphertexts[provider]=verifiedCipher
        hints[provider]=masked(legacy)
        keys[provider]=legacy
      }
    }
    if(Object.keys(ciphertexts).length){
      if(!Number.isSafeInteger(row.credential_revision)) throw new Error('AI_CREDENTIAL_MIGRATION_REQUIRED')
      const migrated=await rpc('ai_credentials_migrate_encrypted',{
        uid,expected_revision:row.credential_revision,ciphertexts,hints
      })
      if(migrated!==true) continue
    }
    return {
      provider:row.provider,model:row.model,write_mode:row.write_mode,
      api_key:keys[row.provider] || null,api_keys:keys,
    }
  }
  throw new Error('AI_CREDENTIAL_MIGRATION_CONFLICT')
}

export async function saveProtectedAiCredential(uid: string, input: Record<string,unknown>, secret: string | undefined, rpc: Rpc): Promise<Record<string,unknown>> {
  const provider=String(input.provider || '') as AiProviderId
  const model=String(input.model || '').trim()
  const write_mode=String(input.write_mode || '')
  const apiKey=typeof input.api_key==='string'?input.api_key.trim():''
  if(!providers.includes(provider) || model.length<1 || model.length>120 || !['ask_before_write','auto_apply'].includes(write_mode)
      || !/^[!-~]{8,512}$/.test(apiKey)) throw new Error('INVALID_AI_SETTINGS')
  const ciphertext=await sealAiCredential(apiKey,secret,uid,provider)
  if(await openAiCredential(ciphertext,secret,uid,provider)!==apiKey) throw new Error('AI_CREDENTIAL_DECRYPTION_FAILED')
  return await rpc('ai_credentials_store_encrypted',{uid,provider,model,write_mode,ciphertext,hint:masked(apiKey)}) as Record<string,unknown>
}
