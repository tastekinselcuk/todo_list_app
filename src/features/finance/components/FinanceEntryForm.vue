<template>
  <form
    class="finance-entry-form"
    :class="isEditing ? 'space-y-3.5' : 'space-y-2'"
    @submit.prevent="save"
  >
    <!-- INLINE TOP-BAR MODE -->
    <template v-if="!isEditing">
      <div v-if="entity === 'transaction'" class="entry-fields cash-fields flex flex-wrap items-end gap-2">
        <label class="w-[5.25rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.type') }}</span>
          <CustomSelect
            v-model="kind"
            :options="kindOptions"
            :aria-label="t('finance.type')"
            :disabled="disabled"
            size="sm"
            :button-style="{ height: '36px' }"
            class="w-full"
            popover
          />
        </label>

        <label class="cash-description w-full min-w-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.description') }}</span>
          <input
            ref="firstInput"
            v-model="name"
            :maxlength="descriptionMaxLength"
            :aria-label="t('finance.description')"
            :placeholder="t('finance.transactionPlaceholder')"
            :disabled="disabled"
            class="finance-input !h-9 !pl-3 !pr-3 !text-xs"
          />
        </label>

        <label class="w-[6.25rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.amount') }}</span>
          <div class="relative">
            <input
              v-model="amount"
              required
              inputmode="decimal"
              :aria-label="t('finance.amount')"
              placeholder="0,00"
              :disabled="disabled"
              class="finance-input !h-9 !pl-2.5 !pr-7 !text-xs tabular-nums"
            />
            <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-muted-foreground">{{ currencySymbol }}</span>
          </div>
        </label>

        <label class="w-[7.75rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.category') }}</span>
          <CustomSelect
            v-model="cashCategory"
            :options="cashCategoryOptions"
            :aria-label="t('finance.category')"
            :disabled="disabled"
            size="sm"
            :button-style="{ height: '36px' }"
            class="w-full"
            :action-label="t('finance.addCategory')"
            :remove-label="t('finance.deleteCategory')"
            popover
            @action="emit('manage-categories')"
            @remove-option="emit('remove-category', $event)"
          />
        </label>

        <label class="w-[7.75rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.date') }}</span>
          <input
            v-model="date"
            required
            type="date"
            min="1900-01-01"
            max="2100-12-31"
            :aria-label="t('finance.date')"
            :disabled="disabled"
            class="finance-input !h-9 !px-2 !text-xs"
          />
        </label>

        <button
          type="button"
          class="finance-icon relative !h-9 !w-9 shrink-0 rounded-xl border border-border/50 bg-background/55"
          :class="(detailsOpen || hasExtraDetails) && '!border-primary/40 !bg-primary/10 !text-primary'"
          :aria-expanded="detailsOpen"
          :aria-label="t('finance.entryDetails')"
          :title="t('finance.entryDetails')"
          :disabled="disabled"
          @click="detailsOpen = !detailsOpen"
        >
          <Clock class="h-4 w-4" />
          <span v-if="!detailsOpen && hasExtraDetails" class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
        </button>

        <Transition
          enter-active-class="transition-all duration-200 ease-out motion-reduce:transition-none"
          enter-from-class="opacity-0 -translate-x-2"
          enter-to-class="opacity-100 translate-x-0"
          leave-active-class="transition-all duration-150 ease-in motion-reduce:transition-none"
          leave-from-class="opacity-100 translate-x-0"
          leave-to-class="opacity-0 -translate-x-2"
        >
          <div v-if="detailsOpen" class="flex flex-wrap items-end gap-2 border-l border-border/50 pl-2">
            <label class="w-[6.75rem] shrink-0 space-y-1">
              <span class="finance-label font-medium">{{ t('finance.repeat') }}</span>
              <CustomSelect
                v-model="cadence"
                :options="cadenceOptions"
                :aria-label="t('finance.repeat')"
                :disabled="disabled"
                size="sm"
                :button-style="{ height: '36px' }"
                class="w-full"
                popover
              />
            </label>
          </div>
        </Transition>

        <button
          type="submit"
          :disabled="disabled || !canSubmit"
          class="workspace-add-button !h-9 whitespace-nowrap !px-3.5"
        >
          <Loader2 v-if="store.saving" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
          <Plus v-else class="h-3.5 w-3.5" />
          <span>{{ t('quickNotes.add') }}</span>
        </button>
      </div>

      <div v-else class="entry-fields flex flex-wrap items-end gap-2">
        <label class="w-[7.75rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.assetKind') }}</span>
          <CustomSelect
            v-model="category"
            :options="categoryOptions"
            :aria-label="t('finance.category')"
            :disabled="disabled"
            size="sm"
            :button-style="{ height: '36px' }"
            class="w-full"
            popover
          />
        </label>

        <label class="w-full space-y-1 sm:w-[11.5rem]">
          <span class="finance-label font-medium">{{ t('finance.instrument') }}</span>
          <CustomSelect
            v-model="selection"
            :options="instrumentOptions"
            :aria-label="t('finance.instrument')"
            :disabled="disabled"
            size="sm"
            :button-style="{ height: '36px' }"
            class="w-full"
            popover
          />
        </label>

        <label class="w-[5.75rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t(selected?.unit==='g'?'finance.grams':selected?.unit==='piece'?'finance.pieces':'finance.quantity') }}</span>
          <div class="relative">
            <input
              ref="firstInput"
              v-model="quantity"
              required
              inputmode="decimal"
              :aria-label="t('finance.quantity')"
              placeholder="0"
              :disabled="disabled"
              class="finance-input !h-9 !pl-2.5 !pr-9 !text-xs tabular-nums"
            />
            <span class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ unitSuffix }}</span>
          </div>
        </label>

        <label class="w-[6.75rem] shrink-0 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.buyPrice') }}</span>
          <div class="relative">
            <input
              v-model="buyPrice"
              required
              inputmode="decimal"
              :aria-label="t('finance.buyPrice')"
              placeholder="0,00"
              :disabled="disabled"
              class="finance-input !h-9 !pl-2.5 !pr-7 !text-xs tabular-nums"
            />
            <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-muted-foreground">{{ currencySymbol }}</span>
          </div>
        </label>

        <button
          type="button"
          class="finance-icon relative !h-9 !w-9 shrink-0 rounded-xl border border-border/50 bg-background/55"
          :class="(detailsOpen || date !== today) && '!border-primary/40 !bg-primary/10 !text-primary'"
          :aria-expanded="detailsOpen"
          :aria-label="t('finance.purchaseDate')"
          :title="`${t('finance.purchaseDate')}: ${shortDate}`"
          :disabled="disabled"
          @click="detailsOpen = !detailsOpen"
        >
          <Clock class="h-4 w-4" />
          <span v-if="!detailsOpen && date !== today" class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
        </button>

        <Transition
          enter-active-class="transition-all duration-200 ease-out motion-reduce:transition-none"
          enter-from-class="opacity-0 -translate-x-2"
          enter-to-class="opacity-100 translate-x-0"
          leave-active-class="transition-all duration-150 ease-in motion-reduce:transition-none"
          leave-from-class="opacity-100 translate-x-0"
          leave-to-class="opacity-0 -translate-x-2"
        >
          <div v-if="detailsOpen" class="flex flex-wrap items-end gap-2 border-l border-border/50 pl-2">
            <label class="w-[7.75rem] shrink-0 space-y-1">
              <span class="finance-label font-medium">{{ t('finance.purchaseDate') }}</span>
              <input
                v-model="date"
                required
                type="date"
                min="1900-01-01"
                :max="today"
                :aria-label="t('finance.purchaseDate')"
                :disabled="disabled"
                class="finance-input !h-9 !px-2 !text-xs"
              />
            </label>
            <label v-if="legacy" class="w-[6.75rem] shrink-0 space-y-1">
              <span class="finance-label font-medium">{{ t('finance.currentPrice') }}</span>
              <input
                v-model="manualPrice"
                inputmode="decimal"
                :placeholder="t('finance.currentPrice')"
                :aria-label="t('finance.currentPrice')"
                :disabled="disabled"
                class="finance-input !h-9 !px-2.5 !text-xs tabular-nums"
              />
            </label>
          </div>
        </Transition>

        <button
          type="submit"
          :disabled="disabled || !canSubmit"
          class="workspace-add-button !h-9 whitespace-nowrap !px-3.5"
        >
          <Loader2 v-if="store.saving" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
          <Plus v-else class="h-3.5 w-3.5" />
          <span>{{ t('quickNotes.add') }}</span>
        </button>
      </div>
    </template>

    <!-- MODAL EDIT MODE -->
    <template v-else>
      <template v-if="entity === 'transaction'">
        <div class="grid grid-cols-2 gap-2">
          <button
            v-for="opt in kindOptions"
            :key="opt.value"
            type="button"
            :disabled="disabled"
            :aria-pressed="kind === opt.value"
            class="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-50"
            :class="kind === opt.value
              ? (opt.value === 'income'
                ? 'border-emerald-500/40 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-400'
                : 'border-primary/40 bg-primary/10 font-semibold text-foreground')
              : 'border-border/50 bg-background/40 text-muted-foreground hover:bg-muted/35 hover:text-foreground'"
            @click="kind = opt.value"
          >
            <ArrowDownLeft v-if="opt.value === 'income'" class="h-3.5 w-3.5 shrink-0" />
            <ArrowUpRight v-else class="h-3.5 w-3.5 shrink-0" />
            <span>{{ opt.label }}</span>
          </button>
        </div>

        <label class="block space-y-1.5">
          <span class="finance-label font-medium">{{ t('finance.description') }}</span>
          <input
            ref="firstInput"
            v-model="name"
            :maxlength="descriptionMaxLength"
            :aria-label="t('finance.description')"
            :placeholder="t('finance.transactionPlaceholder')"
            :disabled="disabled"
            class="finance-input !pl-3.5 !pr-3"
          />
        </label>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.amount') }}</span>
            <div class="relative">
              <input
                v-model="amount"
                required
                inputmode="decimal"
                :aria-label="t('finance.amount')"
                placeholder="0,00"
                :disabled="disabled"
                class="finance-input !pl-3 !pr-11 tabular-nums"
              />
              <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ currency }}</span>
            </div>
          </label>

          <label class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.category') }}</span>
            <CustomSelect
              v-model="cashCategory"
              :options="cashCategoryOptions"
              :aria-label="t('finance.category')"
              :disabled="disabled"
              class="w-full"
              :action-label="t('finance.addCategory')"
              :remove-label="t('finance.deleteCategory')"
              popover
              @action="emit('manage-categories')"
              @remove-option="emit('remove-category', $event)"
            />
          </label>
        </div>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.date') }}</span>
            <input
              v-model="date"
              required
              type="date"
              min="1900-01-01"
              max="2100-12-31"
              :aria-label="t('finance.date')"
              :disabled="disabled"
              class="finance-input !px-3 !text-xs"
            />
          </label>
          <label v-if="!record || schedule" class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.repeat') }}</span>
            <CustomSelect
              v-model="cadence"
              :options="cadenceOptions"
              :aria-label="t('finance.repeat')"
              :disabled="disabled"
              class="w-full"
              popover
            />
          </label>
        </div>
      </template>

      <template v-else>
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.assetKind') }}</span>
            <CustomSelect
              v-model="category"
              :options="categoryOptions"
              :aria-label="t('finance.category')"
              :disabled="disabled"
              class="w-full"
              popover
            />
          </label>

          <label class="block space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.instrument') }}</span>
            <CustomSelect
              v-model="selection"
              :options="instrumentOptions"
              :aria-label="t('finance.instrument')"
              :disabled="disabled"
              class="w-full"
              popover
            />
          </label>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <label class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t(selected?.unit==='g'?'finance.grams':selected?.unit==='piece'?'finance.pieces':'finance.quantity') }}</span>
            <div class="relative">
              <input
                ref="firstInput"
                v-model="quantity"
                required
                inputmode="decimal"
                :aria-label="t('finance.quantity')"
                placeholder="0"
                :disabled="disabled"
                class="finance-input !pl-3 !pr-11 tabular-nums"
              />
              <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ unitSuffix }}</span>
            </div>
          </label>

          <label class="block min-w-0 space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.buyPrice') }}</span>
            <div class="relative">
              <input
                v-model="buyPrice"
                required
                inputmode="decimal"
                :aria-label="t('finance.buyPrice')"
                placeholder="0,00"
                :disabled="disabled"
                class="finance-input !pl-3 !pr-11 tabular-nums"
              />
              <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ currency }}</span>
            </div>
          </label>
        </div>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.purchaseDate') }}</span>
            <input
              v-model="date"
              required
              type="date"
              min="1900-01-01"
              :max="today"
              :aria-label="t('finance.purchaseDate')"
              :disabled="disabled"
              class="finance-input !px-3 !text-xs"
            />
          </label>

          <label v-if="legacy" class="block space-y-1.5">
            <span class="finance-label font-medium">{{ t('finance.currentPrice') }}</span>
            <input
              v-model="manualPrice"
              inputmode="decimal"
              :placeholder="t('finance.currentPrice')"
              :aria-label="t('finance.currentPrice')"
              :disabled="disabled"
              class="finance-input !pl-3 !pr-3 tabular-nums"
            />
          </label>
        </div>
      </template>

      <div class="flex items-center justify-end gap-2 border-t border-border/45 pt-3">
        <button
          type="button"
          class="rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          :disabled="store.saving"
          @click="emit('cancel')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="submit"
          :disabled="disabled || !canSubmit"
          class="workspace-add-button !h-9 whitespace-nowrap !px-4"
        >
          <Loader2 v-if="store.saving" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
          <span>{{ t('common.save') }}</span>
        </button>
      </div>
    </template>

    <p v-if="offline" role="status" class="text-xs text-muted-foreground">{{ locale==='tr'?'Kayıt için internet bağlantısı gerekli.':'Connect to the internet to save.' }}</p>
    <p v-if="validation || store.error" class="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">{{ t(`finance.${validation || store.error}`) }}</p>
  </form>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDownLeft, ArrowUpRight, Clock, Loader2, Plus } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useFinanceStore } from '../stores/finance'
