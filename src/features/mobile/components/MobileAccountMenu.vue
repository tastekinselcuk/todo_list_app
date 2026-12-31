<template>
  <div class="mobile-account-actions">
    <slot />
    <NotificationCenter :mobile="true" />
    <button type="button" class="mobile-account-trigger mobile-icon" :aria-label="t('account.menuLabel')" aria-haspopup="dialog" :aria-expanded="opened" aria-controls="mobile-account-sheet" @click="open">
      <span class="mobile-avatar"><img v-if="avatar" :src="avatar" alt="" /><template v-else>{{ initials }}</template></span>
    </button>
  </div>
  <Teleport to="body">
    <dialog ref="sheet" id="mobile-account-sheet" class="mobile-sheet" :data-sheet-state="sheetGesture.state.value" :data-sheet-dragging="sheetGesture.dragging.value ? true : undefined" :style="sheetGesture.style.value" @touchstart="sheetGesture.touchStart" @touchmove="sheetGesture.touchMove" @touchend="sheetGesture.touchEnd" @touchcancel="sheetGesture.abort" @click.capture="sheetGesture.captureClick" @cancel.prevent="sheetGesture.cancel" aria-labelledby="mobile-account-title" @click="backdrop" @close="onSheetClosed">
      <button type="button" data-sheet-grip class="mobile-sheet-grip" :aria-label="sheetGesture.state.value==='expanded' ? t('mobile.collapseSheet') : t('mobile.expandSheet')" :aria-expanded="sheetGesture.state.value==='expanded'" @click="sheetGesture.toggle" @pointerdown="sheetGesture.pointerStart" @pointermove="sheetGesture.pointerMove" @pointerup="sheetGesture.pointerEnd" @pointercancel="sheetGesture.abort"><span class="mobile-sheet-handle" aria-hidden="true" /></button>
      <header class="mobile-sheet-header" data-sheet-drag-header><h2 id="mobile-account-title">{{ t('account.menuLabel') }}</h2><button type="button" class="mobile-icon" :aria-label="t('common.close')" @click="close"><X :size="22" /></button></header>
      <div class="mobile-sheet-content">
        <div class="mobile-profile-card">
          <button type="button" class="mobile-avatar mobile-avatar-large" :disabled="!avatar" :aria-label="t('mobile.enlargePhoto')" @click="preview"><img v-if="avatar" :src="avatar" alt="" /><template v-else>{{ initials }}</template></button>
          <h3>{{ name || t('account.title') }}</h3><p v-if="profile.profile?.username">@{{ profile.profile.username }}</p><p v-if="sheetGesture.state.value==='expanded' && profile.profile?.bio" class="mobile-profile-bio">{{ profile.profile.bio }}</p>
        </div>
        <button class="mobile-module" type="button" @click="choose('profile')"><UserRound :size="21" />{{ t('account.viewProfile') }}<ChevronRight :size="17" class="ml-auto" /></button>
        <button class="mobile-module" type="button" @click="choose('settings')"><SlidersHorizontal :size="21" />{{ t('app.settings') }}<ChevronRight :size="17" class="ml-auto" /></button>
        <button class="mobile-module text-destructive" type="button" @click="choose('logout')"><LogOut :size="21" />{{ t('app.signOut') }}</button>
      </div>
    </dialog>
  </Teleport>
</template>
<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMobileSheet } from '../useMobileSheet'
import { UserRound,SlidersHorizontal,LogOut,X,ChevronRight } from 'lucide-vue-next'
import NotificationCenter from '@/components/ui/NotificationCenter.vue'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import { accountInitials,accountName,openProfilePhotoPreview,validAvatarUrl } from '@/lib/accountProfile'
const emit=defineEmits<{profile:[];settings:[];logout:[]}>()
const {t}=useI18n(),auth=useAuthStore(),profile=useProfileStore()
const sheet=ref<HTMLDialogElement>(),opened=ref(false)
const sheetGesture=useMobileSheet(sheet,close)
function onSheetClosed(){opened.value=false;sheetGesture.reset()}
const name=computed(()=>accountName(auth.user)),initials=computed(()=>accountInitials(name.value))
const avatar=computed(()=>validAvatarUrl(profile.profile?.avatar_url||auth.user?.avatarUrl||profile.cachedAvatarFor?.(auth.user?.id)))
function open(){if(!sheet.value?.open){sheetGesture.reset();sheet.value?.showModal();opened.value=true}}
function close(){sheet.value?.close();onSheetClosed()}
function backdrop(e:MouseEvent){if(e.target===sheet.value)close()}
function choose(action:'profile'|'settings'|'logout'){close();if(action==='profile')emit('profile');else if(action==='settings')emit('settings');else emit('logout')}
function preview(){if(!avatar.value)return;close();openProfilePhotoPreview({url:avatar.value,name:name.value||t('account.title'),subtitle:profile.profile?.username?'@'+profile.profile.username:undefined})}
watch(()=>auth.user?.id,close)
</script>

<style src="../sheet.css"></style>
