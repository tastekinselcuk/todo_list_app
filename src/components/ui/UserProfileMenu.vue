<template>
  <div data-user-profile :inert="!visible && !open" class="profile-host fixed right-2.5 z-[60] flex items-center gap-2" :class="{ 'profile-hidden': !visible && !open, 'profile-docked': docked, 'profile-attached': attached, 'profile-embedded':embedded }" :style="embedded ? undefined : { top: attached ? `${(headerOffset ?? workspaceHeaderHeight) - workspaceHeaderHeight + (workspaceHeaderHeight - 40) / 2}px` : '10px' }" @focusin="emit('reveal')" @keydown.esc.stop.prevent="close(true)">
    <slot />
    <NotificationCenter />
    <div ref="account" class="relative">
    <button ref="trigger" type="button" class="profile-trigger inline-flex h-10 items-center gap-1.5 rounded-full border border-border/60 bg-card/80 p-1 pr-2 shadow-sm backdrop-blur-xl transition-colors hover:bg-muted/80 disabled:opacity-50" :aria-label="avatarUrl ? t('account.menuLabel') : t('account.menuLabel') + ' · ' + initials" aria-haspopup="menu" :aria-expanded="open" aria-controls="profile-menu" :disabled="auth.accountBusy" @click="open ? close(true) : show()" @keydown.down.prevent="show()" @keydown.up.prevent="show(true)">
      <span aria-hidden="true" class="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
        <img v-if="avatarUrl" :src="avatarUrl" :alt="name || t('account.title')" class="h-full w-full object-cover" />
        <template v-else>{{ initials }}</template>
      </span>
      <ChevronDown class="h-3 w-3 text-muted-foreground transition-transform" :class="{ 'rotate-180': open }" />
    </button>
    <Transition name="profile-menu">
      <div v-if="open" id="profile-menu" role="menu" :aria-label="t('account.menuLabel')" class="absolute right-0 mt-2 w-60 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-2xl border border-border/60 bg-card p-1.5 shadow-[0_12px_36px_rgb(0,0,0,0.12)]" @keydown="handleKey">
        <div role="presentation" class="flex items-center gap-2.5 border-b border-border/40 px-2.5 pb-3 pt-2">
          <button
            type="button"
            class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-primary transition-transform"
            :class="avatarUrl ? 'cursor-zoom-in hover:scale-105' : ''"
            :title="avatarUrl ? 'Profil fotoğrafını büyüt' : undefined"
            @click="previewAvatar"
          >
            <img v-if="avatarUrl" :src="avatarUrl" :alt="name || t('account.title')" class="h-full w-full object-cover" />
            <template v-else>{{ initials }}</template>
          </button>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ name || t('account.title') }}</p>
            <p v-if="profileStore.profile?.username" class="mt-0.5 truncate font-mono text-[11px] text-primary/90">@{{ profileStore.profile.username }}</p>
            <p class="mt-0.5 truncate text-xs text-muted-foreground">{{ auth.user?.email }}</p>
          </div>
        </div>
        <button ref="profileButton" type="button" role="menuitem" class="profile-item mt-1" @click="select('profile')"><UserRound class="h-4 w-4 text-muted-foreground" />{{ t('account.viewProfile') }}<ArrowUpRight class="ml-auto h-3.5 w-3.5 text-muted-foreground/60" /></button>
        <button ref="settingsButton" type="button" role="menuitem" class="profile-item" @click="select('settings')"><SlidersHorizontal class="h-4 w-4 text-muted-foreground" />{{ t('app.settings') }}</button>
        <button ref="logoutButton" type="button" role="menuitem" class="profile-item text-muted-foreground hover:!bg-destructive/5 hover:!text-destructive" @click="select('logout')"><LogOut class="h-4 w-4" />{{ t('app.signOut') }}</button>
      </div>
    </Transition>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUpRight, ChevronDown, LogOut, SlidersHorizontal, UserRound } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { workspaceHeaderHeight } from '@/lib/navigationScroll'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import NotificationCenter from '@/components/ui/NotificationCenter.vue'
