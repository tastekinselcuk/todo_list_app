<template>
  <section class="space-y-2.5" :aria-label="t('finance.transactions')">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <h2 class="text-xs font-semibold text-foreground sm:text-sm">{{ t('finance.transactions') }}</h2>
        <span v-if="!store.loading" class="rounded-full bg-muted/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ store.transactions.length }}</span>
      </div>
      <div class="flex max-w-full flex-wrap items-center gap-1.5">
        <CustomSelect :model-value="store.filters.kind" :options="kindOptions" :disabled="store.saving" :aria-label="t('finance.type')" size="sm" class="w-28" @update:model-value="store.setFilters({kind:$event})" />
        <CustomSelect :model-value="store.filters.category" :options="categoryOptions" :disabled="store.saving" :aria-label="t('finance.category')" size="sm" class="w-36 max-w-full sm:w-40" @update:model-value="store.setFilters({category:$event})" />
        <CustomSelect :model-value="store.filters.recurring" :options="repeatOptions" :disabled="store.saving" :aria-label="t('finance.repeat')" size="sm" class="w-32" @update:model-value="store.setFilters({recurring:$event})" />
        <button v-if="store.filtered" type="button" class="finance-icon !h-8 !w-8 rounded-lg border border-border/50 bg-background/50" :disabled="store.saving" :aria-label="t('finance.clearFilters')" :title="t('finance.clearFilters')" @click="clear"><X class="h-3.5 w-3.5" /></button>
      </div>
    </div>

    <div v-if="store.filtered && !store.loading" class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border/50 bg-muted/20 px-3 py-2 text-xs text-muted-foreground" role="status">
      <span class="font-medium text-foreground">{{ t('finance.filteredCount',{count:store.filteredTotals.count}) }}</span>
      <span class="tabular-nums">{{ t('finance.income') }} <strong class="font-medium text-emerald-700 dark:text-emerald-400">{{ format(store.filteredTotals.income) }}</strong></span>
      <span class="tabular-nums">{{ t('finance.expense') }} <strong class="font-medium text-foreground">{{ format(store.filteredTotals.expense) }}</strong></span>
      <span class="tabular-nums">{{ t('finance.periodNet') }} <strong class="font-semibold" :class="filteredNetColor">{{ filteredNet > 0 ? '+' : '' }}{{ format(filteredNet) }}</strong></span>
    </div>

    <div v-if="store.loading" class="workspace-card overflow-hidden bg-card/40" role="status" :aria-label="t('app.loading')">
      <div v-for="n in 3" :key="n" class="flex items-center gap-3 border-b border-border/35 px-4 py-3 last:border-0">
        <div class="h-8 w-8 shrink-0 animate-pulse rounded-xl bg-muted/50 motion-reduce:animate-none" />
        <div class="flex-1 space-y-1.5">
          <div class="h-3.5 w-1/3 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
          <div class="h-2.5 w-1/4 animate-pulse rounded bg-muted/40 motion-reduce:animate-none" />
        </div>
        <div class="h-4 w-16 animate-pulse rounded bg-muted/50 motion-reduce:animate-none" />
      </div>
    </div>

    <div v-else class="workspace-card overflow-hidden bg-card/40">
      <section v-for="group in groups" :key="group.day">
        <h3 class="flex items-center justify-between border-b border-border/50 bg-muted/25 px-3.5 py-2 text-[11px] font-medium text-muted-foreground sm:px-4">
          <time :datetime="group.day">{{ date(group.day) }}</time>
          <span class="tabular-nums">{{ group.items.length }}</span>
        </h3>
        <article
          v-for="row in group.items"
          :key="row.id"
          class="flex items-center gap-1.5 border-b border-border/35 px-2.5 py-1 last:border-0 transition-colors hover:bg-muted/20 sm:gap-2 sm:px-4"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:gap-3"
            :disabled="store.saving"
            :aria-label="`${t('common.edit')}: ${entryName(row)}`"
            @click="$emit('edit',row)"
          >
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              :class="row.kind==='income'?'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400':'bg-rose-500/10 text-rose-700 dark:text-rose-400'"
            >
              <ArrowDownLeft v-if="row.kind==='income'" class="h-4 w-4" />
              <ArrowUpRight v-else class="h-4 w-4" />
            </span>

            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5 text-[13px] font-medium text-foreground sm:text-sm">
                <span class="truncate">{{ entryName(row) }}</span>
                <Repeat2 v-if="row.recurring_id" class="h-3 w-3 shrink-0 text-muted-foreground" :aria-label="t('finance.recurringEntry')" />
              </span>
              <span class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                <span class="truncate rounded-md bg-muted/55 px-1.5 py-0.5">{{ row.category_id?row.category:t('finance.uncategorized') }}</span>
                <span :class="row.kind==='income'?'text-emerald-700/90 dark:text-emerald-400/90':'text-muted-foreground'">{{ t(`finance.${row.kind}`) }}</span>
                <span v-if="row.note" class="min-w-0 truncate text-muted-foreground/80">· {{ row.note }}</span>
              </span>
            </span>

            <span
              class="shrink-0 text-right text-[13px] font-semibold tabular-nums sm:text-sm"
              :class="row.kind==='income'?'text-emerald-700 dark:text-emerald-400':'text-foreground'"
            >{{ row.kind==='income'?'+':'−' }}{{ format(row.amount) }}</span>
          </button>

          <div class="flex shrink-0 items-center gap-0.5">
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
              :disabled="store.saving"
              :aria-label="`${t('common.delete')}: ${entryName(row)}`"
              :title="t('common.delete')"
              @click="$emit('remove',row)"
            ><Trash2 class="h-3.5 w-3.5" /></button>
          </div>
        </article>
      </section>

      <div v-if="!groups.length" class="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
        <ReceiptText class="h-6 w-6 text-muted-foreground/50" />
        <p class="text-xs text-muted-foreground sm:text-sm">{{ t(store.filtered?'finance.noMatches':'finance.emptyTransactions') }}</p>
        <button v-if="store.filtered" type="button" class="mt-1 text-xs font-medium text-primary underline underline-offset-4 hover:text-primary/80" @click="clear">{{ t('finance.clearFilters') }}</button>
      </div>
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
defineEmits<{edit:[row:FinanceTransaction];remove:[row:FinanceTransaction]}>()
const store=useFinanceStore(),{t,locale}=useI18n()
function clear(){void store.setFilters({search:'',kind:'',category:'',recurring:''})}
const kindOptions=computed(()=>[{value:'',label:t('finance.allTypes')},...['expense','income'].map(value=>({value,label:t(`finance.${value}`)}))])
const categoryOptions=computed(()=>[{value:'',label:t('finance.allCategories')},{value:'uncategorized',label:t('finance.uncategorized')},...(store.summary?.budget_categories || []).map(row=>({value:row.id,label:row.name}))])
const repeatOptions=computed(()=>[{value:'',label:t('finance.allEntries')},{value:'yes',label:t('finance.schedules')},{value:'no',label:t('finance.once')}])
const filteredNet=computed(()=>Number(store.filteredTotals.income)-Number(store.filteredTotals.expense))
const filteredNetColor=computed(()=>filteredNet.value<0?'text-rose-700 dark:text-rose-400':filteredNet.value>0?'text-emerald-700 dark:text-emerald-400':'text-foreground')
const groups=computed(()=>{
 const result:{day:string;items:FinanceTransaction[]}[]=[]
 for(const row of store.transactions){let group=result[result.length-1];if(!group || group.day!==row.occurred_on){group={day:row.occurred_on,items:[]};result.push(group)}group.items.push(row)}
 return result
})
const format=(value:number)=>money(value,store.summary?.currency || 'TRY',locale.value)
const date=(day:string)=>new Date(`${day}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const entryName=(row:FinanceTransaction)=>['income','expense'].includes(row.title)?t(`finance.${row.kind}`):row.title
</script>
