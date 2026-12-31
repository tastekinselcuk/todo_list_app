<template>
  <div class="relative" ref="containerRef" @keydown="handleKeydown" @keydown.esc="event => { if (isOpen) { event.preventDefault(); event.stopPropagation(); close() } }">
    <button
      type="button"
      ref="triggerRef"
      :aria-label="ariaLabel"
      :aria-expanded="isOpen"
      :disabled="disabled"
      @mousedown="preserveFocus && $event.preventDefault()"
      @click="toggle"
      class="select-trigger appearance-none w-full flex items-center justify-between gap-2 cursor-pointer outline-none disabled:cursor-default disabled:opacity-50 transition-colors duration-200 truncate"
      :class="[
        sizeClasses,
        variantClasses,
        { 'select-trigger-open': isOpen }
      ]"
      :style="buttonStyle"
    >
      <slot name="value" :option="selectedOption"><span class="truncate text-left">{{ displayLabel }}</span></slot>
      <ChevronDown
        class="shrink-0 opacity-60 transition-transform duration-200"
        :class="[isOpen ? 'rotate-180' : '', iconSizeClass]"
      />
    </button>

    <Teleport :to="fallbackTarget || 'body'" :disabled="!mobileSurface || !floating || supportsPopover || !isOpen">
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 scale-95 translate-y-1"
      enter-to-class="opacity-100 scale-100 translate-y-0"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100 scale-100 translate-y-0"
      leave-to-class="opacity-0 scale-95 translate-y-1"
    >
      <div
        v-if="isOpen"
        ref="dropdownRef"
        :popover="floating && supportsPopover ? 'manual' : undefined"
        :data-mobile-popover-open="floating && !supportsPopover && isOpen ? 'true' : undefined" @pomodolist:mobile-popover-back="mobileBack"
        @toggle="syncPopover"
        class="select-menu absolute left-0 z-[9999] border border-border/60 bg-card overflow-hidden"
        :class="floating ? '' : openAbove ? 'bottom-full mb-1' : 'top-full mt-1'"
        :style="{ minWidth: dropdownMinWidth, ...floatingStyle }"
      >
        <div v-if="searchable" class="relative mx-1 mb-1 border-b border-border/40">
          <Search aria-hidden="true" class="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/70" />
          <input ref="searchRef" v-model="query" type="search" autocomplete="off" spellcheck="false" :aria-label="searchPlaceholder" :placeholder="searchPlaceholder" class="h-9 w-full min-w-0 bg-transparent pl-7 pr-2 text-xs font-normal text-foreground outline-none placeholder:text-muted-foreground/60" @keydown.enter.stop.prevent="selectFirstMatch" />
        </div>
        <div class="select-options max-h-[200px] overflow-y-auto custom-scrollbar" :style="floating ? {maxHeight:'min(200px, var(--select-menu-height))'} : undefined">
          <div
            v-for="option in filteredOptions"
            :key="option.value"
            class="flex items-center transition-colors duration-100 hover:bg-primary/10"
            :class="modelValue === option.value ? 'bg-primary/10' : ''"
          >
            <button
              type="button"
              :disabled="option.disabled"
              @mousedown="preserveFocus && $event.preventDefault()"
              @click="selectOption(option)"
              class="select-option min-w-0 flex-1 flex items-center gap-2 px-3 text-left text-sm font-medium transition-colors duration-100 hover:text-primary disabled:cursor-default disabled:opacity-40"
              :class="[
                modelValue === option.value
                  ? 'select-option-selected text-primary font-semibold'
                  : 'text-foreground',
                size === 'sm' ? 'py-1.5 text-xs' : 'py-2 text-sm'
              ]"
            >
              <div
                v-if="modelValue === option.value"
                class="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
              />
              <div v-else class="w-1.5 shrink-0" />
              <slot name="option" :option="option"><span class="truncate">{{ option.label }}</span></slot>
            </button>
            <button
              v-if="option.removable"
              type="button"
              data-select-remove
              :disabled="disabled || option.disabled"
              :aria-label="`${removeLabel}: ${option.label}`"
              :title="removeLabel"
              class="mr-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive/40 disabled:opacity-40"
              @mousedown="preserveFocus && $event.preventDefault()"
              @click.stop="removeOption(option)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
          <p v-if="!filteredOptions.length && (searchable || !actionLabel)" role="status" class="px-3 py-3 text-xs text-muted-foreground">{{ emptyText }}</p>
        </div>
        <div v-if="actionLabel" class="select-action-row">
          <button type="button" data-select-action class="select-action" @click="selectAction"><Plus class="h-3.5 w-3.5 shrink-0" />{{ actionLabel }}</button>
        </div>
      </div>
    </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { ChevronDown, Plus, Search, Trash2 } from 'lucide-vue-next'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
  removable?: boolean
}

