import { Capacitor, registerPlugin } from '@capacitor/core'
import { createNativeTransferAdapter, TRANSFER_ROOT } from './mobileTransferAdapter'
type Options={nativeMime?:string;isCurrent?:()=>boolean;rel?:string}

const sensitiveClipboard=registerPlugin<{copy(options:{value:string}):Promise<void>}>('SensitiveClipboard')
const native=createNativeTransferAdapter({
  async write(path,base64){
    const {Filesystem,Directory}=await import('@capacitor/filesystem')
    const result=await Filesystem.writeFile({path,data:base64,directory:Directory.Cache,recursive:true})
    return result.uri
  },
  async share(uri){
    const {Share}=await import('@capacitor/share')
    if(!(await Share.canShare()).value)throw Error('TRANSFER_UNAVAILABLE')
    await Share.share({files:[uri]})
  },
  async list(){
    const {Filesystem,Directory}=await import('@capacitor/filesystem')
    return (await Filesystem.readdir({path:TRANSFER_ROOT,directory:Directory.Cache})).files
  },
  async remove(path){
    const {Filesystem,Directory}=await import('@capacitor/filesystem')
    await Filesystem.rmdir({path,directory:Directory.Cache,recursive:true})
  },
  async clipboard(text,sensitive){
    if(sensitive){await sensitiveClipboard.copy({value:text});return}
    const {Clipboard}=await import('@capacitor/clipboard')
    await Clipboard.write({string:text,label:'Pomodolist'})
  },
})
export function copyText(text:string,options?:{sensitive?:boolean}):Promise<void>{
  if(Capacitor.isNativePlatform())return native.copy(text,options?.sensitive===true)
  return navigator.clipboard.writeText(text)
}

export async function downloadBlob(blob:Blob,filename:string,options:Options={}):Promise<void>{
  if(Capacitor.isNativePlatform())return native.download(blob,filename,options)
  if(options.isCurrent&&!options.isCurrent())return
  // Existing browser behavior: original filename, object URL, download
  // attribute, and revocation shortly afterward.
  const url=URL.createObjectURL(blob),anchor=document.createElement('a')
  anchor.href=url;anchor.download=filename
  if(options.rel)anchor.rel=options.rel
  anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export async function cleanupNativeTransfers(){
  if(Capacitor.isNativePlatform())await native.cleanup()
}
