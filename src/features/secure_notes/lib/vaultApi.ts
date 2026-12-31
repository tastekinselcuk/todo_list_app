import { supabase } from '@/lib/supabase'
export async function vaultSecurity(payload: Record<string, unknown>) {
  const {data,error} = await supabase.functions.invoke('vault-security',{body:payload})
  if(error){
    const response=error.context
    const failure=response instanceof Response?await response.json().catch(()=>null):null
    throw Error(failure?.error||'UNAVAILABLE')
  }
  if(data?.error)throw Error(data.error)
  return data
}
export async function downloadVaultFile(content:string,filename:string,isCurrent?:()=>boolean){
  if(isCurrent&&!isCurrent())return
  const blob=new Blob([content],{type:'application/octet-stream'})
  if(typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true){
    const {downloadBlob}=await import('@/lib/mobileTransfer')
    await downloadBlob(blob,filename,{nativeMime:filename.endsWith('.txt')?'text/plain':'application/octet-stream',isCurrent})
  }else{
    const url=URL.createObjectURL(blob),anchor=document.createElement('a')
    anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
}