import { investmentCategories, investmentInstruments, investmentInstrument, localFinanceDay, parseFinanceNumber, validFinanceDate, type FinanceEntity, type FinanceTransaction, type FinancePosition, type FinanceSchedule } from '../lib/finance'
const props=defineProps<{entity:FinanceEntity;record:FinanceTransaction|FinancePosition|null;schedule?:FinanceSchedule|null;currency:string;draftId:string;offline?:boolean}>()
const emit=defineEmits<{saved:[];cancel:[];'manage-categories':[];'remove-category':[id:string]}>()
const store=useFinanceStore(),{t,locale}=useI18n(),today=localFinanceDay(),firstInput=ref<HTMLInputElement>()
const isEditing=computed(()=>Boolean(props.record || props.schedule))
const cash=props.entity==='transaction'?props.record as FinanceTransaction|null:null
const cashCategory=ref(props.schedule?.category_id || cash?.category_id || '')
const detailsOpen=ref(false)
const cashCategoryOptions=computed(()=>[{value:'',label:t('finance.uncategorized')},...(store.summary?.budget_categories || []).filter(row=>!row.archived || row.id===cashCategory.value).map(row=>({value:row.id,label:row.name,removable:!row.archived}))])
const position=props.entity==='position'?props.record as FinancePosition|null:null
const matched=position?investmentInstrument(position):undefined
const category=ref<string>(matched?.category || position?.kind || 'metal')
const selection=ref(matched?.value || (position?'legacy':'market:XAU')),kind=ref(props.schedule?.kind || cash?.kind || 'expense')
const cadence=ref<string>(props.schedule?.cadence || 'once')
const date=ref(props.schedule?.starts_on || cash?.occurred_on || position?.purchased_on || today)
const shortDate=computed(()=>new Date(`${date.value}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'short',timeZone:'UTC'}))
const amount=ref(props.schedule?String(props.schedule.amount):cash?String(cash.amount):'')
const entryTitle=props.schedule?.title || cash?.title || ''
const descriptionMaxLength=40
const name=ref(['income','expense'].includes(entryTitle)?'':entryTitle)
const hasExtraDetails=computed(()=>cadence.value!=='once')
const quantity=ref(position?String(position.quantity):''),buyPrice=ref(position?String(position.buy_price):''),manualPrice=ref(position?.manual_price==null?'':String(position.manual_price))
const selected=computed(()=>investmentInstruments.find(item=>item.value===selection.value && item.category===category.value)),legacy=computed(()=>selection.value==='legacy' && position?.kind===category.value)
const unitSuffix=computed(()=>selected.value?.unit==='g'?'g':selected.value?.unit==='piece'?t('finance.pieces'):t('finance.units'))
const currencySymbols:Record<string,string>={TRY:'₺',USD:'$',EUR:'€',GBP:'£'}
const currencySymbol=computed(()=>currencySymbols[props.currency] || props.currency)
const validation=ref('')
const disabled=computed(()=>store.saving || store.status!=='ready' || !!props.offline)
const canSubmit=computed(()=>props.entity==='transaction'?Boolean(amount.value.trim()):Boolean(quantity.value.trim() && buyPrice.value.trim()))
const kindOptions=computed(()=>(['expense','income'] as const).map(value=>({value,label:t(`finance.${value}`)})))
const cadenceOptions=computed(()=>(props.schedule?['weekly','monthly','yearly']:['once','weekly','monthly','yearly']).map(value=>({value,label:t(`finance.${value}`)})))
const categoryOptions=computed(()=>[
 ...investmentCategories.map(value=>({value,label:t(`finance.${value}`)})),
 ...(position && !matched && !investmentCategories.some(value=>value===position.kind)?[{value:position.kind,label:t(`finance.${position.kind}`)}]:[]),
])
const instrumentOptions=computed(()=>[
 ...investmentInstruments.filter(item=>item.category===category.value).map(item=>({value:item.value,label:item.labelKey?t(`finance.${item.labelKey}`):item.label!})),
 ...(position && !matched && position.kind===category.value?[{value:'legacy',label:position.title}]:[]),
])
watch(category,()=>{
 validation.value=''
 if(!instrumentOptions.value.some(item=>item.value===selection.value))selection.value=instrumentOptions.value[0]?.value || ''
 quantity.value='';buyPrice.value='';manualPrice.value=''
},{flush:'sync'})
watch(cadence,()=>{validation.value='';if(props.schedule && date.value<today && cadence.value!==props.schedule.cadence)date.value=today})
watch(()=>store.summary?.budget_categories,list=>{
 if(isEditing.value || !cashCategory.value)return
 if(!list?.some(row=>row.id===cashCategory.value && !row.archived))cashCategory.value=''
})
function onDocumentKeydown(event:KeyboardEvent){
 if(detailsOpen.value && event.key==='Escape'){event.stopPropagation();detailsOpen.value=false}
}
onMounted(async()=>{
 if(typeof document!=='undefined'){
  document.addEventListener('keydown',onDocumentKeydown)
 }
 if(props.record || props.schedule){await nextTick();firstInput.value?.focus()}
})
onBeforeUnmount(()=>{
 if(typeof document!=='undefined'){
  document.removeEventListener('keydown',onDocumentKeydown)
 }
})
async function save() {
 if(disabled.value)return
 validation.value='';store.error=''
 if(!validFinanceDate(date.value) || (props.entity==='position' && date.value>today)){validation.value='invalidInput';return}
 if(props.entity==='transaction') {
  const title=name.value.trim() || kind.value
  if(title.length>descriptionMaxLength && title!==entryTitle){validation.value='descriptionTooLong';return}
  const value=parseFinanceNumber(amount.value)
  if(value===null || value<=0){validation.value='invalidInput';return}
  if(cadence.value!=='once') {
   const payload={title,kind:kind.value,amount:value,cadence:cadence.value,starts_on:date.value,timezone:props.schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',category_id:cashCategory.value || null}
   if(await store.mutateSchedule(props.schedule?'update':'create',props.schedule?.id || props.draftId,payload,props.schedule?.version || null)){detailsOpen.value=false;emit('saved')}
  }else {
   const txPayload:Record<string,unknown>={title,kind:kind.value,amount:value,occurred_on:date.value,category_id:cashCategory.value || null}
   if(await store.mutate('transaction',cash?'update':'create',cash?.id || props.draftId,txPayload,cash?.version || null)){detailsOpen.value=false;emit('saved')}
  }
 }else {
  const units=parseFinanceNumber(quantity.value,8),purchase=parseFinanceNumber(buyPrice.value,8),current=manualPrice.value.trim()?parseFinanceNumber(manualPrice.value,8):null
  if(units===null || units<=0 || units>1e9 || purchase===null || purchase<=0 || purchase>1e9 || units*purchase>1e12 || (!selected.value && (!position || !legacy.value)) || (legacy.value && manualPrice.value.trim() && (current===null || current>1e9))){validation.value='invalidInput';return}
  const item=selected.value
  const payload=item?{title:item.labelKey?t(`finance.${item.labelKey}`):item.label,kind:item.kind,instrument:item.instrument,price_source:item.provider,manual_price:null}
   :{title:position!.title,kind:position!.kind,instrument:position!.instrument,price_source:position!.price_source,manual_price:current}
  if(await store.mutate('position',position?'update':'create',position?.id || props.draftId,{...payload,quantity:units,buy_price:purchase,purchased_on:date.value},position?.version || null)){detailsOpen.value=false;emit('saved');void store.refreshPrices()}
 }
}
</script>

<style scoped>
/* Only the inline composer adapts to the toolbar. Edit dialogs keep their own layout. */
@container (min-width: 800px) {
  .cash-description {
    font-size: 0.75rem;
    flex: 0 1 auto;
    width: clamp(13rem, calc(100cqw - 37rem), calc(40ch + 1.5rem + 2px));
  }
}
@container (max-width: 799px) {
  .entry-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 36px minmax(0, 1fr);
  }
  .entry-fields > label { min-width: 0; width: 100%; }
  .entry-fields > label:nth-of-type(even) { grid-column: span 2; }
  .entry-fields > div { grid-row: 4; grid-column: 1 / -1; padding: 0; border: 0; }
  .entry-fields > .workspace-add-button { grid-column: 3; }
  .entry-fields:not(.cash-fields) > .finance-icon { grid-column: 2; }
}

/* Native forms use readable labels, numeric/date input and touch-sized
   controls, while the web composer keeps its compact design. */
:global(body:has([data-mobile-app])) .finance-entry-form :deep(input),
:global(body:has([data-mobile-app])) .finance-entry-form :deep(.select-trigger) { min-height:44px; font-size:16px !important; }
:global(body:has([data-mobile-app])) .finance-entry-form :deep(button) { min-height:44px; }
:global(body:has([data-mobile-app])) .finance-entry-form .finance-icon { min-width:44px; }
:global(body:has([data-mobile-app])) .finance-entry-form .entry-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; align-items:end; }
:global(body:has([data-mobile-app])) .finance-entry-form .entry-fields > label { width:100%; min-width:0; grid-column:auto; }
:global(body:has([data-mobile-app])) .finance-entry-form .cash-description { grid-column:1 / -1 !important; }
:global(body:has([data-mobile-app])) .finance-entry-form .entry-fields > div { grid-row:auto; grid-column:1 / -1; padding:0; border:0; }
:global(body:has([data-mobile-app])) .finance-entry-form .entry-fields > .workspace-add-button { grid-column:auto; }
</style>
