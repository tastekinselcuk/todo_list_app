<template>
  <div class="workspace-content space-y-4 finance-mobile-root">
    <p v-if="mobileOffline" role="status" class="rounded-xl border border-border/60 bg-muted/30 px-3 py-3 text-sm text-muted-foreground">{{ offlineMessage }}</p>
    <div class="workspace-toolbar">
      <div class="flex flex-wrap items-end justify-between gap-2.5 border-b border-border/50 pb-3.5">
        <div class="finance-entry min-w-0">
          <FinanceEntryForm
            v-if="store.summary && store.status!=='setup'"
            :key="draftId+tab"
            :entity="tab"
            :record="null"
            :currency="store.summary.currency"
            :draft-id="draftId"
            :offline="mobileOffline"
            @saved="resetDraft"
            @manage-categories="budgets?.open('')"
            @remove-category="removeCategory"
          />
        </div>

        <div class="ml-auto flex shrink-0 flex-wrap items-end gap-1.5">
          <div v-if="tab==='transaction'" class="space-y-1">
            <span class="finance-label font-medium">{{ t('finance.period') }}</span>
            <div class="inline-flex h-9 items-center rounded-xl border border-border/50 bg-background/55 px-0.5">
              <button type="button" class="finance-icon !h-7 !w-7 rounded-lg" :disabled="store.saving || store.month==='1900-01'" :aria-label="t('finance.previousMonth')" @click="shiftMonth(-1)"><ChevronLeft class="h-3.5 w-3.5" /></button>
              <input v-model="store.month" type="month" min="1900-01" max="2100-12" :aria-label="t('finance.month')" class="h-7 w-[7.25rem] rounded-lg bg-transparent px-1 text-center text-xs font-medium text-foreground outline-none focus-visible:ring-1 focus-visible:ring-primary/30 disabled:opacity-50" :disabled="store.saving" />
              <button type="button" class="finance-icon !h-7 !w-7 rounded-lg" :disabled="store.saving || store.month==='2100-12'" :aria-label="t('finance.nextMonth')" @click="shiftMonth(1)"><ChevronRight class="h-3.5 w-3.5" /></button>
            </div>
          </div>

          <button v-if="openAnalysis" type="button" class="finance-icon !h-9 !w-9 rounded-xl border border-border/50 bg-background/55" :title="t('finance.analysis')" :aria-label="t('finance.analysis')" @click="openAnalysis(store.month)">
            <TrendingUp class="h-4 w-4" />
          </button>

          <button
            type="button"
            class="finance-icon !h-9 !w-9 rounded-xl border border-border/50 bg-background/55"
            :disabled="store.loading || store.pricing || store.saving"
            :title="t(tab==='position'?'finance.refreshPrices':'finance.refresh')"
            :aria-label="t(tab==='position'?'finance.refreshPrices':'finance.refresh')"
            @click="refresh"
          >
            <RefreshCw class="h-4 w-4" :class="(store.loading || store.pricing) && 'animate-spin motion-reduce:animate-none'" />
          </button>
        </div>
        <slot name="sharedStatus" />
      </div>
    </div>

    <div v-if="store.error && store.status!=='setup'" role="alert" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
      <span class="inline-flex items-center gap-2"><AlertCircle class="h-3.5 w-3.5 shrink-0" />{{ t(`finance.${store.error}`) }}</span>
      <button type="button" class="font-medium underline underline-offset-4 hover:opacity-80" :disabled="store.loading" @click="store.load()">{{ t('finance.refresh') }}</button>
    </div>

    <p v-if="store.status==='setup'" role="status" class="rounded-xl border border-border/50 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">{{ t('finance.setup') }}</p>

    <div
      v-else-if="store.summary"
      class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]"
    >
      <div class="min-w-0 space-y-4">
        <section class="grid grid-cols-1 gap-3 sm:grid-cols-3" :aria-label="t(tab==='transaction'?'finance.cashflow':'finance.positions')">
          <article v-for="metric in metrics" :key="metric.label" class="workspace-card min-w-0 bg-card/55 p-4">
            <div class="flex items-start justify-between gap-2">
              <span class="text-xs font-medium text-muted-foreground">{{ metric.label }}</span>
              <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" :class="metric.iconBg">
                <component :is="metric.icon" class="h-3.5 w-3.5" />
              </span>
            </div>
            <strong class="mt-2 block break-words text-xl font-semibold tracking-tight tabular-nums sm:text-2xl" :class="metric.color">{{ metric.value }}</strong>
          </article>
        </section>

        <template v-if="tab==='transaction'">
          <FinanceTransactions :offline="mobileOffline" :month-label="monthLabel" @edit="edit" @remove="remove" />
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
            <button type="button" class="shrink-0 font-medium underline underline-offset-4 hover:opacity-80" :disabled="store.loading || store.pricing || store.saving" @click="store.refreshPrices()">{{ t('finance.refresh') }}</button>
          </div>

          <section class="workspace-card overflow-hidden bg-card/45" :aria-label="t('finance.positions')">
            <div class="flex items-center gap-2 border-b border-border/50 px-4 py-3">
              <h2 class="text-sm font-semibold text-foreground">{{ t('finance.recordedAssets') }}</h2>
              <span v-if="!store.loading" class="rounded-full bg-muted/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.positions.length }}</span>
            </div>

            <template v-if="store.positions.length">
              <div class="hidden items-center gap-3 border-b border-border/45 bg-muted/20 px-4 py-2 text-[11px] font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.95fr)_62px]">
                <span>{{ t('finance.assetAndQty') }}</span>
                <span class="text-right">{{ t('finance.unitPrice') }}</span>
                <span class="text-right">{{ t('finance.totalValue') }}</span>
                <span class="text-right">{{ t('finance.valueChange') }}</span>
                <span class="sr-only">{{ t('finance.entryActions') }}</span>
              </div>

              <article
                v-for="row in store.positions"
                :key="row.id"
                class="border-b border-border/35 px-4 py-3 transition-colors last:border-0 hover:bg-muted/15 md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.95fr)_62px] md:items-center md:gap-3"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="flex min-w-0 items-start gap-3">
                    <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" :class="assetIconStyle(row.kind)">
                      <component :is="assetIcon(row.kind)" class="h-4 w-4" />
                    </span>
                    <div class="min-w-0">
                      <h3 class="truncate text-sm font-medium text-foreground">{{ positionName(row) }}</h3>
                      <p class="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{{ Number(row.quantity).toLocaleString(locale,{maximumFractionDigits:8}) }} {{ unitName(row) }} · {{ shortDayMonth(row.purchased_on) }}</p>
                      <p class="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px]" :class="row.stale || !row.price_at ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground/85'">
                        <template v-if="row.stale">{{ t('finance.lastKnown') }}</template>
                        <template v-else-if="source(row)">
                          <a :href="source(row)!.url" target="_blank" rel="noopener noreferrer" class="underline-offset-2 hover:text-foreground hover:underline">{{ source(row)!.name }}</a>
                        </template>
                        <template v-else-if="row.price_source==='manual'">{{ t('finance.manual') }}</template>
                        <template v-else>{{ t('finance.noPrice') }}</template>
                        <time v-if="row.price_at && !row.stale" :datetime="row.price_at">· {{ shortDayMonth(row.price_at.slice(0,10)) }}</time>
                        <span v-if="row.quote_info?.market_status==='closed'">· {{ t('finance.marketClosed') }}</span>
                      </p>
                    </div>
                  </div>
                  <div class="flex shrink-0 gap-0.5 md:hidden">
                    <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :aria-label="`${t('common.edit')}: ${positionName(row)}`" @click="edit(row)"><Pencil class="h-3.5 w-3.5" /></button>
                    <button type="button" class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive" :disabled="store.saving || mobileOffline" :aria-label="`${t('common.delete')}: ${positionName(row)}`" @click="remove(row)"><Trash2 class="h-3.5 w-3.5" /></button>
                  </div>
                </div>

                <dl class="mt-2.5 grid grid-cols-3 gap-2 border-t border-border/35 pt-2.5 text-xs md:contents md:border-0 md:pt-0">
                  <div class="md:text-right">
                    <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.unitPrice') }}</dt>
                    <dd class="font-medium tabular-nums text-foreground md:text-[13px]">{{ formatMoney(row.price) }}</dd>
                    <dd class="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{{ t('finance.buyShort') }} {{ formatMoney(row.buy_price) }}</dd>
                  </div>
                  <div class="md:text-right">
                    <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.totalValue') }}</dt>
                    <dd class="font-semibold tabular-nums text-foreground md:text-sm">{{ formatMoney(row.current_value) }}</dd>
                  </div>
                  <div class="text-right">
                    <dt class="text-[11px] text-muted-foreground md:sr-only">{{ t('finance.valueChange') }}</dt>
                    <dd class="font-semibold tabular-nums md:text-[13px]" :class="gainColor(row.gain)">
                      {{ row.gain!=null && Number(row.gain)>0?'+':'' }}{{ formatMoney(row.gain) }}
                    </dd>
                    <dd v-if="row.gain_percent!=null" class="mt-0.5 text-[11px] font-medium tabular-nums" :class="gainColor(row.gain_percent)">
                      %{{ Number(row.gain_percent)>0?'+':'' }}{{ Number(row.gain_percent).toLocaleString(locale,{maximumFractionDigits:2}) }}
                    </dd>
                  </div>
                </dl>

                <div class="hidden shrink-0 justify-end gap-0.5 md:flex">
                  <button type="button" class="finance-icon !h-7 !w-7" :disabled="store.saving" :aria-label="`${t('common.edit')}: ${positionName(row)}`" @click="edit(row)"><Pencil class="h-3.5 w-3.5" /></button>
                  <button type="button" class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive" :disabled="store.saving || mobileOffline" :aria-label="`${t('common.delete')}: ${positionName(row)}`" @click="remove(row)"><Trash2 class="h-3.5 w-3.5" /></button>
                </div>
              </article>

              <div class="border-t border-border/45 bg-muted/15 px-4 py-2.5 text-[11px] text-muted-foreground">
                {{ t('finance.assetCount', { count: store.positions.length }) }} · {{ store.summary.currency }}
              </div>
            </template>

            <div v-else-if="!store.loading" class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
              <Wallet class="h-6 w-6 text-muted-foreground/50" />
              <p class="text-xs text-muted-foreground sm:text-sm">{{ t('finance.emptyPositions') }}</p>
            </div>
          </section>
        </template>

        <button v-if="store.more[tab]" type="button" :disabled="store.paging || store.loading" class="w-full rounded-xl border border-border/60 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground disabled:opacity-50" @click="store.loadMore(tab)">{{ t('finance.more') }}</button>
      </div>

      <aside class="min-w-0 space-y-4">
        <template v-if="tab==='transaction'">
          <FinanceBudgets :offline="mobileOffline" ref="budgets" @filter="store.setFilters({category:$event,kind:'expense',search:'',recurring:''})" />

          <section v-if="store.summary.schedules?.length" ref="schedulesCardRef" class="workspace-card bg-card/50 p-4" :aria-label="t('finance.schedules')">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold text-foreground">{{ t('finance.schedules') }}</h2>
              <span class="rounded-full bg-muted/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.summary.schedules.length }}</span>
            </div>

            <div class="mt-2 divide-y divide-border/35">
              <article v-for="row in schedules" :key="row.id" class="flex items-center gap-3 py-3 first:pt-2 last:pb-0" :class="!row.active && 'opacity-55'">
                <span
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  :class="row.kind==='income' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/10 text-rose-700 dark:text-rose-400'"
                >
                  <Wallet v-if="row.kind==='income'" class="h-4 w-4" />
                  <Repeat2 v-else class="h-4 w-4" />
                </span>

                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13px] font-semibold text-foreground">{{ entryName(row) }}</p>
                  <p class="mt-0.5 truncate text-[11px] text-muted-foreground">{{ row.active ? shortDayMonth(row.next_on) : t('finance.paused') }} · {{ t(`finance.${row.cadence}`) }}</p>
                </div>

                <div class="flex shrink-0 items-center gap-1.5">
                  <span
                    class="text-[13px] font-semibold tabular-nums"
                    :class="row.kind==='income' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'"
                  >{{ row.kind==='income' ? '+' : '−' }}{{ formatMoney(row.amount) }}</span>

                  <div class="relative">
                    <button
                      type="button"
                      class="finance-icon !h-7 !w-7 rounded-lg"
                      :disabled="store.saving"
                      :aria-expanded="openScheduleMenuId === row.id"
                      :aria-label="`${t('finance.entryActions')}: ${entryName(row)}`"
                      @click.stop="toggleScheduleMenu(row.id)"
                    >
                      <MoreHorizontal class="h-4 w-4" />
                    </button>

                    <div
                      v-if="openScheduleMenuId === row.id"
                      class="absolute right-0 top-full z-20 mt-1 w-36 rounded-xl border border-border bg-card p-1 shadow-lg"
                    >
                      <button
                        type="button"
                        class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted/50"
                        :disabled="store.saving"
                        @click="openScheduleMenuId = null; editSchedule(row)"
                      >
                        <Pencil class="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{{ t('common.edit') }}</span>
                      </button>
                      <button
                        type="button"
                        class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted/50"
                        :disabled="store.saving || mobileOffline"
                        @click="openScheduleMenuId = null; toggleSchedule(row)"
                      >
                        <Pause v-if="row.active" class="h-3.5 w-3.5 text-muted-foreground" />
                        <Play v-else class="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{{ t(row.active?'finance.pause':'finance.resume') }}</span>
                      </button>
                      <button
                        type="button"
                        class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
                        :disabled="store.saving || mobileOffline"
                        @click="openScheduleMenuId = null; removeSchedule(row)"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                        <span>{{ t('common.delete') }}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </section>
        </template>

        <section v-else class="workspace-card bg-card/50 p-4" :aria-label="t('finance.priceStatus')">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-foreground">{{ t('finance.priceStatus') }}</h2>
            <span v-if="store.positions.length" class="rounded-full bg-muted/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.positions.length }}</span>
          </div>
          <div v-if="store.positions.length" class="mt-3 divide-y divide-border/35">
            <article v-for="row in store.positions" :key="`status-${row.id}`" class="flex items-center gap-2.5 py-2.5 first:pt-0 last:pb-0">
              <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" :class="assetIconStyle(row.kind)">
                <component :is="assetIcon(row.kind)" class="h-3.5 w-3.5" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-xs font-medium text-foreground">{{ positionName(row) }}</p>
                <p class="mt-0.5 truncate text-[11px]" :class="row.stale || !row.price_at ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'">
                  <template v-if="row.stale">{{ t('finance.lastKnown') }}<span v-if="row.quote_info?.market_status==='closed'"> · {{ t('finance.marketClosed') }}</span></template>
                  <template v-else-if="source(row)">{{ source(row)!.name }}<time v-if="row.price_at" :datetime="row.price_at"> · {{ shortDate(row.price_at.slice(0,10)) }}</time></template>
                  <template v-else-if="row.price_source==='manual'">{{ t('finance.manual') }}</template>
                  <template v-else>{{ t('finance.noPrice') }}</template>
                </p>
              </div>
            </article>
          </div>
          <p v-else class="mt-3 text-xs leading-5 text-muted-foreground">{{ t('finance.positionHint') }}</p>
        </section>
      </aside>
    </div>

    <div v-else-if="store.loading" class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]" role="status" :aria-label="t('app.loading')">
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div v-for="n in 3" :key="n" class="workspace-card h-24 animate-pulse bg-card/45 motion-reduce:animate-none" />
        </div>
        <div class="workspace-card h-64 animate-pulse bg-card/40 motion-reduce:animate-none" />
      </div>
      <div class="space-y-4">
        <div class="workspace-card h-44 animate-pulse bg-card/45 motion-reduce:animate-none" />
        <div class="workspace-card h-36 animate-pulse bg-card/40 motion-reduce:animate-none" />
      </div>
    </div>

    <Teleport to="body">
      <dialog ref="editDialog" class="finance-edit-dialog" :aria-label="t('finance.editEntry')" @cancel="cancelEdit" @close="resetForm" @click="editBackdrop">
        <div class="flex flex-col">
          <div class="flex items-center justify-between border-b border-border/50 px-5 py-3.5">
            <h2 class="text-sm font-semibold sm:text-base">{{ t('finance.editEntry') }}</h2>
            <button type="button" class="finance-icon" :disabled="store.saving" :aria-label="t('common.close')" @click="resetForm"><X class="h-4 w-4" /></button>
          </div>
          <div class="p-5">
            <FinanceEntryForm v-if="editing || editingSchedule" :key="editing?.id || editingSchedule?.id" :entity="tab" :record="editing" :schedule="editingSchedule" :currency="store.summary?.currency || 'TRY'" :draft-id="draftId" :offline="mobileOffline" @cancel="resetForm" @saved="resetForm" @manage-categories="budgets?.open('')" @remove-category="removeCategory" />
          </div>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>
