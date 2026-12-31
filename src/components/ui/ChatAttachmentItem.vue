<template>
  <div class="my-1 flex min-w-0 items-center gap-2 rounded-lg border border-current/20 p-2 text-xs">
    <span class="min-w-0 flex-1 break-all">{{ attachment.file_name }} <small class="opacity-70">({{ Math.ceil(attachment.byte_size/1024) }} KB)</small></span>
    <button v-if="image" type="button" :disabled="busy" class="underline" @click="open(true)">{{ tr ? 'Gör' : 'View' }}</button>
    <button type="button" :disabled="busy" class="underline" @click="open(false)">{{ tr ? 'İndir' : 'Download' }}</button>
    <span v-if="failed" role="alert">{{ tr ? 'Dosya açılamadı.' : 'Cannot open file.' }}</span>
    <Teleport to="body"><div v-if="preview" role="dialog" aria-modal="true" class="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4" @click.self="close" @keydown.esc="close">
      <div class="relative max-h-full max-w-full"><button type="button" class="absolute right-2 top-2 rounded bg-black px-3 py-2 text-white" @click="close">{{ tr ? 'Kapat' : 'Close' }}</button><img :src="preview" :alt="attachment.file_name" class="max-h-[85vh] max-w-[90vw] object-contain" /></div>
    </div></Teleport>
  </div>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { downloadChatAttachment,type ChatAttachment } from '@/lib/chatAttachments'
import { useAuthStore } from '@/stores/auth'
const props=defineProps<{attachment:ChatAttachment}>()
const auth=useAuthStore();const {locale}=useI18n();const tr=computed(()=>locale.value==='tr')
const busy=ref(false),failed=ref(false),preview=ref('')
const image=computed(()=>['image/jpeg','image/png','image/webp','image/gif'].includes(props.attachment.mime_type))
let generation=0
function close(){ if(preview.value) URL.revokeObjectURL(preview.value);preview.value='' }
watch(()=>auth.user?.id,()=>{generation++;busy.value=false;failed.value=false;close()})
watch(()=>props.attachment.id,()=>{generation++;busy.value=false;failed.value=false;close()})
onBeforeUnmount(()=>{generation++;close()})
async function open(view:boolean){
 const g=++generation;busy.value=true;failed.value=false
 try{
 const data=await downloadChatAttachment(props.attachment)
 if(g!==generation)return
 if(view && image.value){close();preview.value=URL.createObjectURL(new Blob([data],{type:props.attachment.mime_type}));return}
 const blob=new Blob([data],{type:'application/octet-stream'})
 if(typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true){
 const {downloadBlob}=await import('@/lib/mobileTransfer')
 if(g!==generation)return
 await downloadBlob(blob,props.attachment.file_name,{nativeMime:props.attachment.mime_type,rel:'noopener',isCurrent:()=>g===generation})
 }else{
 const url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download=props.attachment.file_name;a.rel='noopener';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 }catch {if(g===generation)failed.value=true}
 finally{if(g===generation)busy.value=false}
}
</script>
