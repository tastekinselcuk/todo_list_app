// Only private, temporary app-owned cache paths are used for native export.
// Public documents/storage permissions and automatic upload are not needed.
export const TRANSFER_ROOT='pomodolist-transfers'
export const TRANSFER_MAX_BYTES=10*1024*1024
export const TRANSFER_CLEANUP_DELAY=90_000
export const TRANSFER_STALE_AGE=15*60_000
const ID=/^\d{13}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const MIME_EXTENSIONS:Record<string,readonly string[]>={
  'image/jpeg':['jpg','jpeg'],'image/png':['png'],'image/webp':['webp'],'image/gif':['gif'],
  'application/pdf':['pdf'],'text/plain':['txt'],'text/html':['html','htm'],'application/json':['json'],
  'text/csv':['csv'],'application/octet-stream':['bin','pvault','txt']
}
type TransferOptions={nativeMime?:string;isCurrent?:()=>boolean;rel?:string}
export interface NativeTransferDependencies {
  write(path:string,base64:string):Promise<string>
  share(uri:string):Promise<void>
  list():Promise<{name:string;type:'file'|'directory'}[]>
  remove(path:string):Promise<void>
  clipboard(text:string,sensitive:boolean):Promise<void>
  now?:()=>number
  uuid?:()=>string
  later?:(action:()=>void,delay:number)=>unknown
}
export function sanitizeTransferName(filename:string,mime:string):string{
  const baseMime=mime.toLowerCase().split(';')[0].trim()
  const extensions=MIME_EXTENSIONS[baseMime]
  if(!extensions)throw Error('TRANSFER_INVALID_TYPE')
  // Strip separators/control/bidi characters and path traversal. Retain
  // Unicode letters and numbers, but never preserve an executable extension.
  let name=filename.normalize('NFC').replace(/[^\p{L}\p{N}_. -]/gu,'_').replace(/\.{2,}/g,'.').replace(/^[.\s]+|[.\s]+$/g,'')
  const dot=name.lastIndexOf('.')
  const ext=dot>0?name.slice(dot+1).toLowerCase():''
  name=(dot>0?name.slice(0,dot):name).slice(0,96).replace(/[.\s]+$/g,'')||'export'
  const allowed=extensions.includes(ext)?ext:extensions[0]
  return name+'.'+allowed
}
async function toBase64(blob:Blob){
  const bytes=new Uint8Array(await blob.arrayBuffer())
  const chunks:string[]=[]
  for(let i=0;i<bytes.length;i+=32768)chunks.push(String.fromCharCode(...bytes.subarray(i,i+32768)))
  return btoa(chunks.join(''))
}
export function createNativeTransferAdapter(deps:NativeTransferDependencies){
  const now=deps.now||Date.now, uuid=deps.uuid||(()=>crypto.randomUUID()), later=deps.later||setTimeout
  const active=new Set<string>()
  let sharing=false
  async function clear(path:string){try{await deps.remove(path)}catch{/* Cache cleanup retries on next native startup/resume. */}}
  async function cleanup(){
    let entries:Awaited<ReturnType<NativeTransferDependencies['list']>>
    try{entries=await deps.list()}catch{return}
    for(const entry of entries){
      // Never delete caller supplied paths, non-owned cache or current file.
      if(entry.type!=='directory'||!ID.test(entry.name)||active.has(entry.name))continue
      const created=Number(entry.name.slice(0,13))
      if(Number.isFinite(created)&&now()-created>=TRANSFER_STALE_AGE)await clear(TRANSFER_ROOT+'/'+entry.name)
    }
  }
  async function download(blob:Blob,filename:string,options:TransferOptions={}){
    if(sharing)throw Error('TRANSFER_BUSY')
    if(!blob.size||blob.size>TRANSFER_MAX_BYTES)throw Error('TRANSFER_TOO_LARGE')
    const name=sanitizeTransferName(filename,options.nativeMime||blob.type||'application/octet-stream')
    const id=String(now()).padStart(13,'0')+'-'+uuid()
    if(!ID.test(id))throw Error('TRANSFER_UNAVAILABLE')
    const directory=TRANSFER_ROOT+'/'+id
    const current=options.isCurrent||(()=>true)
    let granted=false
    sharing=true;active.add(id)
    try{
      if(!current())throw Error('TRANSFER_CANCELLED')
      await cleanup()
      const data=await toBase64(blob)
      if(!current())throw Error('TRANSFER_CANCELLED')
      const uri=await deps.write(directory+'/'+name,data)
      if(typeof uri!=='string'||!uri.startsWith('file://')||!current())throw Error('TRANSFER_CANCELLED')
      // The OS chooser is opened solely by the existing user export click.
      // No destination, provider or automatic sharing is selected by the app.
      await deps.share(uri)
      granted=true
    }catch{
      throw Error('TRANSFER_UNAVAILABLE')
    }finally{
      sharing=false
      // On success a receiving Android app can open the granted URI after
      // the chooser resolves. Allow it a short read window. Failed/cancelled
      // operations clean immediately; killed/backgrounded processes are
      // covered by stale cleanup on startup/resume.
      if(granted)later(()=>{active.delete(id);void clear(directory)},TRANSFER_CLEANUP_DELAY)
      else{active.delete(id);await clear(directory)}
    }
  }
  async function copy(text:string,sensitive=false){
    if(typeof text!=='string'||text.length>TRANSFER_MAX_BYTES)throw Error('CLIPBOARD_UNAVAILABLE')
    try{await deps.clipboard(text,sensitive)}catch{throw Error('CLIPBOARD_UNAVAILABLE')}
  }
  return {download,copy,cleanup}
}
