<template>
  <div class="workspace-content space-y-3.5" style="--workspace-default-max: 72rem">
    <div class="workspace-toolbar">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <div class="flex max-w-full flex-wrap items-center gap-2">
          <div v-if="tab==='transaction'" class="inline-flex items-center rounded-xl border border-border/50 bg-background/55 p-0.5">
            <button type="button" class="finance-icon !h-7 !w-7 rounded-lg" :disabled="store.saving || store.month==='1900-01'" :aria-label="t('finance.previousMonth')" @click="shiftMonth(-1)"><ChevronLeft class="h-3.5 w-3.5" /></button>
            <input v-model="store.month" type="month" min="1900-01" max="2100-12" :aria-label="t('finance.month')" class="h-7 w-[8.5rem] rounded-lg bg-transparent px-1.5 text-center text-xs font-medium text-foreground outline-none focus-visible:ring-1 focus-visible:ring-primary/30 disabled:opacity-50" :disabled="store.saving" />
            <button type="button" class="finance-icon !h-7 !w-7 rounded-lg" :disabled="store.saving || store.month==='2100-12'" :aria-label="t('finance.nextMonth')" @click="shiftMonth(1)"><ChevronRight class="h-3.5 w-3.5" /></button>
          </div>
          <CustomSelect v-if="store.summary" :model-value="store.summary.currency" :options="currencyOptions" :aria-label="t('finance.currency')" :disabled="store.summary.locked_currency || store.saving" :title="t('finance.currencyHint')" size="sm" class="w-[4.75rem]" @update:model-value="changeCurrency" />
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <button v-if="openAnalysis" type="button" class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/50 bg-background/55 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30" :title="t('finance.analysis')" :aria-label="t('finance.analysis')" @click="openAnalysis(store.month)">
            <TrendingUp class="h-3.5 w-3.5" />
            <span>{{ t('finance.openAnalysis') }}</span>
          </button>
          <button type="button" class="finance-icon !h-8 !w-8 rounded-xl border border-border/50 bg-background/55" :disabled="store.loading || store.pricing || store.saving" :title="t(tab==='position'?'finance.refreshPrices':'finance.refresh')" :aria-label="t(tab==='position'?'finance.refreshPrices':'finance.refresh')" @click="refresh">
            <RefreshCw class="h-3.5 w-3.5" :class="(store.loading || store.pricing) && 'animate-spin motion-reduce:animate-none'" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="store.error && store.status!=='setup'" role="alert" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
      <span class="inline-flex items-center gap-2"><AlertCircle class="h-3.5 w-3.5 shrink-0" />{{ t(`finance.${store.error}`) }}</span>
      <button type="button" class="font-medium underline underline-offset-4 hover:opacity-80" :disabled="store.loading" @click="store.load()">{{ t('finance.refresh') }}</button>
    </div>

    <p v-if="store.status==='setup'" role="status" class="rounded-xl border border-border/50 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">{{ t('finance.setup') }}</p>

    <template v-else-if="store.summary">
      <section class="workspace-card overflow-hidden bg-card/45" :aria-label="t(tab==='transaction'?'finance.cashflow':'finance.positions')">
        <div class="grid grid-cols-1 divide-y divide-border/45 min-[440px]:grid-cols-3 min-[440px]:divide-x min-[440px]:divide-y-0">
          <div v-for="metric in metrics" :key="metric.label" class="min-w-0 px-4 py-3">
            <span class="block text-[11px] font-medium text-muted-foreground">{{ metric.label }}</span>
            <strong class="mt-0.5 block break-words text-lg font-semibold tracking-tight tabular-nums sm:text-xl" :class="metric.color">{{ metric.value }}</strong>
            <span v-if="metric.hint" class="mt-0.5 block text-[11px] text-muted-foreground/85">{{ metric.hint }}</span>
          </div>
        </div>
      </section>

      <FinanceEntryForm :key="draftId+tab" :entity="tab" :record="null" :currency="store.summary.currency" :draft-id="draftId" @saved="resetDraft" @manage-categories="budgets?.open('')" />

      <template v-if="tab==='transaction'">
        <FinanceBudgets ref="budgets" @filter="store.setFilters({category:$event,kind:'expense',search:'',recurring:''})" />
        <FinanceTransactions @edit="edit" @remove="remove" />

        <details v-if="store.summary.schedules?.length" class="group workspace-card overflow-hidden bg-card/40">
          <summary class="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-foreground sm:px-4 [&::-webkit-details-marker]:hidden">
            <Repeat2 class="h-3.5 w-3.5 text-muted-foreground" />
            <span>{{ t('finance.schedules') }}</span>
            <span class="rounded-full bg-muted/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.summary.schedules.length }}</span>
            <span v-if="nextSchedule" class="hidden min-w-0 truncate text-[11px] font-normal text-muted-foreground sm:inline">· {{ entryName(nextSchedule) }} · {{ shortDate(nextSchedule.next_on) }}</span>
            <ChevronDown class="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div class="border-t border-border/50 px-3.5 pb-3 pt-2 sm:px-4">
            <article v-for="row in schedules" :key="row.id" class="flex items-center gap-3 border-b border-border/35 py-2 last:border-0" :class="!row.active && 'opacity-60'">
              <div class="min-w-0 flex-1">
                <p class="truncate text-xs font-medium text-foreground sm:text-[13px]">{{ entryName(row) }}</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">{{ t(`finance.${row.cadence}`) }} · {{ row.active?t('finance.nextOccurrence',{date:shortDate(row.next_on)}):t('finance.paused') }}</p>
              </div>
              <span class="text-xs font-semibold tabular-nums sm:text-[13px]" :class="row.kind==='income'?'text-emerald-700 dark:text-emerald-400':'text-foreground'">{{ row.kind==='income'?'+':'−' }}{{ formatMoney(row.amount) }}</span>
              <div class="flex shrink-0 gap-0.5">
                <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :title="t('common.edit')" :aria-label="`${t('common.edit')}: ${entryName(row)}`" @click="editSchedule(row)"><Pencil class="h-3.5 w-3.5" /></button>
                <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :title="t(row.active?'finance.pause':'finance.resume')" :aria-label="t(row.active?'finance.pause':'finance.resume')" @click="store.mutateSchedule(row.active?'pause':'resume',row.id,{},row.version)"><Pause v-if="row.active" class="h-3.5 w-3.5" /><Play v-else class="h-3.5 w-3.5" /></button>
                <button type="button" class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive" :disabled="store.saving" :title="t('finance.deleteSchedule')" :aria-label="`${t('finance.deleteSchedule')}: ${entryName(row)}`" @click="removeSchedule(row)"><Trash2 class="h-3.5 w-3.5" /></button>
              </div>
            </article>
            <p class="mt-2 border-t border-border/35 pt-2 text-[11px] text-muted-foreground">{{ t('finance.upcomingHint') }}</p>
          </div>
        </details>
      </template>

      <template v-else>
        <div
          v-if="store.priceIssue || store.summary.portfolio.missing || store.summary.portfolio.stale"
          role="status"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <span class="inline-flex min-w-0 items-start gap-2 leading-5">
            <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {{ store.priceIssue?t(`finance.${store.priceIssue}`):'' }}
              {{ store.summary.portfolio.missing?t('finance.missingPrices',{count:store.summary.portfolio.missing}):'' }}
              {{ store.summary.portfolio.stale?t('finance.stalePrices',{count:store.summary.portfolio.stale}):'' }}
            </span>
          </span>
          <button type="button" class="shrink-0 font-medium underline underline-offset-4 hover:opacity-80" :disabled="store.loading || store.pricing || store.saving" @click="store.refreshPrices()">{{ t('finance.refreshPrices') }}</button>
        </div>

        <section v-if="store.positions.length" class="workspace-card overflow-hidden bg-card/40" :aria-label="t('finance.positions')">
          <div class="hidden grid-cols-12 items-center gap-3 border-b border-border/50 bg-muted/25 px-4 py-2 text-[11px] font-medium text-muted-foreground md:grid">
            <span class="col-span-4">{{ t('finance.instrument') }}</span>
            <span class="col-span-2 text-right">{{ t('finance.currentPrice') }}</span>
            <span class="col-span-2 text-right">{{ t('finance.currentValue') }}</span>
            <span class="col-span-3 text-right">{{ t('finance.unrealizedGain') }}</span>
            <span class="col-span-1 text-right sr-only">{{ t('finance.entryActions') }}</span>
          </div>

          <article
            v-for="row in store.positions"
            :key="row.id"
            class="border-b border-border/35 px-3.5 py-3 transition-colors last:border-0 hover:bg-muted/20 sm:px-4 md:grid md:grid-cols-12 md:items-center md:gap-3"
          >
            <div class="flex items-start justify-between gap-2 md:col-span-4 md:block">
              <div class="min-w-0">
                <h3 class="truncate text-sm font-medium text-foreground">{{ positionName(row) }}</h3>
                <p class="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{{ Number(row.quantity).toLocaleString(locale,{maximumFractionDigits:8}) }} {{ unitName(row) }} · {{ shortDate(row.purchased_on) }}</p>
                <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground/85">
                  <a v-if="source(row)" :href="source(row)!.url" target="_blank" rel="noopener noreferrer" class="underline-offset-2 hover:text-foreground hover:underline">{{ source(row)!.name }}</a>
                  <span v-else-if="row.price_source==='manual'">{{ t('finance.manual') }}</span>
                  <span v-if="row.quote_info?.market_status==='closed'" class="rounded bg-muted/60 px-1.5 py-0.5">{{ t('finance.marketClosed') }}</span>
                  <span v-else-if="row.quote_info?.quality==='reference'" class="rounded bg-muted/60 px-1.5 py-0.5">{{ t('finance.referencePrice') }}</span>
                  <span v-else-if="row.quote_info?.basis==='spot'" class="rounded bg-muted/60 px-1.5 py-0.5">{{ t('finance.spotPrice') }}</span>
                  <span v-else-if="row.quote_info?.basis==='buy'" class="rounded bg-muted/60 px-1.5 py-0.5">{{ t('finance.buyBasis') }}</span>
                  <span v-if="row.stale" class="font-medium text-amber-700 dark:text-amber-400">· {{ t('finance.lastKnown') }}</span>
                  <time v-if="row.price_at" :datetime="row.price_at">· {{ new Date(row.price_at).toLocaleString(locale,{dateStyle:'short',timeStyle:'short'}) }}</time>
                  <span v-else>· {{ t('finance.noPrice') }}</span>
                </div>
              </div>
              <div class="flex shrink-0 gap-0.5 md:hidden">
                <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :aria-label="`${t('common.edit')}: ${positionName(row)}`" @click="edit(row)"><Pencil class="h-3.5 w-3.5" /></button>
                <button type="button" class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive" :disabled="store.saving" :aria-label="`${t('common.delete')}: ${positionName(row)}`" @click="remove(row)"><Trash2 class="h-3.5 w-3.5" /></button>
              </div>
            </div>

            <dl class="mt-2.5 grid grid-cols-3 gap-2 border-t border-border/35 pt-2.5 text-xs md:contents md:border-0 md:pt-0">
              <div class="md:col-span-2 md:text-right">
                <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.currentPrice') }}</dt>
                <dd class="tabular-nums text-foreground md:text-[13px]">{{ formatMoney(row.price) }}</dd>
                <dd class="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{{ t('finance.buyPrice') }}: {{ formatMoney(row.buy_price) }}</dd>
              </div>
              <div class="md:col-span-2 md:text-right">
                <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.currentValue') }}</dt>
                <dd class="font-semibold tabular-nums text-foreground md:text-sm">{{ formatMoney(row.current_value) }}</dd>
              </div>
              <div class="text-right md:col-span-3">
                <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.unrealizedGain') }}</dt>
                <dd class="inline-flex flex-wrap items-center justify-end gap-1.5 font-medium tabular-nums md:text-[13px]" :class="gainColor(row.gain)">
                  <span>{{ row.gain!=null && Number(row.gain)>0?'+':'' }}{{ formatMoney(row.gain) }}</span>
                  <span
                    v-if="row.gain_percent!=null"
                    class="rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                    :class="gainBadge(row.gain_percent)"
                  >{{ Number(row.gain_percent)>0?'+':'' }}{{ Number(row.gain_percent).toLocaleString(locale,{maximumFractionDigits:2}) }}%</span>
                </dd>
              </div>
            </dl>

            <div class="hidden shrink-0 justify-end gap-0.5 md:col-span-1 md:flex">
              <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :aria-label="`${t('common.edit')}: ${positionName(row)}`" @click="edit(row)"><Pencil class="h-3.5 w-3.5" /></button>
              <button type="button" class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive" :disabled="store.saving" :aria-label="`${t('common.delete')}: ${positionName(row)}`" @click="remove(row)"><Trash2 class="h-3.5 w-3.5" /></button>
            </div>
          </article>
        </section>

        <div v-else-if="!store.loading" class="workspace-card flex flex-col items-center justify-center gap-2 bg-card/30 px-4 py-10 text-center">
          <Wallet class="h-6 w-6 text-muted-foreground/50" />
          <p class="text-xs text-muted-foreground sm:text-sm">{{ t('finance.emptyPositions') }}</p>
        </div>
      </template>

      <button v-if="store.more[tab]" type="button" :disabled="store.paging || store.loading" class="w-full rounded-xl border border-border/60 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground disabled:opacity-50" @click="store.loadMore(tab)">{{ t('finance.more') }}</button>
    </template>

    <div v-else-if="store.loading" class="space-y-3" role="status" :aria-label="t('app.loading')">
      <div class="workspace-card grid grid-cols-3 divide-x divide-border/45 bg-card/40">
        <div v-for="n in 3" :key="n" class="space-y-2 p-4">
          <div class="h-3 w-16 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
          <div class="h-6 w-24 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
        </div>
      </div>
      <div class="workspace-card h-16 animate-pulse bg-muted/25 motion-reduce:animate-none" />
    </div>

    <Teleport to="body">
      <dialog ref="editDialog" class="finance-edit-dialog" :aria-label="t('finance.editEntry')" @cancel="cancelEdit" @close="resetForm" @click="editBackdrop">
        <div class="flex flex-col">
          <div class="flex items-center justify-between border-b border-border/50 px-5 py-3.5">
            <h2 class="text-sm font-semibold sm:text-base">{{ t('finance.editEntry') }}</h2>
            <button type="button" class="finance-icon" :disabled="store.saving" :aria-label="t('common.close')" @click="resetForm"><X class="h-4 w-4" /></button>
          </div>
          <div class="p-5">
            <FinanceEntryForm v-if="editing || editingSchedule" :key="editing?.id || editingSchedule?.id" :entity="tab" :record="editing" :schedule="editingSchedule" :currency="store.summary?.currency || 'TRY'" :draft-id="draftId" @cancel="resetForm" @saved="resetForm" @manage-categories="budgets?.open('')" />
          </div>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>
