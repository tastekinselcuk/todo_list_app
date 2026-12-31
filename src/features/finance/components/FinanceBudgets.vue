<template>
  <section class="workspace-card overflow-hidden bg-card/50 p-4" :aria-label="t('finance.budgets')">
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <h2 class="truncate text-sm font-semibold text-foreground">{{ t('finance.budgets') }}</h2>
        <span v-if="budgetRows.length" class="rounded-full bg-muted/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{{ budgetRows.length }}</span>
        <span v-if="overspent" class="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-400">{{ t('finance.budgetOverCount',{count:overspent}) }}</span>
      </div>
      <button type="button" class="finance-icon !h-8 !w-8 rounded-lg" :disabled="store.loading||store.saving" :aria-label="t('finance.manageBudgets')" :title="t('finance.manageBudgets')" @click="open()"><SlidersHorizontal class="h-3.5 w-3.5" /></button>
    </div>

    <div class="mt-3">
      <div v-if="!budgetRows.length" class="flex flex-wrap items-center justify-between gap-2 py-3">
        <p class="text-xs text-muted-foreground">{{ t('finance.budgetEmpty') }}</p>
        <button type="button" class="text-xs font-medium text-primary underline underline-offset-4 hover:text-primary/80" :disabled="store.loading||store.saving" @click="open()">{{ t('finance.setLimit') }}</button>
      </div>

      <div v-else class="divide-y divide-border/40">
        <article
          v-for="row in visibleRows"
          :key="row.id"
          class="py-3 first:pt-0 last:pb-0"
        >
          <div class="flex items-baseline justify-between gap-2">
            <button
              type="button"
              class="min-w-0 truncate text-left text-[13px] font-semibold text-foreground hover:underline focus-visible:underline"
              :disabled="store.saving||store.loading"
              @click="$emit('filter',row.id)"
            >{{ row.name }}<span v-if="row.archived" class="ml-1 text-[11px] font-normal text-muted-foreground">({{ t('finance.archivedCategory') }})</span></button>
            <span
              class="shrink-0 text-xs font-medium tabular-nums"
              :class="remainingColor(row)"
            >{{ t(budgetProgress(row.spent,row.budget).state==='over'?'finance.overLimit':'finance.leftInBudget',{amount:format(Math.abs(budgetProgress(row.spent,row.budget).remaining!))}) }}</span>
          </div>

          <div
            class="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-muted/60"
            role="meter"
            :aria-label="row.name"
            :aria-valuemin="0"
            :aria-valuemax="100"
            :aria-valuenow="budgetProgress(row.spent,row.budget).percent"
            :aria-valuetext="`${format(row.spent)} / ${format(row.budget)}`"
          >
            <div class="h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none" :class="barColor(row)" :style="{width:`${budgetProgress(row.spent,row.budget).percent}%`}" />
          </div>

          <div class="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
            <button
              type="button"
              class="underline-offset-4 hover:text-foreground hover:underline"
              :disabled="store.saving||store.loading"
              :aria-label="`${t('finance.editLimit')}: ${row.name}`"
              @click="open(row.id)"
            >{{ format(row.spent) }} / {{ format(row.budget) }}</button>
            <span>%{{ Math.round(budgetProgress(row.spent,row.budget).percent) }}</span>
          </div>
        </article>
      </div>

      <button v-if="budgetRows.length>4" type="button" class="mt-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground" @click="showAll=!showAll">{{ t(showAll?'finance.showLess':'finance.showAllBudgets',{count:budgetRows.length}) }}</button>

      <div v-if="Number(store.summary?.uncategorized_expense)>0 || unbudgeted>0" class="mt-3.5 space-y-2 border-t border-border/45 pt-3">
        <div v-if="Number(store.summary?.uncategorized_expense)>0" class="flex items-center justify-between gap-2">
          <span class="text-xs text-muted-foreground">{{ t('finance.uncategorizedExpenseLabel') }}</span>
          <button type="button" class="text-xs font-semibold tabular-nums text-foreground underline-offset-4 hover:underline" :disabled="store.saving||store.loading" @click="$emit('filter','uncategorized')">{{ format(store.summary?.uncategorized_expense || 0) }}</button>
        </div>
        <p v-if="unbudgeted>0" class="text-[11px] text-muted-foreground">{{ t('finance.unbudgetedSpend',{amount:format(unbudgeted)}) }}</p>
      </div>
    </div>

    <Teleport to="body">
      <dialog ref="dialog" class="finance-budget-dialog" :aria-label="t('finance.manageBudgets')" @cancel="cancelDialog" @click="backdrop">
        <form class="flex flex-col" @submit.prevent="save">
          <header class="flex items-center justify-between gap-3 border-b border-border/50 px-5 py-4">
            <div>
              <h2 class="text-sm font-semibold sm:text-base">{{ t('finance.manageBudgets') }}</h2>
              <p class="mt-0.5 text-xs text-muted-foreground">{{ monthLabel }}</p>
            </div>
            <button type="button" class="finance-icon" :disabled="store.saving" :aria-label="t('common.close')" @click="close"><X class="h-4 w-4" /></button>
          </header>

          <div class="space-y-4 px-5 py-4">
            <label class="block space-y-1.5">
              <span class="finance-label font-medium">{{ t('finance.category') }}</span>
              <CustomSelect v-model="selectedId" :options="categoryOptions" :disabled="store.saving" :aria-label="t('finance.category')" popover />
            </label>
            <div v-if="!selectedId" class="space-y-1.5">
              <label class="finance-label font-medium" for="finance-new-category">{{ t('finance.categoryName') }}</label>
              <div class="flex gap-2">
                <input id="finance-new-category" v-model="newName" class="finance-input" maxlength="60" :disabled="store.saving" :placeholder="t('finance.categoryExample')" @keydown.enter.prevent="createCategory" />
                <button type="button" class="workspace-add-button shrink-0 whitespace-nowrap !px-3.5" :disabled="offline||store.saving||!newName.trim()" @click="createCategory">{{ t('finance.addCategory') }}</button>
              </div>
            </div>
            <template v-else-if="selected">
              <div class="space-y-1.5">
                <label for="finance-category-name" class="finance-label font-medium">{{ t('finance.categoryName') }}</label>
                <div class="flex gap-2">
                  <input id="finance-category-name" v-model="rename" class="finance-input" maxlength="60" :disabled="store.saving" />
                  <button type="button" class="finance-icon !h-10 !w-10 rounded-xl border border-border/50 bg-background/50" :disabled="offline||store.saving||!rename.trim()||rename.trim()===selected.name" :aria-label="t('finance.renameCategory')" :title="t('finance.renameCategory')" @click="renameCategory"><Check class="h-4 w-4" /></button>
                  <button type="button" class="finance-icon !h-10 !w-10 rounded-xl border border-border/50 bg-background/50" :disabled="offline||store.saving" :aria-label="t(selected.archived?'finance.restoreCategory':'finance.archiveCategory')" :title="t(selected.archived?'finance.restoreCategory':'finance.archiveCategory')" @click="archiveCategory"><ArchiveRestore v-if="selected.archived" class="h-4 w-4" /><Archive v-else class="h-4 w-4" /></button>
                </div>
              </div>
              <label class="block space-y-1.5">
                <span class="finance-label font-medium">{{ t('finance.monthlyLimit') }} · {{ store.summary?.currency }}</span>
                <input v-model="amount" inputmode="decimal" class="finance-input tabular-nums" :disabled="store.saving" :placeholder="t('finance.noLimit')" />
                <span class="block text-[11px] leading-4 text-muted-foreground">{{ t('finance.limitHelp') }}</span>
              </label>
              <label class="block space-y-1.5">
                <span class="finance-label font-medium">{{ t('finance.applyTo') }}</span>
                <CustomSelect v-model="applyScope" :options="scopeOptions" :disabled="store.saving" :aria-label="t('finance.applyTo')" popover />
                <span class="block text-[11px] leading-4 text-muted-foreground">{{ t('finance.limitScopeHint') }}</span>
              </label>
            </template>
            <p v-if="offline" role="status" class="text-xs text-muted-foreground">{{ locale==='tr'?'Kayıt için internet bağlantısı gerekli.':'Connect to the internet to save.' }}</p>
            <p v-if="validation||store.error" role="alert" class="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">{{ t(`finance.${validation||store.error}`) }}</p>
          </div>

          <footer class="flex justify-end gap-2 border-t border-border/50 bg-muted/15 px-5 py-3.5">
            <button type="button" class="rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground" :disabled="store.saving" @click="close">{{ t('common.cancel') }}</button>
            <button type="submit" class="workspace-add-button !h-9 !px-4" :disabled="offline||store.saving||!selected">{{ t('common.save') }}</button>
          </footer>
        </form>
      </dialog>
    </Teleport>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, onDeactivated, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Archive, ArchiveRestore, Check, SlidersHorizontal, X } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useFinanceStore } from '../stores/finance'