<script setup lang="ts">
import { useModuleLoad } from '@/lib/workspaceScope'
import { computed, inject, ref, watch, nextTick, onBeforeUnmount, onDeactivated, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Coins, DollarSign, MoreHorizontal, Pause, Pencil, Play, RefreshCw, Repeat2, Trash2, TrendingUp, Wallet, X } from 'lucide-vue-next'
import FinanceEntryForm from './FinanceEntryForm.vue'
import FinanceBudgets from './FinanceBudgets.vue'
import FinanceTransactions from './FinanceTransactions.vue'
import { useUIStore } from '@/stores/ui'
import { useFinanceStore } from '../stores/finance'
import { money, validFinanceDate, openFinanceAnalysisKey, investmentInstrument, quoteSources, type FinanceEntity, type FinanceTransaction, type FinancePosition, type FinanceSchedule } from '../lib/finance'
import { useWorkspacesStore } from '@/stores/workspaces'
import { workspaceNavigationKey, workspaceActiveViewKey } from '@/lib/workspaceNavigation'
const store=useFinanceStore(),workspaces=useWorkspacesStore(),{t,locale}=useI18n()
const openAnalysis=inject(openFinanceAnalysisKey,undefined),ui=useUIStore()
const mobileOffline=ref(false)
const offlineMessage=computed(()=>locale.value==='tr'?'Çevrimdışısınız. Finans kayıtları düzenlenemez; bağlantı kurulduğunda tekrar deneyin.':'You are offline. Finance changes require a connection; try again when online.')
function updateConnectivity(){
 if(typeof document==='undefined'||typeof navigator==='undefined')return
 mobileOffline.value=!!document.querySelector('[data-mobile-app]')&&(navigator.onLine===false||document.documentElement.dataset.mobileNetwork==='offline')
}
function writeAvailable(){updateConnectivity();return !mobileOffline.value}
async function toggleSchedule(row:FinanceSchedule){if(writeAvailable())await store.mutateSchedule(row.active?'pause':'resume',row.id,{},row.version)}
const budgets=ref<InstanceType<typeof FinanceBudgets>>(),editDialog=ref<HTMLDialogElement>(),schedulesCardRef=ref<HTMLElement>()
const openScheduleMenuId=ref<string|null>(null)
function toggleScheduleMenu(id:string){openScheduleMenuId.value=openScheduleMenuId.value===id?null:id}
function onDocClick(event:MouseEvent){if(openScheduleMenuId.value && schedulesCardRef.value && !schedulesCardRef.value.contains(event.target as Node))openScheduleMenuId.value=null}
function onDocKeydown(event:KeyboardEvent){if(openScheduleMenuId.value && event.key==='Escape')openScheduleMenuId.value=null}
onMounted(()=>{if(typeof document!=='undefined'){document.addEventListener('click',onDocClick);document.addEventListener('keydown',onDocKeydown);updateConnectivity();window.addEventListener('online',updateConnectivity);window.addEventListener('offline',updateConnectivity);window.addEventListener('pomodolist:mobile-network',updateConnectivity)}})
onBeforeUnmount(()=>{if(typeof document!=='undefined'){document.removeEventListener('click',onDocClick);document.removeEventListener('keydown',onDocKeydown);window.removeEventListener('online',updateConnectivity);window.removeEventListener('offline',updateConnectivity);window.removeEventListener('pomodolist:mobile-network',updateConnectivity)}})
const schedules=computed(()=>[...(store.summary?.schedules || [])].sort((a,b)=>Number(b.active)-Number(a.active)||a.next_on.localeCompare(b.next_on)))
const monthLabel=computed(()=>new Date(`${store.month}-01T12:00:00Z`).toLocaleDateString(locale.value,{month:'long',year:'numeric',timeZone:'UTC'}))
function shiftMonth(offset:number){const date=new Date(`${store.month}-01T12:00:00Z`);date.setUTCMonth(date.getUTCMonth()+offset);const value=date.toISOString().slice(0,7);if(value>='1900-01'&&value<='2100-12')store.month=value}
function cancelEdit(event:Event){if(store.saving)event.preventDefault()}
function editBackdrop(event:MouseEvent){if(event.target===editDialog.value && !store.saving){const rect=editDialog.value!.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)resetForm()}}
const tab=ref<FinanceEntity>('transaction'),editing=ref<FinanceTransaction|FinancePosition|null>(null),editingSchedule=ref<FinanceSchedule|null>(null),draftId=ref(crypto.randomUUID())
const formatMoney=(value:number|null)=>money(value,store.summary?.currency || 'TRY',locale.value)
const gainColor=(gain:number|null)=>gain==null?'text-muted-foreground':Number(gain)<0?'text-rose-700 dark:text-rose-400':Number(gain)>0?'text-emerald-700 dark:text-emerald-400':'text-foreground'
const shortDate=(date:string)=>new Date(`${date}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const shortDayMonth=(date:string)=>new Date(`${date}T12:00:00Z`).toLocaleDateString(locale.value,{day:'2-digit',month:'short',timeZone:'UTC'})
const entryName=(row:{title:string;kind:string})=>['income','expense'].includes(row.title)?t(`finance.${row.kind}`):row.title
const positionName=(row:FinancePosition)=>{const item=investmentInstrument(row);return item && row.price_source!=='manual'?(item.labelKey?t(`finance.${item.labelKey}`):item.label):row.title}
const unitName=(row:FinancePosition)=>{const unit=investmentInstrument(row)?.unit || row.quote_info?.unit;return unit==='g'?t('finance.grams'):unit==='piece'?t('finance.pieces'):t('finance.units')}
const source=(row:FinancePosition)=>quoteSources[row.quote_info?.source || row.price_source]
const assetIcon=(kind:string)=>kind==='forex'?DollarSign:kind==='metal'||kind==='crypto'?Coins:kind==='stock'?TrendingUp:Wallet
const assetIconStyles:Record<string,string>={
 forex:'bg-sky-500/10 text-sky-700 dark:text-sky-400',
 metal:'bg-amber-500/10 text-amber-700 dark:text-amber-400',
 crypto:'bg-violet-500/10 text-violet-700 dark:text-violet-400',
 stock:'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
}
const assetIconStyle=(kind:string)=>assetIconStyles[kind] || 'bg-muted/60 text-muted-foreground'
const metrics=computed(()=>{
 const s=store.summary!
 if(tab.value==='transaction'){
  const net=Number(s.income)-Number(s.expense)
  return [
   {label:t('finance.income'),value:formatMoney(s.income),color:'text-emerald-700 dark:text-emerald-400',icon:ArrowDownLeft,iconBg:'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'},
   {label:t('finance.expense'),value:formatMoney(s.expense),color:'text-rose-700 dark:text-rose-400',icon:ArrowUpRight,iconBg:'bg-rose-500/10 text-rose-700 dark:text-rose-400'},
   {label:t('finance.periodNet'),value:`${net>0?'+':''}${formatMoney(net)}`,color:gainColor(net),icon:Wallet,iconBg:net<0?'bg-rose-500/10 text-rose-700 dark:text-rose-400':'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'},
  ]
 }
 const gain=s.portfolio.count?s.portfolio.gain:0
 return [
  {label:t('finance.cost'),value:formatMoney(s.portfolio.cost),color:'text-foreground',icon:Wallet,iconBg:'bg-muted/60 text-muted-foreground'},
  {label:t(s.portfolio.missing?'finance.knownValue':'finance.currentValue'),value:formatMoney(s.portfolio.count?s.portfolio.value:0),color:'text-foreground',icon:TrendingUp,iconBg:'bg-muted/60 text-muted-foreground'},
  {label:t('finance.unrealizedGain'),value:`${gain!=null && Number(gain)>0?'+':''}${formatMoney(gain)}`,color:gainColor(s.portfolio.gain),icon:ArrowUpRight,iconBg:gain!=null && Number(gain)<0?'bg-rose-500/10 text-rose-700 dark:text-rose-400':'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'},
 ]
})
function resetDraft(){draftId.value=crypto.randomUUID()}
function resetForm(){editing.value=null;editingSchedule.value=null;if(editDialog.value?.open)editDialog.value.close()}
onDeactivated(()=>{tab.value='transaction';openScheduleMenuId.value=null;resetForm()})
async function edit(row:FinanceTransaction|FinancePosition){resetForm();editing.value=row;store.error='';await nextTick();editDialog.value?.showModal()}
async function editSchedule(row:FinanceSchedule){resetForm();editingSchedule.value=row;store.error='';await nextTick();editDialog.value?.showModal()}
function changeTab(view:FinanceEntity){if(store.saving)return;tab.value=view;openScheduleMenuId.value=null;resetForm();store.error=''}
const navigationIntent=inject(workspaceNavigationKey,null)
const reportView=inject(workspaceActiveViewKey,undefined)
let handledNavigation=-1
if(navigationIntent)watch([navigationIntent,()=>store.saving],([intent,saving])=>{
 if(saving||!intent||intent.module!=='finance'||intent.sequence===handledNavigation||!['transaction','position'].includes(intent.view))return
 handledNavigation=intent.sequence
 if(tab.value!==intent.view)changeTab(intent.view as FinanceEntity)
},{immediate:true})
watch(tab,value=>reportView?.('finance',value),{immediate:true})
async function remove(row:FinanceTransaction|FinancePosition) {
 if(!writeAvailable())return
 const scope=workspaces.sessionKey,entity=tab.value
 if(!await ui.showConfirm(t('finance.deleteTitle'),t('finance.deleteBody',{title:row.title}),t('common.delete'),t('common.cancel')) || scope!==workspaces.sessionKey||!writeAvailable())return
 if(await store.mutate(entity,'delete',row.id,{},row.version) && scope===workspaces.sessionKey)resetForm()
}
async function removeCategory(id:string) {
 if(!writeAvailable())return
 const row=(store.summary?.budget_categories || []).find(item=>item.id===id && !item.archived)
 if(!row)return
 const scope=workspaces.sessionKey
 if(!await ui.showConfirm(t('finance.deleteCategory'),t('finance.deleteCategoryBody',{name:row.name}),t('common.delete'),t('common.cancel')) || scope!==workspaces.sessionKey||!writeAvailable())return
 await store.mutateCategory('update',row.id,{archived:true},row.version)
}
async function removeSchedule(row:FinanceSchedule) {
 if(!writeAvailable())return
 const scope=workspaces.sessionKey
 if(!await ui.showConfirm(t('finance.deleteSchedule'),t('finance.deleteScheduleBody',{title:row.title}),t('common.delete'),t('common.cancel')) || scope!==workspaces.sessionKey||!writeAvailable())return
 if(await store.mutateSchedule('delete',row.id,{},row.version) && scope===workspaces.sessionKey)resetForm()
}
async function refresh(){await store.load();if(tab.value==='position')await store.refreshPrices()}
watch(()=>store.month,()=>{if(!store.saving && validFinanceDate(`${store.month}-01`))void store.load()})
useModuleLoad(async()=>{if(await store.load())void store.refreshPrices()})
</script>

<style scoped>
.finance-entry { flex: 1 1 min(100%, 50rem); container-type: inline-size; }
.finance-entry:empty { display: none; }
.finance-edit-dialog{width:calc(100vw - 32px);max-width:680px;max-height:calc(100dvh - 32px);margin:auto;padding:0;overflow-y:auto;border:1px solid hsl(var(--border));border-radius:18px;background:hsl(var(--card));color:hsl(var(--foreground));box-shadow:0 24px 80px rgb(0 0 0 / .2)}
.finance-edit-dialog::backdrop{background:rgb(0 0 0 / .4);backdrop-filter:blur(2px)}

:global([data-mobile-app]) .finance-mobile-root :deep(button:not([role="tab"])) { min-height:44px; }
:global([data-mobile-app]) .finance-mobile-root :deep(.finance-icon), :global(body:has([data-mobile-app])) .finance-edit-dialog :deep(.finance-icon) { min-width:44px; min-height:44px; }
:global([data-mobile-app]) .finance-mobile-root :deep(input[type="month"]) { min-height:44px; font-size:16px; }
:global([data-mobile-app]) .finance-mobile-root :deep(.finance-entry) { flex-basis:100%; }
:global([data-mobile-app]) .finance-mobile-root :deep(time), :global([data-mobile-app]) .finance-mobile-root :deep(dd) { overflow-wrap:anywhere; }
:global(body:has([data-mobile-app])) .finance-edit-dialog { max-height:calc(100dvh - max(16px,env(safe-area-inset-top)) - max(16px,env(safe-area-inset-bottom))); width:calc(100vw - 16px); overscroll-behavior:contain; }
</style>
