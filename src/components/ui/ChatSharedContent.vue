<template>
 <section class="space-y-3 text-xs" :aria-label="tr?'Paylaşılan içerikler':'Shared content'">
 <h3 class="font-semibold">{{ tr?'Medya ve dosyalar':'Media and files' }}</h3>
 <ChatAttachmentItem v-for="attachment in attachments" :key="attachment.id" :attachment="attachment"/>
 <p v-if="!attachments.length&&!busy" class="text-muted-foreground">{{ tr?'Dosya yok.':'No files.' }}</p>
 <button v-if="more" type="button" class="underline" :disabled="busy" @click="load(true)">{{ tr?'Daha fazla':'More' }}</button>
 <p v-if="failed" role="alert">{{ tr?'Dosyalar yüklenemedi.':'Could not load files.' }}</p>
 <h3 class="font-semibold">{{ tr?'Bağlantılar (yüklenen mesajlar)':'Links (loaded messages)' }}</h3>
 <div v-for="link in links" :key="link.url" class="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-2.5 py-2 hover:bg-muted/40">
   <a :href="link.url" :title="link.url" target="_blank" rel="noopener noreferrer" class="flex min-w-0 flex-1 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-primary">
     <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Link2 class="h-4 w-4"/></span>
     <span class="min-w-0 flex-1"><span class="block truncate font-medium">{{link.domain}}</span><span class="block truncate text-[11px] text-muted-foreground">{{link.url}}</span></span>
     <ExternalLink class="h-3.5 w-3.5 shrink-0 text-muted-foreground"/>
   </a>
   <button type="button" :aria-label="tr?'Bağlantıyı kopyala':'Copy link'" :title="tr?'Bağlantıyı kopyala':'Copy link'" @click="copyLink(link.url)" class="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Check v-if="copied===link.url" class="h-4 w-4"/><Copy v-else class="h-4 w-4"/></button>
 </div>
 <p v-if="copyFailed" role="status" class="text-muted-foreground">{{tr?'Kopyalanamadı; bağlantının adresini tarayıcıdan kopyalayabilirsiniz.':'Could not copy; you can copy the address from your browser.'}}</p>
 <p v-if="!links.length" class="text-muted-foreground">{{ tr?'Bağlantı yok.':'No links.' }}</p>
 </section>
</template>
<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {useI18n} from 'vue-i18n'
import {Check,Copy,ExternalLink,Link2} from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import type {ChatMessage} from '@/stores/chat'
import {listChatAttachments,type ChatAttachment} from '@/lib/chatAttachments'
import ChatAttachmentItem from './ChatAttachmentItem.vue'
const props=defineProps<{conversationId:string;messages?:ChatMessage[]}>()
const {locale}=useI18n();const tr=computed(()=>locale.value==='tr');const auth=useAuthStore()
const attachments=ref<ChatAttachment[]>([]),busy=ref(false),failed=ref(false),more=ref(false)
const links=computed(()=>[...new Set((props.messages??[]).filter(m=>m.conversation_id===props.conversationId).flatMap(m=>m.body.match(/https?:\/\/[^\s<>"']+/g)??[]))].flatMap(s=>{try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?[{url:u.href,domain:u.hostname}]:[]}catch{return []}}))
const copied=ref(''),copyFailed=ref(false)
let copyTimer:ReturnType<typeof setTimeout>|undefined
async function copyLink(url:string){clearTimeout(copyTimer); copyFailed.value=false;try{await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(url):navigator.clipboard.writeText(url));copied.value=url;copyTimer=setTimeout(()=>copied.value='',1600)}catch{copyFailed.value=true}}
let generation=0
async function load(append=false){const g=++generation;busy.value=true;failed.value=false;try{const rows=await listChatAttachments(props.conversationId,null,append?attachments.value[attachments.value.length-1]:undefined);if(g!==generation)return;attachments.value=append?[...attachments.value,...rows]:rows;more.value=rows.length===100}catch{if(g===generation){attachments.value=[];failed.value=true}}finally{if(g===generation)busy.value=false}}
watch([()=>props.conversationId,()=>auth.user?.id],()=>{attachments.value=[];more.value=false;void load()},{immediate:true})
onBeforeUnmount(()=>{generation++;clearTimeout(copyTimer)})
</script>
