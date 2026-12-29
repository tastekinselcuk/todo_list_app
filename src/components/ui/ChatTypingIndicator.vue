<template>
 <div class="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
   <span role="status" aria-live="polite">{{ count>0 ? (tr?'Yazıyor…':'Typing…') : '' }}</span>
   <label class="flex items-center gap-1"><input v-model="enabled" type="checkbox" />{{ tr?'Yazıyor bilgimi paylaş':'Share typing status' }}</label>
 </div>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
const props=defineProps<{conversationId:string;text:string;disabled?:boolean}>()
const {locale}=useI18n();const tr=computed(()=>locale.value==='tr');const auth=useAuthStore()
const enabled=ref(false),count=ref(0);let lastInput=0,lastSent=0,active=false,generation=0,uid='',cid=''
watch(()=>props.text,()=>{lastInput=Date.now()})
function stop(){if(active&&uid===auth.user?.id)void supabase.rpc('set_chat_typing',{p_conversation_id:cid,p_active:false});active=false}
watch(()=>[props.conversationId,auth.user?.id,props.disabled],()=>{stop();generation++;count.value=0;uid=auth.user?.id??'';cid=props.conversationId;lastInput=0;lastSent=0;enabled.value=false},{immediate:true})
watch(enabled,()=>{if(!enabled.value)stop()})
let pending=false
async function tick(){if(pending||!uid||props.disabled||document.visibilityState==='hidden'){stop();count.value=0;return};pending=true;const g=generation
 try{const now=Date.now();if(enabled.value&&props.text.trim()&&now-lastInput<4000){if(now-lastSent>=3000){lastSent=now;active=true;await supabase.rpc('set_chat_typing',{p_conversation_id:cid,p_active:true})}}else stop()
 const {data}=await supabase.rpc('count_chat_typing',{p_conversation_id:cid});if(g===generation)count.value=typeof data==='number'?data:0
 }finally{pending=false}
}
const timer=setInterval(()=>void tick().catch(()=>{}),3000)
onBeforeUnmount(()=>{generation++;clearInterval(timer);stop()})
</script>
