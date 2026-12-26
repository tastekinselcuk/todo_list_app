<template>
  <form
    class="space-y-2.5"
    :class="!(record || schedule) && 'workspace-card bg-card/45 p-3 sm:p-3.5'"
    @submit.prevent="save"
  >
    <template v-if="entity==='transaction'">
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
        <div
          class="relative min-w-0"
          :class="isEditing ? 'sm:col-span-4' : 'sm:col-span-3 lg:col-span-2'"
        >
          <input
            v-model="amount"
            required
            inputmode="decimal"
            :aria-label="t('finance.amount')"
            :placeholder="t('finance.amount')"
            :disabled="disabled"
            class="finance-input !pl-3 !pr-11 text-right tabular-nums"
          />
          <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ currency }}</span>
        </div>

        <CustomSelect
          v-model="kind"
          :options="kindOptions"
          :aria-label="t('finance.type')"
          :disabled="disabled"
          class="w-full min-w-0"
          :class="isEditing ? 'sm:col-span-4' : 'sm:col-span-3 lg:col-span-2'"
          popover
        />

        <input
          v-if="!isEditing"
          ref="firstInput"
          v-model="name"
          maxlength="160"
          :aria-label="t('finance.description')"
          :placeholder="t('finance.transactionPlaceholder')"
          :disabled="disabled"
          class="finance-input min-w-0 !pl-3.5 !pr-3 sm:col-span-6 lg:col-span-3"
        />

        <CustomSelect
          v-model="cashCategory"
          :options="cashCategoryOptions"
          :aria-label="t('finance.category')"
          :disabled="disabled"
          class="w-full min-w-0"
          :class="isEditing ? 'sm:col-span-4' : 'sm:col-span-8 lg:col-span-3'"
          :action-label="t('finance.addCategory')"
          popover
          @action="emit('manage-categories')"
        />

        <input
          v-if="isEditing"
          ref="firstInput"
          v-model="name"
          maxlength="160"
          :aria-label="t('finance.description')"
          :placeholder="t('finance.transactionPlaceholder')"
          :disabled="disabled"
          class="finance-input min-w-0 !pl-3.5 !pr-3 sm:col-span-8"
        />

        <div
          class="flex items-center justify-end gap-1.5"
          :class="isEditing ? 'sm:col-span-4' : 'sm:col-span-4 lg:col-span-2'"
        >
          <button
            type="button"
            class="finance-icon !h-10 !w-10 rounded-xl border border-border/50 bg-background/50"
            :class="detailsOpen && '!border-primary/35 !bg-primary/10 !text-primary'"
            :aria-expanded="detailsOpen"
            :aria-label="t('finance.entryDetails')"
            :title="t('finance.entryDetails')"
            @click="detailsOpen=!detailsOpen"
          >
            <SlidersHorizontal class="h-4 w-4" />
          </button>
          <button
            v-if="isEditing"
            type="button"
            class="finance-icon !h-10 !w-10 rounded-xl border border-border/50 bg-background/50"
            :aria-label="t('common.cancel')"
            :disabled="store.saving"
            @click="emit('cancel')"
          >
            <X class="h-4 w-4" />
          </button>
          <button
            type="submit"
            :disabled="disabled || !canSubmit"
            class="workspace-add-button flex-1 whitespace-nowrap !px-4 sm:flex-none"
          >
            <Loader2 v-if="store.saving" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            <span>{{ t(isEditing ? 'common.save' : 'quickNotes.add') }}</span>
          </button>
        </div>
      </div>

      <div v-if="detailsOpen" class="flex flex-wrap items-end gap-2.5 border-t border-border/45 pt-2.5">
        <label class="space-y-1">
          <span class="finance-label font-medium">{{ t('finance.date') }}</span>
          <input
            v-model="date"
            required
            type="date"
            min="1900-01-01"
            max="2100-12-31"
            :disabled="disabled"
            class="finance-input !h-8 !w-36 !rounded-xl !px-2.5 !text-xs"
          />
        </label>
        <label v-if="!record || schedule" class="space-y-1">
          <span class="finance-label font-medium">{{ t('finance.repeat') }}</span>
          <CustomSelect
            v-model="cadence"
            :options="cadenceOptions"
            :aria-label="t('finance.repeat')"
            :disabled="disabled"
            size="sm"
            class="w-32"
            popover
          />
        </label>
        <label v-if="cadence==='once'" class="min-w-[180px] flex-1 space-y-1">
          <span class="finance-label font-medium">{{ t('finance.note') }}</span>
          <input
            v-model="note"
            maxlength="2000"
            :aria-label="t('finance.note')"
            :placeholder="t('finance.notePlaceholder')"
            :disabled="disabled"
            class="finance-input !h-8 !rounded-xl !px-2.5 !text-xs"
          />
        </label>
      </div>
      <div v-else class="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-muted-foreground">
        <button
          type="button"
          class="inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/30"
          @click="detailsOpen=true"
        >
          <Calendar class="h-3 w-3 shrink-0 opacity-70" />
          <span class="truncate">{{ shortDate }} · {{ t(`finance.${cadence}`) }}<template v-if="note.trim()"> · {{ note.trim() }}</template></span>
        </button>
      </div>
    </template>

    <template v-else>
      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
        <label
          class="min-w-0 space-y-1"
          :class="isEditing ? 'sm:col-span-4' : 'sm:col-span-4 lg:col-span-2'"
        >
          <span class="finance-label font-medium">{{ t('finance.category') }}</span>
          <CustomSelect
            v-model="category"
            :options="categoryOptions"
            :aria-label="t('finance.category')"
            :disabled="disabled"
            class="w-full"
            popover
          />
        </label>

        <label
          class="min-w-0 space-y-1"
          :class="isEditing ? 'sm:col-span-8' : 'sm:col-span-8 lg:col-span-4'"
        >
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

        <label
          class="min-w-0 space-y-1"
          :class="isEditing ? 'sm:col-span-6' : 'sm:col-span-6 lg:col-span-3'"
        >
          <span class="finance-label font-medium">{{ t(selected?.unit==='g'?'finance.grams':selected?.unit==='piece'?'finance.pieces':'finance.quantity') }}</span>
          <div class="relative">
            <input
              ref="firstInput"
              v-model="quantity"
              required
              inputmode="decimal"
              :aria-label="t('finance.quantity')"
              :placeholder="t(selected?.unit==='g'?'finance.grams':selected?.unit==='piece'?'finance.pieces':'finance.quantity')"
              :disabled="disabled"
              class="finance-input !pl-3 !pr-12 text-right tabular-nums"
            />
            <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ unitSuffix }}</span>
          </div>
        </label>

        <label
          class="min-w-0 space-y-1"
          :class="isEditing ? 'sm:col-span-6' : 'sm:col-span-6 lg:col-span-3'"
        >
          <span class="finance-label font-medium">{{ t('finance.buyPrice') }}</span>
          <div class="relative">
            <input
              v-model="buyPrice"
              required
              inputmode="decimal"
              :aria-label="t('finance.buyPrice')"
              :placeholder="t('finance.buyPrice')"
              :disabled="disabled"
              class="finance-input !pl-3 !pr-11 text-right tabular-nums"
            />
            <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">{{ currency }}</span>
          </div>
        </label>
      </div>

      <div class="flex flex-wrap items-end justify-between gap-2.5 border-t border-border/45 pt-2.5">
        <div class="flex flex-wrap items-end gap-2.5">
          <label class="space-y-1">
            <span class="finance-label font-medium">{{ t('finance.purchaseDate') }}</span>
            <input
              v-model="date"
              required
              type="date"
              min="1900-01-01"
              :max="today"
              :disabled="disabled"
              class="finance-input !h-8 !w-36 !rounded-xl !px-2.5 !text-xs"
            />
          </label>
          <label v-if="legacy" class="space-y-1">
            <span class="finance-label font-medium">{{ t('finance.currentPrice') }}</span>
            <input
              v-model="manualPrice"
              inputmode="decimal"
              :placeholder="t('finance.currentPrice')"
              :aria-label="t('finance.currentPrice')"
              :disabled="disabled"
              class="finance-input !h-8 !w-36 !rounded-xl !px-2.5 !text-xs text-right tabular-nums"
            />
          </label>
          <p v-if="!isEditing" class="hidden pb-1.5 text-[11px] text-muted-foreground xl:block">{{ t('finance.positionHint') }}</p>
        </div>

        <div class="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            v-if="isEditing"
            type="button"
            class="finance-icon !h-9 !w-9 rounded-xl border border-border/50 bg-background/50"
            :aria-label="t('common.cancel')"
            :disabled="store.saving"
            @click="emit('cancel')"
          >
            <X class="h-4 w-4" />
          </button>
          <button
            type="submit"
            :disabled="disabled || !canSubmit"
            class="workspace-add-button !h-9 whitespace-nowrap !px-4"
          >
            <Loader2 v-if="store.saving" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            <span>{{ t(isEditing ? 'common.save' : 'quickNotes.add') }}</span>
          </button>
        </div>
      </div>
    </template>

    <p v-if="validation || store.error" class="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">{{ t(`finance.${validation || store.error}`) }}</p>
  </form>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Calendar, Loader2, SlidersHorizontal, X } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useFinanceStore } from '../stores/finance'
