<template>
 <section class="space-y-3 text-xs" :aria-label="tr?'Paylaşılan içerikler':'Shared content'">
 <h3 class="font-semibold">{{ tr?'Medya ve dosyalar':'Media and files' }}</h3>
 <ChatAttachmentItem v-for="attachment in attachments" :key="attachment.id" :attachment="attachment"/>
 <p v-if="!attachments.length&&!busy" class="text-muted-foreground">{{ tr?'Dosya yok.':'No files.' }}</p>
 <button v-if="more" type="button" class="underline" :disabled="busy" @click="load(true)">{{ tr?'Daha fazla':'More' }}</button>
 <p v-if="failed" role="alert">{{ tr?'Dosyalar yüklenemedi.':'Could not load files.' }}</p>
 <h3 class="font-semibold">{{ tr?'Bağlantılar (yüklenen mesajlar)':'Links (loaded messages)' }}</h3>
 <a v-for="link in links" :key="link" :href="link" target="_blank" rel="noopener noreferrer" class="block truncate underline">{{link}}</a>
 <p v-if="!links.length" class="text-muted-foreground">{{ tr?'Bağlantı yok.':'No links.' }}</p>
 </section>
</template>
<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {useI18n} from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import type {ChatMessage} from '@/stores/chat'
import {listChatAttachments,type ChatAttachment} from '@/lib/chatAttachments'
import ChatAttachmentItem from './ChatAttachmentItem.vue'
const props=defineProps<{conversationId:string;messages?:ChatMessage[]}>()
const {locale}=useI18n();const tr=computed(()=>locale.value==='tr');const auth=useAuthStore()
const attachments=ref<ChatAttachment[]>([]),busy=ref(false),failed=ref(false),more=ref(false)
const links=computed(()=>[...new Set((props.messages??[]).filter(m=>m.conversation_id===props.conversationId).flatMap(m=>m.body.match(/https?:\/\/[^\s<>"']+/g)??[]))].filter(s=>{try{return ['http:','https:'].includes(new URL(s).protocol)}catch{return false}}))
let generation=0
async function load(append=false){const g=++generation;busy.value=true;failed.value=false;try{const rows=await listChatAttachments(props.conversationId,null,append?attachments.value[attachments.value.length-1]:undefined);if(g!==generation)return;attachments.value=append?[...attachments.value,...rows]:rows;more.value=rows.length===100}catch{if(g===generation){attachments.value=[];failed.value=true}}finally{if(g===generation)busy.value=false}}
watch(()=>[props.conversationId,auth.user?.id],()=>{attachments.value=[];more.value=false;void load()},{immediate:true})
onBeforeUnmount(()=>{generation++})
</script>
