<template>
  <Teleport to="body">
    <dialog ref="dialog" class="m-auto max-h-[85dvh] w-[min(94vw,28rem)] overflow-y-auto rounded-2xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/50"
      :aria-label="mode==='review'?labels.review:labels.report" @cancel.prevent="$emit('close')" @click.self="$emit('close')">
      <header class="flex items-center justify-between gap-3">
        <h2 class="text-base font-semibold">{{ mode==='review'?labels.review:labels.report }}</h2>
        <button type="button" class="rounded-lg p-2 hover:bg-muted" :aria-label="labels.close" @click="$emit('close')">×</button>
      </header>
      <p class="mt-2 truncate text-sm font-medium">{{ title }}</p>
      <template v-if="mode==='report'">
        <p class="mt-2 text-xs text-muted-foreground">{{ kind==='team'?labels.groupDisclosure:labels.directDisclosure }}</p>
        <form class="mt-4 space-y-3" @submit.prevent="submit">
          <label v-if="messageId" class="block text-xs">{{ labels.target }}
            <select v-model="target" class="mt-1 w-full rounded-lg border border-border bg-background p-2">
              <option value="message">{{ labels.message }}</option><option value="person">{{ labels.person }}</option>
            </select>
          </label>
          <label class="block text-xs">{{ labels.reason }}
            <select v-model="reason" required class="mt-1 w-full rounded-lg border border-border bg-background p-2">
              <option v-for="key in reasons" :key="key" :value="key">{{ labels.reasons[key] }}</option>
            </select>
          </label>
          <label class="block text-xs">{{ labels.note }} ({{ note.length }}/280)
            <textarea v-model="note" maxlength="280" rows="3" class="mt-1 w-full rounded-lg border border-border bg-background p-2"/>
          </label>
          <button class="w-full rounded-lg bg-primary p-2 text-sm text-primary-foreground disabled:opacity-50" :disabled="busy" type="submit">{{ labels.submit }}</button>
        </form>
      </template>
      <template v-else>
        <p class="mt-2 text-xs text-muted-foreground">{{ labels.reviewDisclosure }}</p>
        <button type="button" :disabled="busy" class="my-3 rounded-lg border border-border px-3 py-2 text-xs" @click="load">{{ labels.refresh }}</button>
        <p v-if="!rows.length&&!busy&&!error" class="text-sm">{{ labels.empty }}</p>
        <ul class="space-y-3">
          <li v-for="row in rows" :key="row.id" class="space-y-2 rounded-xl border border-border p-3 text-xs">
            <div class="flex items-center justify-between gap-2"><strong>{{ labels.reasons[row.reason] }}</strong><span>{{ labels.states[row.status] }}</span></div>
            <p>{{ row.target==='message'?labels.message:labels.person }} · {{ new Date(row.created_at).toLocaleString(locale) }}</p>
            <p class="break-all">{{ labels.subject }}: {{ members.find(member=>member.user_id===row.subject_user_id)?.display_name || row.subject_user_id }}</p>
            <p v-if="row.note" class="whitespace-pre-wrap break-words">{{ row.note }}</p>
            <button v-if="row.message_id" class="rounded-lg border border-border px-2 py-1" @click="$emit('message',row.message_id)">{{ labels.find }}</button>
            <div v-if="row.status==='open'" class="flex flex-wrap gap-2">
              <button :disabled="busy" class="rounded-lg bg-primary px-3 py-2 text-primary-foreground" @click="review(row.id,'reviewed')">{{ labels.done }}</button>
              <button :disabled="busy" class="rounded-lg border border-border px-3 py-2" @click="review(row.id,'dismissed')">{{ labels.dismiss }}</button>
            </div>
          </li>
        </ul>
      </template>
      <p v-if="error" role="alert" class="mt-3 text-xs text-destructive">{{ error }}</p>
      <p v-if="success" role="status" class="mt-3 text-xs text-primary">{{ success }}</p>
      <details class="mt-4 border-t border-border pt-3 text-xs">
        <summary class="cursor-pointer">{{ labels.diagnostics }}</summary>
        <p class="mt-1 text-muted-foreground">{{ labels.localOnly }}</p>
        <dl class="mt-2 grid grid-cols-2 gap-1"><template v-for="(value,name) in quality.counts" :key="name"><dt>{{ labels.events[name] }}</dt><dd>{{ value }}</dd></template></dl>
      </details>
    </dialog>
  </Teleport>