import { investmentCategories, investmentInstruments, investmentInstrument, localFinanceDay, parseFinanceNumber, validFinanceDate, type FinanceEntity, type FinanceTransaction, type FinancePosition, type FinanceSchedule } from '../lib/finance'
const props=defineProps<{entity:FinanceEntity;record:FinanceTransaction|FinancePosition|null;schedule?:FinanceSchedule|null;currency:string;draftId:string}>()
const emit=defineEmits<{saved:[];cancel:[];'manage-categories':[]}>()
const store=useFinanceStore(),{t,locale}=useI18n(),today=localFinanceDay(),firstInput=ref<HTMLInputElement>()
const isEditing=computed(()=>Boolean(props.record || props.schedule))
const cash=props.entity==='transaction'?props.record as FinanceTransaction|null:null
const cashCategory=ref(props.schedule?.category_id || cash?.category_id || '')
const detailsOpen=ref(Boolean(props.record || props.schedule))
const cashCategoryOptions=computed(()=>[{value:'',label:t('finance.uncategorized')},...(store.summary?.budget_categories || []).filter(row=>!row.archived || row.id===cashCategory.value).map(row=>({value:row.id,label:row.name}))])
const position=props.entity==='position'?props.record as FinancePosition|null:null
const matched=position?investmentInstrument(position):undefined
const category=ref<string>(matched?.category || position?.kind || 'metal')
const selection=ref(matched?.value || (position?'legacy':'market:XAU')),kind=ref(props.schedule?.kind || cash?.kind || 'expense')
const cadence=ref<string>(props.schedule?.cadence || 'once')
const date=ref(props.schedule?.starts_on || cash?.occurred_on || position?.purchased_on || today)
const shortDate=computed(()=>new Date(`${date.value}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'short',timeZone:'UTC'}))
const amount=ref(props.schedule?String(props.schedule.amount):cash?String(cash.amount):'')
const entryTitle=props.schedule?.title || cash?.title || ''
const name=ref(['income','expense'].includes(entryTitle)?'':entryTitle)
const note=ref(cash?.note || '')
const quantity=ref(position?String(position.quantity):''),buyPrice=ref(position?String(position.buy_price):''),manualPrice=ref(position?.manual_price==null?'':String(position.manual_price))
const selected=computed(()=>investmentInstruments.find(item=>item.value===selection.value && item.category===category.value)),legacy=computed(()=>selection.value==='legacy' && position?.kind===category.value)
const unitSuffix=computed(()=>selected.value?.unit==='g'?'g':selected.value?.unit==='piece'?t('finance.pieces'):t('finance.units'))
const validation=ref('')
const disabled=computed(()=>store.saving || store.status!=='ready')
const canSubmit=computed(()=>props.entity==='transaction'?Boolean(amount.value.trim()):Boolean(quantity.value.trim() && buyPrice.value.trim()))
const kindOptions=computed(()=>['expense','income'].map(value=>({value,label:t(`finance.${value}`)})))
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
onMounted(async()=>{if(props.record || props.schedule){await nextTick();firstInput.value?.focus()}})
async function save() {
 validation.value='';store.error=''
 if(!validFinanceDate(date.value) || (props.entity==='position' && date.value>today)){validation.value='invalidInput';return}
 if(props.entity==='transaction') {
  const value=parseFinanceNumber(amount.value)
  if(value===null || value<=0){validation.value='invalidInput';return}
  if(cadence.value!=='once') {
   const payload={title:name.value.trim() || kind.value,kind:kind.value,amount:value,cadence:cadence.value,starts_on:date.value,timezone:props.schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',category_id:cashCategory.value || null}
   if(await store.mutateSchedule(props.schedule?'update':'create',props.schedule?.id || props.draftId,payload,props.schedule?.version || null))emit('saved')
  }else {
   const txPayload:Record<string,unknown>={title:name.value.trim() || kind.value,kind:kind.value,amount:value,occurred_on:date.value,category_id:cashCategory.value || null}
   if(note.value.trim() || cash?.note)txPayload.note=note.value.trim() || null
   if(await store.mutate('transaction',cash?'update':'create',cash?.id || props.draftId,txPayload,cash?.version || null))emit('saved')
  }
 }else {
  const units=parseFinanceNumber(quantity.value,8),purchase=parseFinanceNumber(buyPrice.value,8),current=manualPrice.value.trim()?parseFinanceNumber(manualPrice.value,8):null
  if(units===null || units<=0 || units>1e9 || purchase===null || purchase<=0 || purchase>1e9 || units*purchase>1e12 || (!selected.value && (!position || !legacy.value)) || (legacy.value && manualPrice.value.trim() && (current===null || current>1e9))){validation.value='invalidInput';return}
  const item=selected.value
  const payload=item?{title:item.labelKey?t(`finance.${item.labelKey}`):item.label,kind:item.kind,instrument:item.instrument,price_source:item.provider,manual_price:null}
   :{title:position!.title,kind:position!.kind,instrument:position!.instrument,price_source:position!.price_source,manual_price:current}
  if(await store.mutate('position',position?'update':'create',position?.id || props.draftId,{...payload,quantity:units,buy_price:purchase,purchased_on:date.value},position?.version || null)){emit('saved');void store.refreshPrices()}
 }
}
</script>
