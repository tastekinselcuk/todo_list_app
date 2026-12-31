<template>
  <section class="workspace-card overflow-hidden bg-card/45" :aria-label="t('finance.transactions')">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
      <div class="flex items-center gap-2">
        <h2 class="text-sm font-semibold text-foreground">{{ t('finance.movements') }}</h2>
        <span v-if="!store.loading" class="rounded-full bg-muted/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.transactions.length }}</span>
      </div>
      <div class="flex max-w-full flex-wrap items-center gap-1.5">
        <CustomSelect :model-value="store.filters.kind" :options="kindOptions" :disabled="store.saving" :aria-label="t('finance.type')" size="sm" class="w-[6.75rem]" @update:model-value="store.setFilters({kind:$event})" />
        <CustomSelect :model-value="store.filters.category" :options="categoryOptions" :disabled="store.saving" :aria-label="t('finance.category')" size="sm" class="w-32 max-w-full sm:w-36" @update:model-value="store.setFilters({category:$event})" />
        <CustomSelect :model-value="store.filters.recurring" :options="repeatOptions" :disabled="store.saving" :aria-label="t('finance.repeat')" size="sm" class="w-[7.5rem]" @update:model-value="store.setFilters({recurring:$event})" />
        <button v-if="store.filtered" type="button" class="finance-icon !h-8 !w-8 rounded-lg border border-border/50 bg-background/50" :disabled="store.saving" :aria-label="t('finance.clearFilters')" :title="t('finance.clearFilters')" @click="clear"><X class="h-3.5 w-3.5" /></button>
      </div>
    </div>

    <div v-if="store.filtered && !store.loading" class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/45 bg-muted/20 px-4 py-2 text-xs text-muted-foreground" role="status">
      <span class="font-medium text-foreground">{{ t('finance.filteredCount',{count:store.filteredTotals.count}) }}</span>
      <span class="tabular-nums">{{ t('finance.income') }} <strong class="font-medium text-emerald-700 dark:text-emerald-400">{{ format(store.filteredTotals.income) }}</strong></span>
      <span class="tabular-nums">{{ t('finance.expense') }} <strong class="font-medium text-rose-700 dark:text-rose-400">{{ format(store.filteredTotals.expense) }}</strong></span>
      <span class="tabular-nums">{{ t('finance.periodNet') }} <strong class="font-semibold" :class="filteredNetColor">{{ filteredNet > 0 ? '+' : '' }}{{ format(filteredNet) }}</strong></span>
    </div>

    <div v-if="store.loading" role="status" :aria-label="t('app.loading')">
      <div v-for="n in 4" :key="n" class="flex items-center gap-3 border-b border-border/35 px-4 py-3 last:border-0">
        <div class="h-3 w-11 shrink-0 animate-pulse rounded bg-muted/45 motion-reduce:animate-none" />
        <div class="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-muted/50 motion-reduce:animate-none" />
        <div class="flex-1 space-y-1.5">
          <div class="h-3.5 w-1/3 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
          <div class="h-2.5 w-1/4 animate-pulse rounded bg-muted/35 motion-reduce:animate-none" />
        </div>
        <div class="h-4 w-20 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
      </div>
    </div>

    <template v-else-if="store.transactions.length">
      <div class="hidden items-center gap-3 border-b border-border/45 bg-muted/20 px-4 py-2 text-[11px] font-medium text-muted-foreground md:grid md:grid-cols-[64px_minmax(0,1.7fr)_minmax(0,0.85fr)_88px_minmax(104px,0.9fr)_62px]">
        <span>{{ t('finance.date') }}</span>
        <span>{{ t('finance.description') }}</span>
        <span>{{ t('finance.category') }}</span>
        <span>{{ t('finance.repeat') }}</span>
        <span class="text-right">{{ t('finance.amount') }}</span>
        <span class="sr-only">{{ t('finance.entryActions') }}</span>
      </div>

      <article
        v-for="row in store.transactions"
        :key="row.id"
        class="border-b border-border/35 px-4 py-2.5 transition-colors last:border-0 hover:bg-muted/15 md:grid md:grid-cols-[64px_minmax(0,1.7fr)_minmax(0,0.85fr)_88px_minmax(104px,0.9fr)_62px] md:items-center md:gap-3"
      >
        <time :datetime="row.occurred_on" class="hidden text-xs tabular-nums text-muted-foreground md:block">{{ shortDate(row.occurred_on) }}</time>

        <div class="finance-transaction-row flex min-w-0 items-center justify-between gap-2 md:contents">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:gap-3"
            :disabled="store.saving"
            :aria-label="`${t('common.edit')}: ${entryName(row)}`"
            @click="$emit('edit',row)"
          >
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
              :class="row.kind==='income'?'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400':'bg-rose-500/10 text-rose-700 dark:text-rose-400'"
            >
              <ArrowDownLeft v-if="row.kind==='income'" class="h-4 w-4" />
              <ArrowUpRight v-else class="h-4 w-4" />
            </span>

            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-medium text-foreground sm:text-sm">{{ entryName(row) }}</span>
              <span v-if="row.note" class="block truncate text-[11px] text-muted-foreground/80">{{ row.note }}</span>
              <span class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground md:hidden">
                <time :datetime="row.occurred_on" class="tabular-nums">{{ shortDate(row.occurred_on) }}</time>
                <span>·</span>
                <span class="truncate">{{ row.category_id ? row.category : t('finance.uncategorized') }}</span>
                <span>·</span>
                <span class="inline-flex items-center gap-0.5">
                  <Repeat2 v-if="row.recurring_id" class="h-3 w-3" />
                  {{ t(row.recurring_id ? 'finance.recurringShort' : 'finance.singleEntry') }}
                </span>
              </span>
            </span>
          </button>

          <div class="finance-mobile-row-actions flex shrink-0 items-center gap-1.5 md:hidden">
            <span
              class="text-right text-[13px] font-semibold tabular-nums"
              :class="row.kind==='income'?'text-emerald-700 dark:text-emerald-400':'text-rose-700 dark:text-rose-400'"
            >{{ row.kind==='income'?'+':'−' }}{{ format(row.amount) }}</span>
            <button
              type="button"
              class="finance-icon !h-7 !w-7"
              :disabled="store.saving"
              :aria-label="`${t('common.edit')} (${entryName(row)})`"
              :title="t('common.edit')"
              @click="$emit('edit',row)"
            ><Pencil class="h-3.5 w-3.5" /></button>
            <button
              type="button"
              class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive"
              :disabled="store.saving || offline"
              :aria-label="`${t('common.delete')}: ${entryName(row)}`"
              :title="t('common.delete')"
              @click="$emit('remove',row)"
            ><Trash2 class="h-3.5 w-3.5" /></button>
          </div>
        </div>

        <span class="hidden min-w-0 truncate text-xs text-muted-foreground md:block">{{ row.category_id ? row.category : t('finance.uncategorized') }}</span>

        <span class="hidden items-center gap-1 truncate text-xs text-muted-foreground md:inline-flex">
          <Repeat2 v-if="row.recurring_id" class="h-3 w-3 shrink-0" :aria-label="t('finance.recurringEntry')" />
          <span>{{ t(row.recurring_id ? 'finance.recurringShort' : 'finance.singleEntry') }}</span>
        </span>

        <span
          class="hidden text-right text-[13px] font-semibold tabular-nums md:block"
          :class="row.kind==='income'?'text-emerald-700 dark:text-emerald-400':'text-rose-700 dark:text-rose-400'"
        >{{ row.kind==='income'?'+':'−' }}{{ format(row.amount) }}</span>

        <div class="hidden shrink-0 justify-end gap-0.5 md:flex">
          <button
            type="button"
            class="finance-icon !h-7 !w-7"
            :disabled="store.saving"
            :aria-label="`${t('common.edit')} (${entryName(row)})`"
            :title="t('common.edit')"
            @click="$emit('edit',row)"
          ><Pencil class="h-3.5 w-3.5" /></button>
          <button
            type="button"
            class="finance-icon !h-7 !w-7 hover:!bg-destructive/10 hover:!text-destructive"
            :disabled="store.saving || offline"
            :aria-label="`${t('common.delete')}: ${entryName(row)}`"
            :title="t('common.delete')"
            @click="$emit('remove',row)"
          ><Trash2 class="h-3.5 w-3.5" /></button>
        </div>
      </article>

      <div class="border-t border-border/45 bg-muted/15 px-4 py-2.5 text-[11px] text-muted-foreground">
        {{ t('finance.transactionCount', { count: store.transactions.length }) }}<template v-if="monthLabel"> · {{ monthLabel }}</template>
      </div>
    </template>

    <div v-else class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <ReceiptText class="h-6 w-6 text-muted-foreground/50" />
      <p class="text-xs text-muted-foreground sm:text-sm">{{ t(store.filtered?'finance.noMatches':'finance.emptyTransactions') }}</p>
      <button v-if="store.filtered" type="button" class="mt-1 text-xs font-medium text-primary underline underline-offset-4 hover:text-primary/80" @click="clear">{{ t('finance.clearFilters') }}</button>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDownLeft, ArrowUpRight, Pencil, ReceiptText, Repeat2, Trash2, X } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useFinanceStore } from '../stores/finance'