</template>
<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref,watch } from 'vue'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { getChatQualitySnapshot } from '@/lib/chatQuality'
const props=defineProps<{conversationId:string;kind:'dm'|'team';mode:'report'|'review';messageId?:string;title:string;locale:string;members:{user_id:string;display_name?:string}[]}>()
const emit=defineEmits<{close:[];message:[id:string]}>()
type Reason='spam'|'harassment'|'threat'|'fraud'|'other'
type Status='open'|'reviewed'|'dismissed'
type Row={id:string;target:'person'|'message';reason:Reason;note:string;status:Status;created_at:string;subject_user_id:string;message_id:string|null}
const reasons:Reason[]=['spam','harassment','threat','fraud','other']
const auth=useAuthStore(), dialog=ref<HTMLDialogElement>(),target=ref<'message'|'person'>(props.messageId?'message':'person'),reason=ref<Reason>('spam'),note=ref('')
const busy=ref(false),error=ref(''),success=ref(''),rows=ref<Row[]>([]),quality=ref(getChatQualitySnapshot())
let active=true,previous:Element|null=null
const labels=computed(()=>props.locale==='tr'?{
 report:'Bildir',review:'Grup bildirimlerini incele',close:'Kapat',groupDisclosure:'Bu bildirim, gruptaki yetkili yöneticilere iletilir. Bildiren hesabın kimliği gösterilmez. Notta kimlik veya özel bilgi paylaşmayın.',directDisclosure:'Bildiriminiz özel güvenlik kaydı olarak saklanır; şu an merkezi inceleme ekibi yoktur. İletişimi durdurmak için kişiyi engelleyebilirsiniz.',target:'Bildirilen',message:'Mesaj',person:'Kişi',reason:'Neden',note:'Açıklama (isteğe bağlı)',submit:'Bildirimi kaydet',reviewDisclosure:'Mevcut grup yetkisine göre yalnız bu gruptaki bildirimler. İnceleme durumunu değiştirmek mesajı silmez veya üyeyi uzaklaştırmaz.',refresh:'Yenile',empty:'Gösterilecek bildirim yok.',subject:'Bildirilen kişi',find:'Mesajı bul',done:'İncelendi',dismiss:'Reddet',diagnostics:'Oturum bağlantı özeti',localOnly:'Yalnız bu oturumdaki sayımlar. Gerçek cihaz teslimi veya uçtan uca gecikme değildir.',sent:'Bildirim kaydedildi.',failure:'İşlem tamamlanamadı. Grup erişiminizi ve bağlantınızı kontrol edin.',reasons:{spam:'Spam',harassment:'Taciz',threat:'Tehdit',fraud:'Dolandırıcılık',other:'Diğer'},states:{open:'Açık',reviewed:'İncelendi',dismissed:'Reddedildi'},events:{sendAccepted:'Sunucu kabulü',sendFailed:'Başarısız',retry:'Yeniden deneme',disconnect:'Bağlantı kesildi',reconnect:'Yeniden bağlandı',syncSucceeded:'Eşitleme başarılı',syncFailed:'Eşitleme başarısız'}
 }:{report:'Report',review:'Review group reports',close:'Close',groupDisclosure:'Current authorized group managers can review this report. Reporter identity is not shown. Avoid identifying or private information in the note.',directDisclosure:'This is stored as a private safety record; no central review team is currently configured. You can block the person to stop contact.',target:'Report target',message:'Message',person:'Person',reason:'Reason',note:'Optional note',submit:'Save report',reviewDisclosure:'Cases for this group only, based on current permissions. Review does not remove messages or members.',refresh:'Refresh',empty:'No reports to display.',subject:'Reported person',find:'Find message',done:'Reviewed',dismiss:'Dismiss',diagnostics:'Session connection summary',localOnly:'Counts for this session only, not device delivery or end-to-end latency.',sent:'Report saved.',failure:'Action failed. Check connectivity and current group access.',reasons:{spam:'Spam',harassment:'Harassment',threat:'Threat',fraud:'Fraud',other:'Other'},states:{open:'Open',reviewed:'Reviewed',dismissed:'Dismissed'},events:{sendAccepted:'Server accepted',sendFailed:'Failed',retry:'Retry',disconnect:'Disconnected',reconnect:'Reconnected',syncSucceeded:'Sync succeeded',syncFailed:'Sync failed'}})
async function submit(){if(busy.value)return;busy.value=true;error.value='';success.value='';try{
 const {error:rpcError}=await supabase.rpc('submit_chat_report',{p_conversation_id:props.conversationId,p_message_id:props.messageId||null,p_target:target.value,p_reason:reason.value,p_note:note.value});if(rpcError)throw rpcError
 if(active){success.value=labels.value.sent;note.value=''}
 }catch{if(active)error.value=labels.value.failure}finally{if(active)busy.value=false}}
async function load(){if(busy.value)return;busy.value=true;error.value='';try{const {data,error:rpcError}=await supabase.rpc('list_chat_reports',{p_conversation_id:props.conversationId,p_review:true});if(rpcError)throw rpcError;if(active)rows.value=Array.isArray(data)?data:[]}catch{if(active){rows.value=[];error.value=labels.value.failure}}finally{if(active)busy.value=false}}
async function review(id:string,status:'reviewed'|'dismissed'){if(busy.value)return;busy.value=true;error.value='';try{const {error:rpcError}=await supabase.rpc('review_chat_report',{p_report_id:id,p_status:status});if(rpcError)throw rpcError;if(active)rows.value=rows.value.map(row=>row.id===id?{...row,status}:row)}catch{if(active)error.value=labels.value.failure}finally{if(active)busy.value=false}}
onMounted(()=>{previous=document.activeElement;dialog.value?.showModal();if(props.mode==='review')void load()})
watch(()=>auth.user?.id,()=>emit('close'))
onBeforeUnmount(()=>{active=false;dialog.value?.close();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus()})
</script>
