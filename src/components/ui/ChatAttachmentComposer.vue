<template>
 <div class="relative">
  <input ref="picker" type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain" @change="choose" />
  <button type="button" :disabled="disabled||busy||!!file" class="rounded-xl p-2 text-muted-foreground hover:bg-muted" :aria-label="tr?'Dosya ekle':'Attach file'" @click="picker?.click()"><Paperclip class="h-4 w-4" /></button>
  <div v-if="file" class="absolute bottom-12 left-0 z-20 w-60 space-y-2 rounded-xl border bg-card p-3 text-xs shadow-lg" role="status">
   <p class="break-all">{{ file.name }}</p><p>{{ status }}</p>
   <button type="button" :disabled="busy" class="mr-2 rounded bg-primary px-2 py-1 text-primary-foreground" @click="send">{{ tr?'Gönder / tekrar dene':'Send / retry' }}</button>
   <button type="button" :disabled="busy" @click="cancel">{{ tr?'İptal':'Cancel' }}</button>
  </div>
 </div>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref } from 'vue'
import { Paperclip } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { cleanupChatAttachment,reserveChatAttachment,sendChatAttachment,uploadChatAttachment,validateChatAttachment } from '@/lib/chatAttachments'
const props=defineProps<{conversationId:string;disabled?:boolean}>()
const emit=defineEmits<{sent:[]}>()
const auth=useAuthStore();const {locale}=useI18n();const tr=computed(()=>locale.value==='tr')
const picker=ref<HTMLInputElement>(),file=ref<File>(),busy=ref(false),status=ref('')
let reservation='', uploaded=false, active=true,uid=''
function choose(e:Event){const input=e.target as HTMLInputElement;file.value=input.files?.[0];input.value='';status.value='';reservation='';uploaded=false;uid=auth.user?.id ?? ''}
async function cancel(){if(reservation && auth.user?.id===uid) await cleanupChatAttachment(reservation).catch(()=>{});file.value=undefined;reservation='';uploaded=false}
onBeforeUnmount(()=>{active=false;if(!busy.value)void cancel()})
async function send(){
 if(!file.value||busy.value||props.disabled||auth.user?.id!==uid)return
 busy.value=true
 try{
 validateChatAttachment(file.value)
 if(!reservation) reservation=await reserveChatAttachment(props.conversationId,file.value)
 if(!active||auth.user?.id!==uid)throw new Error('SESSION_CHANGED')
 if(!uploaded){try{await uploadChatAttachment(reservation,file.value);uploaded=true}catch(uploadError){try{await sendChatAttachment(reservation);file.value=undefined;reservation='';emit('sent');return}catch{throw uploadError}}}
 if(!active||auth.user?.id!==uid)throw new Error('SESSION_CHANGED')
 await sendChatAttachment(reservation)
 file.value=undefined;reservation='';uploaded=false;emit('sent')
 }catch {status.value=tr.value?'Dosya gönderilemedi. Desteklenen dosyalar: görsel, PDF, TXT (en fazla 10 MB).':'Could not send. Supported: image, PDF, TXT (max 10 MB).'}
 finally{busy.value=false;if(!active)void cancel()}
}
</script>
