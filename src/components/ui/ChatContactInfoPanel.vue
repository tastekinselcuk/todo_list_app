<template>
  <div class="fixed inset-0 z-[85] flex bg-background/45" :class="mobile ? 'items-end justify-center' : 'justify-end'" @click.self="$emit('close')" @keydown.esc.stop="$emit('close')">
    <aside ref="panelEl" role="dialog" aria-modal="true" :aria-label="copy.heading" class="flex w-full flex-col overflow-y-auto bg-card shadow-xl" :data-mobile-contact-sheet="mobile ? 'true' : undefined" :data-sheet-state="mobile ? sheetGesture.state.value : undefined" :data-sheet-dragging="mobile && sheetGesture.dragging.value ? true : undefined" :style="mobile ? sheetGesture.style.value : undefined" @touchstart="mobile && sheetGesture.touchStart($event)" @touchmove="mobile && sheetGesture.touchMove($event)" @touchend="mobile && sheetGesture.touchEnd($event)" @touchcancel="mobile && sheetGesture.abort()" @click.capture="mobile && sheetGesture.captureClick($event)" :class="mobile ? 'mobile-contact-sheet max-h-[90dvh] rounded-t-3xl border border-border/60 pb-[env(safe-area-inset-bottom)] overscroll-contain' : 'h-dvh max-w-[24rem] border-l border-border/60'" @keydown.tab="trapTab">
      <button v-if="mobile" type="button" data-sheet-grip class="mobile-sheet-grip" :aria-label="sheetGesture.state.value==='expanded' ? t('mobile.collapseSheet') : t('mobile.expandSheet')" :aria-expanded="sheetGesture.state.value==='expanded'" @click="sheetGesture.toggle" @pointerdown="sheetGesture.pointerStart" @pointermove="sheetGesture.pointerMove" @pointerup="sheetGesture.pointerEnd" @pointercancel="sheetGesture.abort"><span class="mobile-sheet-handle" aria-hidden="true" /></button>
      <header class="sticky top-0 z-10 flex items-center gap-3 border-b border-border/50 bg-card p-4" data-sheet-drag-header>
        <button ref="closeEl" type="button" class="min-h-11 min-w-11 rounded-lg p-2 hover:bg-muted" :aria-label="copy.close" @click="$emit('close')"><X class="h-4 w-4"/></button>
        <h2 class="text-sm font-semibold">{{ copy.heading }}</h2>
      </header>
      <div :class="mobile ? 'mobile-sheet-content' : 'contents'">
      <section class="flex flex-col items-center gap-2 border-b border-border/50 p-5 text-center">
        <button v-if="conversation.avatar_url" type="button" class="h-20 w-20 overflow-hidden rounded-full bg-muted focus-visible:ring-2 focus-visible:ring-primary" :aria-label="copy.photo" :title="copy.photo" @click="$emit('photo')">
          <img :src="conversation.avatar_url" :alt="conversation.title" class="h-full w-full object-cover"/>
        </button>
        <span v-else class="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-muted text-2xl font-semibold">
          {{ conversation.title.slice(0, 2).toUpperCase() }}
        </span>
        <h3 class="max-w-full break-words text-base font-semibold">{{ conversation.title }}</h3>
        <p v-if="conversation.peer_username" class="text-xs text-muted-foreground">@{{ conversation.peer_username }}</p>
        <p v-if="profile?.bio" class="max-w-full break-words text-sm">{{ profile.bio }}</p>
        <p role="status" class="min-h-4 text-xs text-muted-foreground">{{ pending ? copy.loading : !profile ? copy.unavailable : '' }}</p>
        <button type="button" :disabled="pending || !profile || profile.id !== conversation.peer_user_id" class="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50" @click="emitProfile">{{ copy.profile }}</button>
      </section>
      <section class="grid gap-2 border-b border-border/50 p-4 text-sm">
        <button type="button" class="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-muted" @click="$emit('search')"><span>{{ copy.search }}</span><Search class="h-4 w-4"/></button>
        <button type="button" class="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-muted disabled:opacity-60" :disabled="mutePending" :aria-label="shownMuted ? copy.unmute : copy.mute" @click="$emit('mute')"><span>{{ shownMuted ? copy.unmute : copy.mute }}</span><BellOff v-if="shownMuted" class="h-4 w-4" aria-hidden="true"/><Bell v-else class="h-4 w-4" aria-hidden="true"/></button>
      </section>
      <section class="p-4"><slot>
        <h3 class="text-sm font-semibold">{{ copy.shared }}</h3>
        <p class="mt-2 text-xs text-muted-foreground">{{ copy.sharedHint }}</p>
        <ul class="mt-2 space-y-2 text-xs">
          <li v-for="link in links" :key="link"><a :href="link" target="_blank" rel="noopener noreferrer" class="block break-all text-primary underline">{{ link }}</a></li>
        </ul>
      </slot></section>
      </div>
    </aside>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { X, Search, Bell, BellOff } from 'lucide-vue-next'