const props = withDefaults(defineProps<{
  modelValue: string
  options: SelectOption[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  variant?: 'default' | 'ghost'
  colorClass?: string
  preserveFocus?: boolean
  searchable?: boolean
  popover?: boolean
  searchPlaceholder?: string
  emptyText?: string
  buttonStyle?: Record<string, string>
  actionLabel?: string
  removeLabel?: string
}>(), {
  placeholder: 'Seçiniz',
  size: 'md',
  variant: 'default',
  colorClass: '',
  searchPlaceholder: 'Ara…',
  emptyText: 'Sonuç bulunamadı',
  removeLabel: 'Sil',
  buttonStyle: () => ({})
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'open-change': [value: boolean]
  action: []
  'remove-option': [value: string]
}>()

const isOpen = ref(false)
const openAbove = ref(false)
const mobileSurface=ref(false)
const supportsPopover=ref(true),fallbackTarget=ref<HTMLElement>()
const floating=computed(()=>props.popover||mobileSurface.value)
const containerRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const dropdownRef = ref<HTMLElement | null>(null)
const dropdownMinWidth = ref('160px')
const floatingStyle=ref<Record<string,string>>({})
const query=ref(''),searchRef=ref<HTMLInputElement|null>(null)
const filteredOptions=computed(()=>{
  const search=query.value.trim().toLowerCase()
  return !props.searchable || !search ? props.options : props.options.filter(option=>`${option.label} ${option.value}`.toLowerCase().includes(search))
})

const selectedOption = computed(() => props.options.find(o => o.value === props.modelValue))
const displayLabel = computed(() => selectedOption.value?.label || props.placeholder)

const sizeClasses = computed(() =>
  props.size === 'sm'
    ? 'h-8 px-3 text-xs rounded-xl'
    : 'h-10 px-3 text-xs rounded-xl'
)

const iconSizeClass = computed(() =>
  props.size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'
)

const variantClasses = computed(() => {
  const base = 'border font-semibold'
  if (props.colorClass) return `${base} ${props.colorClass}`
  return props.variant === 'ghost'
    ? `${base} border-transparent bg-transparent hover:bg-muted/60 text-muted-foreground`
    : `${base} border-border/50 bg-card/60 hover:bg-muted/60 text-foreground`
})

function updatePosition() {
  if (!containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom
  const height=(props.searchable?260:220)+(props.actionLabel?41:0)
  openAbove.value = spaceBelow < height && rect.top > height
  dropdownMinWidth.value = `${Math.max(rect.width, 160)}px`
  if(mobileSurface.value){
    const viewport=window.visualViewport
    const x=viewport?.offsetLeft||0,y=viewport?.offsetTop||0,w=viewport?.width||window.innerWidth,h=viewport?.height||window.innerHeight
    const width=Math.max(1,Math.min(Math.max(rect.width,160),w-16))
    const availableBelow=Math.max(0,y+h-rect.bottom-12),availableAbove=Math.max(0,rect.top-y-12)
    const desired=Math.min(200,Math.max(44,filteredOptions.value.length*46))+(props.searchable?48:0)+(props.actionLabel?48:0)+12
    const above=availableBelow<desired&&availableAbove>availableBelow
    const available=above?availableAbove:availableBelow
    const enough=available>=96
    const height=Math.min(desired,enough?available:Math.max(1,h-16))
    const top=enough?(above?rect.top-height-4:rect.bottom+4):y+8
    openAbove.value=above;dropdownMinWidth.value=`${width}px`
    floatingStyle.value={position:'fixed',inset:'auto',left:`${Math.max(x+8,Math.min(rect.left,x+w-width-8))}px`,top:`${top}px`,margin:'0',width:`${width}px`,maxWidth:`${Math.max(1,w-16)}px`,maxHeight:`${height}px`,'--select-menu-height':`${Math.max(1,height-10-(props.searchable?48:0)-(props.actionLabel?48:0))}px`}
    return
  }
  if(props.popover){
    const width=Math.max(rect.width,160),height=dropdownRef.value?.offsetHeight||Math.min(props.options.length*34+8+(props.actionLabel?41:0),260)
    const top=Math.max(8,openAbove.value?rect.top-height-4:rect.bottom+4)
    const available=Math.max(64,window.innerHeight-top-8)
    floatingStyle.value={position:'fixed',inset:'auto',left:`${Math.max(8,Math.min(rect.left,window.innerWidth-width-8))}px`,top:`${top}px`,margin:'0',maxWidth:'calc(100vw - 16px)',maxHeight:`${available}px`,'--select-menu-height':`${Math.max(32,available-10-(props.searchable?42:0)-(props.actionLabel?41:0))}px`}
  }
}

function toggle() {
  if (props.disabled) return
  isOpen.value = !isOpen.value
  emit('open-change', isOpen.value)
  if (isOpen.value) {
    query.value=''
    fallbackTarget.value=mobileSurface.value ? containerRef.value?.closest?.('dialog')||undefined : undefined
    void nextTick(async()=>{
      if(!isOpen.value)return
      updatePosition()
      if(floating.value){
        if(supportsPopover.value&&typeof dropdownRef.value?.showPopover==='function'){
          try{dropdownRef.value.showPopover()}catch{if(mobileSurface.value)supportsPopover.value=false}
        }else if(mobileSurface.value) supportsPopover.value=false
        await nextTick()
        if(!isOpen.value)return
        updatePosition()
      }
      searchRef.value?.focus({preventScroll:true})
    })
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (props.disabled || !['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return
  if(event.target===searchRef.value && ['Home','End'].includes(event.key))return
  if (!isOpen.value && ['Home','End'].includes(event.key)) return
  event.preventDefault()
  const opening=!isOpen.value
  if (opening) toggle()
  if(opening && props.searchable)return
  nextTick(() => {
    if (!isOpen.value) return
    const choices=Array.from(dropdownRef.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])
    if (!choices.length) return
    const index=choices.indexOf(document.activeElement as HTMLButtonElement)
    const target=event.key==='Home'?0:event.key==='End'?choices.length-1:opening || index<0?(event.key==='ArrowUp'?choices.length-1:0):(index+(event.key==='ArrowUp'?-1:1)+choices.length)%choices.length
    choices[target]?.focus()
  })
}
watch(() => props.disabled, value => { if (value) close(false) })

function selectOption(option: SelectOption) {
  if (props.disabled || option.disabled) return
  emit('update:modelValue', option.value)
  close()
}
function selectFirstMatch(){
  const option=filteredOptions.value.find(option=>!option.disabled)
  if(option)selectOption(option)
}
function selectAction() {
  if (props.disabled) return
  close()
  emit('action')
}
function removeOption(option: SelectOption) {
  if (props.disabled || option.disabled || !option.removable) return
  close()
  emit('remove-option', option.value)
}

function close(restoreFocus = true) {
  if (!isOpen.value) return
  if(floating.value&&supportsPopover.value){try{dropdownRef.value?.hidePopover?.()}catch{}}
  isOpen.value = false
  emit('open-change', false)
  if (restoreFocus && !props.preserveFocus) triggerRef.value?.focus()
}

function syncPopover(event:Event){
  if(floating.value&&isOpen.value&&(event as Event&{newState?:string}).newState==='closed')close(false)
}
function popoverScroll(event:Event){
  if(!floating.value||!isOpen.value||dropdownRef.value?.contains(event.target as Node))return
  if(mobileSurface.value)updatePosition()
  else close(false)
}
function mobileBack(event:Event){if(mobileSurface.value&&isOpen.value&&!event.defaultPrevented){event.preventDefault();close()}}

defineExpose({ close, focus: () => triggerRef.value?.focus({ preventScroll: true }) })

function handleClickOutside(e: Event) {
  if (
    containerRef.value && !containerRef.value.contains(e.target as Node) && !dropdownRef.value?.contains(e.target as Node)
  ) {
    close(false)
  }
}

onMounted(() => {
  mobileSurface.value=Boolean(document.querySelector?.('[data-mobile-app]'))
  document.addEventListener('pointerdown', handleClickOutside, true)
  document.addEventListener('focusin', handleClickOutside, true)
  if(floating.value){document.addEventListener('scroll',popoverScroll,true);window.addEventListener('resize',updatePosition)}
  if(mobileSurface.value){window.visualViewport?.addEventListener('resize',updatePosition);window.visualViewport?.addEventListener('scroll',updatePosition);window.addEventListener('pomodolist:mobile-back',mobileBack)}
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleClickOutside, true)
  document.removeEventListener('focusin', handleClickOutside, true)
  if(floating.value){document.removeEventListener('scroll',popoverScroll,true);window.removeEventListener('resize',updatePosition)}
  if(mobileSurface.value){window.visualViewport?.removeEventListener('resize',updatePosition);window.visualViewport?.removeEventListener('scroll',updatePosition);window.removeEventListener('pomodolist:mobile-back',mobileBack)}
})
</script>

<style scoped>
.select-trigger { box-sizing:border-box; min-width:0; outline:none; }
.select-trigger-open,.select-trigger:focus-visible { border-color:hsl(var(--primary)/.35); box-shadow:inset 0 0 0 1px hsl(var(--primary)/.12); }
.select-menu { box-sizing:border-box; padding:4px; border-radius:12px; box-shadow:0 12px 32px hsl(var(--foreground)/.09),0 2px 6px hsl(var(--foreground)/.04); }
.select-options { display:flex; flex-direction:column; gap:2px; border-radius:8px; }
.select-option { box-sizing:border-box; min-width:0; flex-shrink:0; border-radius:8px; outline:none; font-weight:400; }
.select-option-selected { font-weight:500; }
.select-option:focus-visible { background:hsl(var(--primary)/.07); box-shadow:inset 0 0 0 1px hsl(var(--primary)/.22); }
.select-action-row { margin-top:4px; padding-top:4px; border-top:1px solid hsl(var(--border)/.55); }
.select-action { display:flex; align-items:center; gap:8px; width:100%; min-height:32px; padding:7px 10px; border-radius:8px; color:hsl(var(--muted-foreground)); text-align:left; font-size:12px; font-weight:500; outline:none; transition:background 150ms,color 150ms; }
.select-action:hover,.select-action:focus-visible { background:hsl(var(--primary)/.07); color:hsl(var(--primary)); }
.select-action:focus-visible { box-shadow:inset 0 0 0 1px hsl(var(--primary)/.22); }
:global(body:has([data-mobile-app]) .select-trigger),
:global(body:has([data-mobile-app]) .select-option),
:global(body:has([data-mobile-app]) .select-action),
:global(body:has([data-mobile-app]) [data-select-remove]) {min-height:44px}
:global(body:has([data-mobile-app]) [data-select-remove]) {min-width:44px}
:global(body:has([data-mobile-app]) .select-menu input[type=search]) {min-height:44px;font-size:16px}
:global(body:has([data-mobile-app]) .select-menu) {overscroll-behavior:contain}
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: hsl(var(--muted-foreground) / 0.2);
  border-radius: 9999px;
}
</style>