import { accountInitials, accountName, openProfilePhotoPreview, validAvatarUrl } from '@/lib/accountProfile'
const props = defineProps<{ visible: boolean; docked: boolean; activeView: string; attached?: boolean; headerOffset?: number; embedded?:boolean }>()
const emit = defineEmits<{ profile: []; settings: []; edit: []; logout: []; reveal: [] }>()
const auth = useAuthStore(), profileStore = useProfileStore(), { t } = useI18n()
const account = ref<HTMLElement>(), trigger = ref<HTMLButtonElement>()
const profileButton = ref<HTMLButtonElement>(), settingsButton = ref<HTMLButtonElement>(), logoutButton = ref<HTMLButtonElement>()
const open = ref(false)
const name = computed(() => accountName(auth.user)), initials = computed(() => accountInitials(name.value))
const avatarUrl = computed(() => validAvatarUrl(profileStore.profile?.avatar_url || auth.user?.avatarUrl || profileStore.cachedAvatarFor?.(auth.user?.id)))
watch(() => auth.user?.id, (uid) => {
  if (uid && !profileStore.loaded) void profileStore.load?.()
}, { immediate: true })
function previewAvatar() {
  if (!avatarUrl.value) return
  close()
  openProfilePhotoPreview({
    url: avatarUrl.value,
    name: name.value || t('account.title'),
    subtitle: profileStore.profile?.username ? `@${profileStore.profile.username}` : auth.user?.email,
  })
}
async function show(last = false) {
  if (auth.accountBusy) return
  open.value = true
  emit('reveal')
  await nextTick()
  if (open.value) (last ? logoutButton.value : profileButton.value)?.focus()
}
function close(restore = false) { open.value = false; if (restore) trigger.value?.focus() }
function select(action: 'profile' | 'settings' | 'logout') {
  close(true)
  if (action === 'profile') {
    emit('profile')
    emit('edit')
  } else if (action === 'settings') {
    emit('settings')
  } else {
    emit('logout')
  }
}
function outside(event: PointerEvent) { if (!account.value?.contains(event.target as Node)) close() }
function focusOutside(event: FocusEvent) { if (!account.value?.contains(event.target as Node)) close() }
function handleKey(event: KeyboardEvent) {
  const items = [profileButton.value, settingsButton.value, logoutButton.value].filter(Boolean) as HTMLButtonElement[]
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
}
watch(() => [props.activeView, auth.user?.id], () => close())
onMounted(() => { document.addEventListener('pointerdown', outside); document.addEventListener('focusin', focusOutside) })
onBeforeUnmount(() => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', focusOutside) })
</script>

<style scoped>
.profile-host { transition: top 260ms cubic-bezier(.22,1,.36,1), transform 220ms ease, opacity 180ms ease; }
.profile-hidden { transform: translateY(-7rem); opacity: 0; pointer-events: none; }
.profile-attached,.profile-attached.profile-hidden { transform:none; transition:opacity 180ms ease; }
@media (max-width: 639px) {
  .profile-docked { right: .75rem; }
  .profile-docked .profile-trigger { padding-right: .25rem; }
  .profile-docked .profile-trigger > svg { display: none; }
}
.profile-item { display: flex; width: 100%; align-items: center; gap: .65rem; padding: .65rem .6rem; border-radius: .65rem; font-size: .75rem; transition: background-color 150ms, color 150ms; }
.profile-item:hover { background: hsl(var(--muted) / .6); }
button:focus-visible { outline: 2px solid hsl(var(--primary) / .5); outline-offset: 2px; }
.profile-menu-enter-active, .profile-menu-leave-active { transition: opacity 140ms ease, transform 160ms cubic-bezier(.22,1,.36,1); transform-origin: top right; }
.profile-menu-enter-from, .profile-menu-leave-to { opacity: 0; transform: translateY(-4px) scale(.97); }
@media (prefers-reduced-motion: reduce) { .profile-host, .profile-menu-enter-active, .profile-menu-leave-active, button, svg { transition: none; } }

.profile-host.profile-embedded{position:relative;inset:auto;flex-shrink:0;transform:none}
</style>