import { money, type FinanceTransaction } from '../lib/finance'
defineProps<{monthLabel?:string;offline?:boolean}>()
defineEmits<{edit:[row:FinanceTransaction];remove:[row:FinanceTransaction]}>()
const store=useFinanceStore(),{t,locale}=useI18n()
function clear(){void store.setFilters({search:'',kind:'',category:'',recurring:''})}
const kindOptions=computed(()=>[{value:'',label:t('finance.allTypes')},...['expense','income'].map(value=>({value,label:t(`finance.${value}`)}))])
const categoryOptions=computed(()=>[{value:'',label:t('finance.allCategories')},{value:'uncategorized',label:t('finance.uncategorized')},...(store.summary?.budget_categories || []).map(row=>({value:row.id,label:row.name}))])
const repeatOptions=computed(()=>[{value:'',label:t('finance.allEntries')},{value:'yes',label:t('finance.schedules')},{value:'no',label:t('finance.once')}])
const filteredNet=computed(()=>Number(store.filteredTotals.income)-Number(store.filteredTotals.expense))
const filteredNetColor=computed(()=>filteredNet.value<0?'text-rose-700 dark:text-rose-400':filteredNet.value>0?'text-emerald-700 dark:text-emerald-400':'text-foreground')
const format=(value:number)=>money(value,store.summary?.currency || 'TRY',locale.value)
const shortDate=(day:string)=>new Date(`${day}T12:00:00Z`).toLocaleDateString(locale.value,{day:'2-digit',month:'short',timeZone:'UTC'})
const entryName=(row:FinanceTransaction)=>['income','expense'].includes(row.title)?t(`finance.${row.kind}`):row.title
</script>

<style scoped>
@media(max-width:639px){
 :global([data-mobile-app]) .finance-transaction-row { flex-wrap:wrap; }
 :global([data-mobile-app]) .finance-mobile-row-actions { width:100%; justify-content:flex-end; flex-wrap:wrap; }
 :global([data-mobile-app]) .finance-mobile-row-actions > span { margin-right:auto; min-width:0; overflow-wrap:anywhere; }
}
</style>