import { budgetProgress, money, parseFinanceNumber, type FinanceBudgetCategory } from '../lib/finance'
const props=defineProps<{offline?:boolean}>()
defineEmits<{filter:[id:string]}>()
const store=useFinanceStore(),{t,locale}=useI18n()
const showAll=ref(false),dialog=ref<HTMLDialogElement>(),selectedId=ref(''),newName=ref(''),rename=ref(''),amount=ref(''),applyScope=ref<'month'|'forward'>('month'),validation=ref('')
let newId=crypto.randomUUID()
const categories=computed(()=>store.summary?.budget_categories || [])
const budgetRows=computed(()=>categories.value.filter(row=>row.budget!==null))
const visibleRows=computed(()=>showAll.value?budgetRows.value:budgetRows.value.slice(0,4))
const overspent=computed(()=>budgetRows.value.filter(row=>Number(row.spent)>Number(row.budget)).length)
const unbudgeted=computed(()=>categories.value.filter(row=>row.budget===null).reduce((sum,row)=>sum+Number(row.spent),0))
const selected=computed(()=>categories.value.find(row=>row.id===selectedId.value))
const format=(value:number|null)=>money(value,store.summary?.currency || 'TRY',locale.value)
const monthLabel=computed(()=>new Date(`${store.month}-01T12:00:00Z`).toLocaleDateString(locale.value,{month:'long',year:'numeric',timeZone:'UTC'}))
const categoryOptions=computed(()=>[{value:'',label:t('finance.newCategory')},...categories.value.map(row=>({value:row.id,label:row.name+(row.archived?` · ${t('finance.archivedCategory')}`:'')}))])
const scopeOptions=computed(()=>[{value:'month',label:t('finance.onlyThisMonth')},{value:'forward',label:t('finance.thisAndFuture')}])
const barColor=(row:FinanceBudgetCategory)=>({over:'bg-rose-500',near:'bg-amber-500',used:'bg-amber-500',normal:'bg-sky-500/85 dark:bg-sky-400',none:'bg-muted'})[budgetProgress(row.spent,row.budget).state]
const remainingColor=(row:FinanceBudgetCategory)=>({over:'text-rose-700 dark:text-rose-400',near:'text-amber-700 dark:text-amber-400',used:'text-amber-700 dark:text-amber-400',normal:'text-emerald-700 dark:text-emerald-400',none:'text-muted-foreground'})[budgetProgress(row.spent,row.budget).state]
function fill(){rename.value=selected.value?.name || '';amount.value=selected.value?.budget==null?'':String(selected.value.budget);applyScope.value=selected.value?.budget==null?'forward':'month';validation.value=''}
watch(selectedId,fill)
async function open(id?:string){store.error='';selectedId.value=typeof id==='string'?id:categories.value.find(row=>!row.archived)?.id || '';fill();await nextTick();dialog.value?.showModal()}
function close(){if(!store.saving)dialog.value?.close()}
function cancelDialog(event:Event){if(store.saving)event.preventDefault()}
function backdrop(event:MouseEvent){if(event.target===dialog.value){const rect=dialog.value!.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close()}}
onDeactivated(()=>dialog.value?.close())
async function createCategory(){if(props.offline||!newName.value.trim())return;const id=newId;if(await store.mutateCategory('create',id,{name:newName.value.trim()})){selectedId.value=id;newName.value='';newId=crypto.randomUUID()}}
async function renameCategory(){if(!props.offline&&selected.value)await store.mutateCategory('update',selected.value.id,{name:rename.value.trim()},selected.value.version)}
async function archiveCategory(){if(!props.offline&&selected.value)await store.mutateCategory('update',selected.value.id,{archived:!selected.value.archived},selected.value.version)}
async function save(){
 validation.value='';if(props.offline||!selected.value)return
 const limit=amount.value.trim()?parseFinanceNumber(amount.value):null
 if(amount.value.trim() && limit===null){validation.value='invalidLimit';return}
 if(await store.setBudget(selected.value.id,limit,applyScope.value,selected.value.budget_version))dialog.value?.close()
}
defineExpose({open})
</script>
<style scoped>
.finance-budget-dialog{width:calc(100vw - 32px);max-width:480px;max-height:calc(100dvh - 32px);overflow-y:auto;margin:auto;padding:0;border:1px solid hsl(var(--border));border-radius:18px;background:hsl(var(--card));color:hsl(var(--foreground));box-shadow:0 24px 80px rgb(0 0 0 / .2)}
.finance-budget-dialog::backdrop{background:rgb(0 0 0 / .4);backdrop-filter:blur(2px)}

:global(body:has([data-mobile-app])) .finance-budget-dialog { width:calc(100vw - 16px); max-height:calc(100dvh - max(16px,env(safe-area-inset-top)) - max(16px,env(safe-area-inset-bottom))); overscroll-behavior:contain; }
:global(body:has([data-mobile-app])) .finance-budget-dialog :deep(button) { min-height:44px; }
:global(body:has([data-mobile-app])) .finance-budget-dialog :deep(input) { min-height:44px; font-size:16px; }
:global(body:has([data-mobile-app])) .finance-budget-dialog :deep(.finance-icon) { min-width:44px; }
</style>