<script setup lang="ts">
import { useModuleLoad } from '@/lib/workspaceScope'
import { computed, inject, ref, watch, nextTick, onDeactivated } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, X, TrendingUp, Pause, Pencil, Play, RefreshCw, Repeat2, Trash2, Wallet } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import FinanceEntryForm from './FinanceEntryForm.vue'
import FinanceBudgets from './FinanceBudgets.vue'
import FinanceTransactions from './FinanceTransactions.vue'
import { useUIStore } from '@/stores/ui'
import { useFinanceStore } from '../stores/finance'
import { financeCurrencies, money, localFinanceDay, validFinanceDate, openFinanceAnalysisKey, investmentInstrument, quoteSources, type FinanceEntity, type FinanceTransaction, type FinancePosition, type FinanceSchedule } from '../lib/finance'
import { useWorkspacesStore } from '@/stores/workspaces'
import { workspaceNavigationKey, workspaceActiveViewKey } from '@/lib/workspaceNavigation'
const store=useFinanceStore(),workspaces=useWorkspacesStore(),{t,locale}=useI18n()
const openAnalysis=inject(openFinanceAnalysisKey,undefined),ui=useUIStore()
const budgets=ref<InstanceType<typeof FinanceBudgets>>(),editDialog=ref<HTMLDialogElement>()
const schedules=computed(()=>[...(store.summary?.schedules || [])].sort((a,b)=>Number(b.active)-Number(a.active)||a.next_on.localeCompare(b.next_on)))
const nextSchedule=computed(()=>store.month===localFinanceDay().slice(0,7)?schedules.value.find(row=>row.active):undefined)
function shiftMonth(offset:number){const date=new Date(`${store.month}-01T12:00:00Z`);date.setUTCMonth(date.getUTCMonth()+offset);const value=date.toISOString().slice(0,7);if(value>='1900-01'&&value<='2100-12')store.month=value}
function cancelEdit(event:Event){if(store.saving)event.preventDefault()}
function editBackdrop(event:MouseEvent){if(event.target===editDialog.value && !store.saving){const rect=editDialog.value!.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)resetForm()}}
const tab=ref<FinanceEntity>('transaction'),editing=ref<FinanceTransaction|FinancePosition|null>(null),editingSchedule=ref<FinanceSchedule|null>(null),draftId=ref(crypto.randomUUID())
const currencyOptions=financeCurrencies.map(value=>({value,label:value}))
const formatMoney=(value:number|null)=>money(value,store.summary?.currency || 'TRY',locale.value)
const gainColor=(gain:number|null)=>gain==null?'text-muted-foreground':Number(gain)<0?'text-rose-700 dark:text-rose-400':Number(gain)>0?'text-emerald-700 dark:text-emerald-400':''
const gainBadge=(percent:number|null)=>percent==null?'bg-muted/60 text-muted-foreground':Number(percent)<0?'bg-rose-500/10 text-rose-700 dark:text-rose-400':Number(percent)>0?'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400':'bg-muted/60 text-muted-foreground'
const shortDate=(date:string)=>new Date(`${date}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const entryName=(row:{title:string;kind:string})=>['income','expense'].includes(row.title)?t(`finance.${row.kind}`):row.title
const positionName=(row:FinancePosition)=>{const item=investmentInstrument(row);return item && row.price_source!=='manual'?(item.labelKey?t(`finance.${item.labelKey}`):item.label):row.title}
const unitName=(row:FinancePosition)=>{const unit=investmentInstrument(row)?.unit || row.quote_info?.unit;return unit==='g'?t('finance.grams'):unit==='piece'?t('finance.pieces'):t('finance.units')}
const source=(row:FinancePosition)=>quoteSources[row.quote_info?.source || row.price_source]
const metrics=computed(()=>{
 const s=store.summary!
 if(tab.value==='transaction'){
  const net=Number(s.income)-Number(s.expense)
  return [
   {label:t('finance.income'),value:formatMoney(s.income),color:'text-emerald-700 dark:text-emerald-400',hint:''},
   {label:t('finance.expense'),value:formatMoney(s.expense),color:'text-foreground',hint:''},
   {label:t('finance.periodNet'),value:`${net>0?'+':''}${formatMoney(net)}`,color:gainColor(net),hint:t('finance.periodNetHint')},
  ]
 }
 const gain=s.portfolio.count?s.portfolio.gain:0
 return [
  {label:t('finance.cost'),value:formatMoney(s.portfolio.cost),color:'text-foreground',hint:''},
  {label:t(s.portfolio.missing?'finance.knownValue':'finance.currentValue'),value:formatMoney(s.portfolio.count?s.portfolio.value:0),color:'text-foreground',hint:''},
  {label:t('finance.unrealizedGain'),value:`${gain!=null && Number(gain)>0?'+':''}${formatMoney(gain)}`,color:gainColor(s.portfolio.gain),hint:''},
 ]
})
function resetDraft(){draftId.value=crypto.randomUUID()}
function resetForm(){editing.value=null;editingSchedule.value=null;if(editDialog.value?.open)editDialog.value.close()}
onDeactivated(()=>{tab.value='transaction';resetForm()})
async function edit(row:FinanceTransaction|FinancePosition){resetForm();editing.value=row;store.error='';await nextTick();editDialog.value?.showModal()}
async function editSchedule(row:FinanceSchedule){resetForm();editingSchedule.value=row;store.error='';await nextTick();editDialog.value?.showModal()}
function changeTab(view:FinanceEntity){if(store.saving)return;tab.value=view;resetForm();store.error=''}
const navigationIntent=inject(workspaceNavigationKey,null)
const reportView=inject(workspaceActiveViewKey,undefined)
let handledNavigation=-1
if(navigationIntent)watch([navigationIntent,()=>store.saving],([intent,saving])=>{
 if(saving||!intent||intent.module!=='finance'||intent.sequence===handledNavigation||!['transaction','position'].includes(intent.view))return
 handledNavigation=intent.sequence
 if(tab.value!==intent.view)changeTab(intent.view as FinanceEntity)
},{immediate:true})
watch(tab,value=>reportView?.('finance',value),{immediate:true})
async function changeCurrency(value:string){if(financeCurrencies.some(code=>code===value))await store.mutate('settings','update',null,{currency:value})}
async function remove(row:FinanceTransaction|FinancePosition) {
 const scope=workspaces.sessionKey,entity=tab.value
 if(!await ui.showConfirm(t('finance.deleteTitle'),t('finance.deleteBody',{title:row.title}),t('common.delete'),t('common.cancel')) || scope!==workspaces.sessionKey)return
 if(await store.mutate(entity,'delete',row.id,{},row.version) && scope===workspaces.sessionKey)resetForm()
}
async function removeSchedule(row:FinanceSchedule) {
 const scope=workspaces.sessionKey
 if(!await ui.showConfirm(t('finance.deleteSchedule'),t('finance.deleteScheduleBody',{title:row.title}),t('common.delete'),t('common.cancel')) || scope!==workspaces.sessionKey)return
 if(await store.mutateSchedule('delete',row.id,{},row.version) && scope===workspaces.sessionKey)resetForm()
}
async function refresh(){await store.load();if(tab.value==='position')await store.refreshPrices()}
watch(()=>store.month,()=>{if(!store.saving && validFinanceDate(`${store.month}-01`))void store.load()})
useModuleLoad(async()=>{if(await store.load())void store.refreshPrices()})
</script>

<style scoped>
.finance-edit-dialog{width:calc(100vw - 32px);max-width:680px;max-height:calc(100dvh - 32px);margin:auto;padding:0;overflow-y:auto;border:1px solid hsl(var(--border));border-radius:18px;background:hsl(var(--card));color:hsl(var(--foreground));box-shadow:0 24px 80px rgb(0 0 0 / .2)}
.finance-edit-dialog::backdrop{background:rgb(0 0 0 / .4);backdrop-filter:blur(2px)}
</style>