import type { ChatConversation, ChatMessage } from '@/stores/chat'
import type { PublicProfile } from '@/stores/profile'
import { useProfileStore } from '@/stores/profile'
import { useI18n } from 'vue-i18n'
import { useMobileSheet } from '@/features/mobile/useMobileSheet'
const props = withDefaults(defineProps<{ conversation: ChatConversation; messages: ChatMessage[]; muted?: boolean; mutePending?: boolean; mobile?: boolean }>(), { muted: undefined })
const emit = defineEmits<{ close: []; profile:[id:string]; search:[]; mute:[]; photo:[] }>()
const store = useProfileStore()
const { locale,t } = useI18n()
const panelEl=ref<HTMLElement>()
const sheetGesture=useMobileSheet(panelEl,()=>emit('close'))
const profile = ref<PublicProfile|null>(null)
const pending = ref(false)
const closeEl = ref<HTMLButtonElement>()
const shownMuted = computed(() => props.muted ?? props.conversation.muted)
let generation = 0
const copy = computed(()=>locale.value==='tr' ? {
  heading:'Kişi bilgisi',photo:'Profil fotoğrafını büyüt',close:'Kapat',profile:'Profili görüntüle',loading:'Profil yükleniyor…',unavailable:'Profil bilgisi şu anda görüntülenemiyor.',
  search:'Mesajlarda ara',mute:'Bildirimleri sessize al',unmute:'Bildirim sesini aç',shared:'Medya, bağlantılar ve dosyalar',sharedHint:'Bu konuşmada yüklenmiş mesajlardan bağlantılar.'
} : {
  heading:'Contact info',photo:'Enlarge profile photo',close:'Close',profile:'View profile',loading:'Loading profile…',unavailable:'Profile details are unavailable.',
  search:'Search messages',mute:'Mute notifications',unmute:'Unmute notifications',shared:'Media, links and files',sharedHint:'Links from loaded messages in this conversation.'
})
const links = computed(()=>Array.from(new Set(props.messages.filter(m=>m.conversation_id===props.conversation.id).flatMap(m=>m.body.match(/https?:\/\/[^\s<>"']+/g)||[]))).slice(0,50))
function emitProfile(){if(profile.value && !pending.value && profile.value.id===props.conversation.peer_user_id)emit('profile',profile.value.id)}
watch([()=>props.conversation.id,()=>props.conversation.peer_user_id], async ()=>{
  const token=++generation, id=props.conversation.peer_user_id, name=props.conversation.peer_username
  profile.value=null; pending.value=true
  try {
    if(!id)return
    const found=await store.getPublicProfile(id)
    // Refuse mismatching IDs; never route to an unverified or fabricated identity.
    if(token===generation && found.profile?.id===id) profile.value=found.profile
    else if(token===generation && !found.profile && name){
      const byName=await store.getPublicProfileByUsername(name)
      if(token===generation && byName.profile?.id===id) profile.value=byName.profile
    }
  } catch { /* Keep the explicit profile action unavailable on failures. */ } finally {if(token===generation)pending.value=false}
},{immediate:true})
let trigger: HTMLElement|null = null
function trapTab(event: KeyboardEvent) {
  if (!props.mobile) return
  const dialog = event.currentTarget as HTMLElement
  const targets = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')).filter(el => el.getClientRects().length > 0)
  const first=targets[0], last=targets[targets.length-1]
  if(!first || !last){event.preventDefault();return}
  if(event.shiftKey && dialog.ownerDocument.activeElement===first){event.preventDefault();last.focus()}
  else if(!event.shiftKey && dialog.ownerDocument.activeElement===last){event.preventDefault();first.focus()}
}
onMounted(()=>{
  const active=closeEl.value?.ownerDocument.activeElement
  trigger=active && 'focus' in active ? active as HTMLElement : null
  void nextTick(()=>closeEl.value?.focus())
})
onBeforeUnmount(()=>{generation++; if(props.mobile)void nextTick(()=>{if(trigger?.isConnected && !trigger.ownerDocument.querySelector('[aria-modal="true"]'))trigger.focus()})})
</script>

<style scoped>
[data-mobile-contact-sheet="true"] button { min-height:44px; min-width:44px; }
</style>
