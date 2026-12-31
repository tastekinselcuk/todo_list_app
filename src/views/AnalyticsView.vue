<template>
  <div class="page-width-transition mx-auto w-full min-w-0 max-w-[98%] space-y-5 pb-8">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div><h1 class="text-lg font-semibold tracking-tight">{{ t('app.analytics') }}</h1><p class="mt-1 text-xs text-muted-foreground">{{ t('analytics.subtitle') }}</p></div>
      <div class="flex flex-wrap items-center gap-2">
        <CustomSelect v-model="workspace" :options="workspaceOptions" :aria-label="t('analytics.workspace')" size="sm" class="w-40" />
        <CustomSelect v-model="preset" :options="presetOptions" :aria-label="t('analytics.period')" size="sm" class="w-32" />
        <button type="button" class="analytics-icon" :disabled="refreshing" :title="t('analytics.refresh')" :aria-label="t('analytics.refresh')" @click="load"><RefreshCw :class="['h-3.5 w-3.5', refreshing && 'animate-spin motion-reduce:animate-none']" /></button>
        <button type="button" class="analytics-icon" :disabled="!report||exporting" :title="t('analytics.export')" :aria-label="t('analytics.export')" @click="exportReport"><Download class="h-3.5 w-3.5" /></button>
      </div>
    </header>
    <p v-if="exportFailed" role="alert" class="text-xs text-destructive">{{ t('common.exportFailed') }}</p>
    <div class="flex flex-wrap items-center justify-between gap-3 text-xs">
      <div class="flex items-center gap-1 rounded-xl border border-border/60 bg-card/60 p-1" role="group" :aria-label="t('analytics.activityScope')">
        <button v-for="choice in [true,false]" :key="String(choice)" type="button" :aria-pressed="personal===choice" :class="['rounded-lg px-3 py-1.5 transition-colors',personal===choice ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground']" @click="personal=choice">{{ t(choice ? 'analytics.myActivity' : 'analytics.areaActivity') }}</button>
      </div>
      <div v-if="preset==='custom'" class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-2 text-muted-foreground">{{ t('analytics.from') }}<input v-model="from" type="date" :max="today" class="analytics-date" /></label>
        <label class="flex items-center gap-2 text-muted-foreground">{{ t('analytics.to') }}<input v-model="to" type="date" :max="today" class="analytics-date" /></label>
      </div>
      <span v-else class="text-muted-foreground">{{ dateLabel }} · {{ timezone }}</span>
    </div>

    <div v-if="status==='setup'" class="workspace-card bg-card/40 p-5 text-sm" role="status"><h2 class="font-medium">{{ t('analytics.setupTitle') }}</h2><p class="mt-2 max-w-xl text-xs leading-6 text-muted-foreground">{{ t('analytics.setupBody') }}</p></div>
    <div v-else-if="status==='error'" class="workspace-card flex flex-wrap items-center justify-between gap-3 bg-card/40 p-5 text-sm" role="alert"><span>{{ t(error==='range' ? 'analytics.invalidRange' : 'analytics.loadError') }}</span><button type="button" class="text-xs font-medium text-primary" @click="load">{{ t('analytics.retry') }}</button></div>
    <div v-else-if="!report" class="grid grid-cols-2 gap-3 sm:grid-cols-4" role="status" :aria-label="t('analytics.loading')"><div v-for="n in 4" :key="n" class="workspace-card h-24 animate-pulse bg-muted/30 motion-reduce:animate-none" /></div>
    <template v-else>
      <p v-if="!fullCoverage" class="flex items-start gap-2 text-xs leading-5 text-muted-foreground"><Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />{{ t('analytics.coverage', { date: recordingLabel }) }}</p>
      <p v-if="pending || storageFailed" class="text-xs leading-5 text-amber-700 dark:text-amber-400" role="status">{{ t(storageFailed ? 'analytics.storageIssue' : 'analytics.pendingSync',{count:pending}) }}</p>

      <div class="context-panel grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button v-for="metric in metrics" :key="metric.key" type="button" class="workspace-card bg-card/40 px-4 py-3.5 text-left" @click="chooseMetric(metric.key)">
          <span class="flex items-center justify-between gap-2 text-xs text-muted-foreground">{{ metric.label }}<component :is="metric.icon" class="h-3.5 w-3.5" /></span>
          <span class="mt-2 block text-xl font-semibold tracking-tight tabular-nums">{{ metric.value }}</span>
          <span class="mt-1 block text-[11px] leading-4 text-muted-foreground">{{ metric.hint }}</span>
        </button>
      </div>

      <div class="context-panel grid gap-4 lg:grid-cols-2">
        <section ref="focusPanel" class="workspace-card min-w-0 bg-card/40 p-4">
          <div class="mb-4 flex items-center justify-between gap-2"><h2 class="text-sm font-medium">{{ t('analytics.focusTrend') }}</h2><span class="text-[11px] text-muted-foreground">{{ t('analytics.minutes') }}</span></div>
          <AnalyticsChart :rows="focusRows" :series="focusSeries" :label="t('analytics.focusTrend')" :selected="selectedDay" @select="selectDay" />
          <p v-if="sum.seconds===0" class="mt-3 text-xs leading-5 text-muted-foreground">{{ t(historyKnown ? 'analytics.focusEmpty' : 'analytics.historyEmpty') }}</p>
          <div v-if="focusAllocation.length" class="mt-4 space-y-2.5 border-t border-border/50 pt-3" :aria-label="t('pomoNotes.privateFocus')">
            <div v-for="allocation in focusAllocation" :key="allocation.key" class="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[11px]">
              <span class="text-muted-foreground">{{ allocation.label }}</span><span class="tabular-nums">{{ duration(allocation.seconds) }}</span>
              <div class="col-span-2 h-1 overflow-hidden rounded-full bg-muted/70"><div class="h-full rounded-full bg-primary/65" :style="{width:`${allocation.share}%`}" /></div>
            </div>
          </div>
        </section>
        <section class="workspace-card min-w-0 bg-card/40 p-4">
          <div class="mb-4 flex items-center justify-between gap-2"><h2 class="text-sm font-medium">{{ t('analytics.taskFlow') }}</h2><span class="text-[11px] text-muted-foreground">{{ t('analytics.itemsUnit') }}</span></div>
          <AnalyticsChart :rows="taskRows" :series="taskSeries" :label="t('analytics.taskFlow')" :selected="selectedDay" @select="selectDay" />
          <p class="mt-3 text-[11px] leading-5 text-muted-foreground">{{ t('analytics.stockHint') }}</p>
        </section>
      </div>

      <section v-if="insights.length || aiSummary" class="workspace-card bg-card/30 px-4 py-3">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-xs font-medium">{{ t('analytics.findings') }}</h2>
          <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50" :disabled="aiLoading" @click="generateAiInsight">{{ aiLoading ? '...' : 'AI ile Yorumla' }}</button>
        </div>
        <ul v-if="insights.length" class="flex flex-col gap-2 text-xs leading-5 text-muted-foreground"><li v-for="insight in insights" :key="insight.key"><button type="button" class="flex items-start gap-2 text-left hover:text-foreground" @click="chooseMetric(insight.target)"><span class="mt-2 h-1 w-1 shrink-0 rounded-full bg-primary/60" />{{ insight.text }}</button></li></ul>
        <p v-if="aiSummary" class="mt-2.5 border-t border-border/40 pt-2.5 text-xs leading-5 text-foreground whitespace-pre-line">{{ aiSummary }}</p>
      </section>
      <section v-else class="workspace-card flex items-center justify-between gap-3 bg-card/30 px-4 py-3">
        <span class="text-xs text-muted-foreground">{{ t('analytics.findings') }}</span>
        <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50" :disabled="aiLoading" @click="generateAiInsight">{{ aiLoading ? '...' : 'AI ile Yorumla' }}</button>
      </section>

      <section v-for="panel in reportPanels" :key="panel" :ref="element => setReportPanel(panel, element as HTMLElement | null)" :aria-labelledby="`analytics-${panel}-heading`" class="context-panel workspace-card bg-card/40">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
          <h2 :id="`analytics-${panel}-heading`" class="text-sm font-medium">{{ t(`analytics.${panel}`) }}</h2>
          <span class="text-[11px] text-muted-foreground">{{ panel==='daily' ? (selectedDay ? formatDate(selectedDay) : dateLabel) : t('analytics.currentState') }}</span>
        </header>
        <template v-if="panel==='backlog'">
          <div class="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4">
            <button v-for="(bucket,index) in buckets" :key="bucket.min" type="button" :aria-pressed="ageFilter===index" :class="['rounded-xl border px-3 py-2.5 text-left transition-colors', ageFilter===index ? 'border-primary/40 bg-primary/5' : 'border-border/60 hover:bg-muted/40']" @click="ageFilter=ageFilter===index ? null : index; limits.backlog=12">
              <span class="text-[11px] text-muted-foreground">{{ t(`analytics.age${index}`) }}</span><span class="mt-1 block text-sm font-semibold tabular-nums">{{ bucket.count }}</span><span class="mt-2 block h-1 overflow-hidden rounded-full bg-muted"><span class="block h-full rounded-full bg-primary/60" :style="{width:`${bucket.count/Math.max(1,...buckets.map(b=>b.count))*100}%`}" /></span>
            </button>
          </div>
        </template>
        <div v-if="panel==='plans'" class="grid gap-3 border-b border-border/50 p-4 sm:grid-cols-2">
          <div v-for="period in periods" :key="period.key"><div class="mb-1.5 flex justify-between text-xs"><span>{{ t(`dashboard.home.periods.${period.key}`) }}</span><span class="text-muted-foreground">{{ t('analytics.planCompleted',{done:period.done,total:period.total}) }}</span></div><div class="flex h-1.5 overflow-hidden rounded-full bg-muted"><span class="bg-primary/65" :style="{width:`${period.done/Math.max(1,period.total)*100}%`}" /><span class="bg-amber-500/55" :style="{width:`${period.carried/Math.max(1,period.total)*100}%`}" /></div></div>
          <p class="text-[11px] text-muted-foreground sm:col-span-2">{{ t('analytics.planLegend') }}</p>
        </div>
        <div v-if="panel==='daily'" class="overflow-x-auto">
          <table class="w-full text-left text-xs"><caption class="sr-only">{{ t('analytics.daily') }}</caption><thead class="text-muted-foreground"><tr><th v-for="key in ['day','focus','created','completed','reopened','deleted','pending']" :key="key" class="whitespace-nowrap px-4 py-3 font-normal">{{ t(`analytics.${key}`) }}</th></tr></thead><tbody><tr v-for="day in visibleDays" :key="day.day" class="border-t border-border/40 hover:bg-muted/30"><td class="whitespace-nowrap px-4 py-3">{{ formatDate(day.day) }}</td><td class="px-4 py-3 tabular-nums">{{ knownDay(day.day) || day.seconds>0 ? `${Math.round(Number(day.seconds)/60)} ${t('analytics.minShort')}` : '—' }}</td><td v-for="key in ['created','completed','reopened','deleted','pending'] as const" :key="key" class="px-4 py-3 tabular-nums">{{ knownDay(day.day) ? day[key] ?? '—' : '—' }}</td></tr></tbody></table>
          <button v-if="selectedDay" type="button" class="m-4 text-xs text-primary" @click="selectedDay=null">{{ t('analytics.allDays') }}</button>
        </div>
        <template v-else>
          <ul v-if="detailItems[panel].length" class="divide-y divide-border/40 px-4">
            <li v-for="item in detailItems[panel].slice(0,limits[panel])" :key="`${item.module}:${item.record_id}`" class="flex items-center justify-between gap-4 py-3"><div class="min-w-0"><p class="truncate text-sm">{{ item.title || t('analytics.untitled') }}</p><p class="mt-1 text-[11px] text-muted-foreground">{{ moduleLabel(item.module) }} · {{ t('analytics.daysOld',{count:itemAge(item,today,timezone)}) }}<span v-if="item.carry_count"> · {{ t('analytics.carriedTimes',{count:item.carry_count}) }}</span></p></div><button type="button" class="analytics-icon shrink-0" :disabled="!canOpen(item)" :title="!canOpen(item) ? t('analytics.unavailableModule') : undefined" :aria-label="t('analytics.openModule',{module:moduleLabel(item.module)})" @click="openItem(item)"><ArrowUpRight class="h-3.5 w-3.5" /></button></li>
          </ul>
          <p v-else class="p-6 text-center text-xs text-muted-foreground">{{ t(panel==='plans' ? 'analytics.plansEmpty' : 'analytics.backlogEmpty') }}</p>
          <button v-if="detailItems[panel].length>limits[panel]" type="button" class="w-full border-t border-border/40 py-3 text-xs text-muted-foreground hover:text-foreground" @click="limits[panel]+=12">{{ t('analytics.more',{count:detailItems[panel].length-limits[panel]}) }}</button>
        </template>
      </section>
      <p class="text-[11px] leading-5 text-muted-foreground">{{ t('analytics.privacy') }}</p>
    </template>
    <section ref="financePanel" class="context-panel space-y-4 border-t border-border/50 pt-5" aria-labelledby="finance-analysis-heading">
      <header class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="finance-analysis-heading" class="text-sm font-semibold">{{ t('pageNav.analytics.finance') }}</h2>
        <CustomSelect v-if="!workspace" v-model="financeWorkspace" :options="financeWorkspaceOptions" :aria-label="t('finance.selectWorkspace')" size="sm" class="w-40" />
      </header>
      <FinanceReport :workspace-id="workspace || financeWorkspace" :initial-month="props.financeMonth" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ArrowUpRight, Clock3, Download, Info, ListTodo, RefreshCw, Repeat2, Timer } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import AnalyticsChart from '@/features/analytics/components/AnalyticsChart.vue'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useAnalyticsReport } from '@/features/analytics/composables/useAnalyticsReport'
import { ageBuckets, comparisonAvailable, itemAge, localDay, percentChange, reportRange, totals, type AnalyticsItem, type DatePreset } from '@/features/analytics/lib/reports'
const emit=defineEmits<{'enter-workspace':[id:string]}>()
const {t,locale}=useI18n(),workspaces=useWorkspacesStore()
const FinanceReport=defineAsyncComponent(()=>import('@/features/finance/components/FinanceReport.vue'))
const props=defineProps<{initialSection?:'activity'|'finance';financeMonth?:string}>()
const financePanel = ref<HTMLElement>()
async function revealFinance() { await nextTick(); scroll(financePanel.value) }
watch(() => props.initialSection, value => { if (value === 'finance') void revealFinance() })
onMounted(() => { if (props.initialSection === 'finance') void revealFinance() })
const workspace=ref(workspaces.activeId),preset=ref<DatePreset>('week'),personal=ref(true)
const financeWorkspace=ref(workspaces.activeId)
const timezone=ref(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
const today=computed(()=>localDay(new Date(),timezone.value))
const initial=reportRange('week',timezone.value),from=ref(initial.from),to=ref(initial.to)
const {report,previous,status,error,refreshing,pending,storageFailed,load}=useAnalyticsReport({workspace,preset,from,to,personal,timezone})
const workspaceOptions=computed(()=>[{value:'',label:t('analytics.allWorkspaces')},...workspaces.items.map(w=>({value:w.id,label:w.name+(w.archived_at ? ` · ${t('analytics.archived')}` : '')}))])
const financeWorkspaceOptions=computed(()=>workspaceOptions.value.filter(option=>option.value))
const presetOptions=computed(()=>['week','month','custom'].map(value=>({value,label:t(`analytics.${value}`)})))
const formatDate=(day:string)=>new Date(`${day}T12:00:00Z`).toLocaleDateString(locale.value,{day:'numeric',month:'short',timeZone:'UTC'})
const dateLabel=computed(()=>report.value ? `${formatDate(report.value.date_from)} – ${formatDate(report.value.date_to)}` : '')
const recordingLabel=computed(()=>report.value ? new Date(report.value.recording_started_at).toLocaleString(locale.value,{timeZone:timezone.value,dateStyle:'medium',timeStyle:'short'}) : '')
const fullCoverage=computed(()=>report.value ? comparisonAvailable(report.value) : false)
const knownDay=(day:string)=>Boolean(report.value && day>=localDay(new Date(report.value.recording_started_at),timezone.value))
const historyKnown=computed(()=>report.value ? knownDay(report.value.date_to) : false)
const sum=computed(()=>report.value ? totals(report.value) : {seconds:0,created:0,completed:0,reopened:0,deleted:0})
const comparison=computed(()=>previous.value && comparisonAvailable(previous.value) ? totals(previous.value) : null)
const focusDelta=computed(()=>comparison.value ? percentChange(sum.value.seconds,comparison.value.seconds) : null)
const openItems=computed(()=>report.value?.items.filter(i=>!i.completed) || [])
const oldItems=computed(()=>openItems.value.filter(i=>itemAge(i,today.value,timezone.value)>30))
const carried=computed(()=>openItems.value.filter(i=>i.module==='plans' && i.carry_count>0))
const duration=(seconds:number)=>`${Math.floor(Math.round(seconds/60)/60)} ${t('analytics.hourShort')} ${Math.round(seconds/60)%60} ${t('analytics.minShort')}`
const focusAllocation=computed(()=>{
  const allocation=report.value?.focus_breakdown
  if(!allocation)return []
  const total=Object.values(allocation).reduce((sum,seconds)=>sum+Number(seconds||0),0)
  return (['task','free','unavailable'] as const).filter(key=>Number(allocation[key])>0).map(key=>({key,seconds:Number(allocation[key]),share:total?Number(allocation[key])/total*100:0,
    label:t(`pomoNotes.${key==='task'?'linkedFocus':key==='free'?'freeFocus':'unknownFocus'}`)}))
})
const metrics=computed(()=>[
  {key:'focus',label:t('analytics.recordedFocus'),icon:Timer,value:historyKnown.value || sum.value.seconds>0 ? duration(sum.value.seconds) : '—',hint:focusDelta.value===null ? t('analytics.focusHint') : t('analytics.comparison',{value:`${focusDelta.value>0 ? '+' : ''}${focusDelta.value}%`})},
  {key:'daily',label:t('analytics.completed'),icon:ListTodo,value:historyKnown.value ? sum.value.completed : '—',hint:t('analytics.uniqueHint')},
  {key:'backlog',label:t('analytics.olderThan30'),icon:Clock3,value:oldItems.value.length,hint:t('analytics.currentState')},
  {key:'plans',label:t('analytics.carried'),icon:Repeat2,value:carried.value.length,hint:t('analytics.carriedHint')},
])
const reportPanels = ['backlog', 'plans', 'daily'] as const
type ReportPanel = typeof reportPanels[number]
const selectedDay=ref<string|null>(null),ageFilter=ref<number|null>(null)
const limits=reactive<Record<ReportPanel,number>>({backlog:12,plans:12,daily:12})
const focusPanel=ref<HTMLElement>(),reportPanelElements=ref<Partial<Record<ReportPanel,HTMLElement>>>({})
function setReportPanel(panel:ReportPanel,element:HTMLElement|null) {
  if(element)reportPanelElements.value[panel]=element
  else delete reportPanelElements.value[panel]
}
watch(()=>[workspace.value,preset.value,from.value,to.value,personal.value],()=>{selectedDay.value=null;ageFilter.value=null;limits.backlog=12;limits.plans=12})
const focusRows=computed(()=>report.value?.daily.map((d,index)=>({day:d.day,current:knownDay(d.day) || d.seconds>0 ? Number(d.seconds)/60 : null,previous:comparison.value ? Number(previous.value?.daily[index]?.seconds || 0)/60 : null})) || [])
const focusSeries=computed(()=>[...(comparison.value ? [{key:'previous',label:t('analytics.previousPeriod'),color:'hsl(var(--muted-foreground) / .25)'}] : []),{key:'current',label:t('analytics.selectedPeriod'),color:'hsl(var(--primary))'}])
const taskRows=computed(()=>report.value?.daily.map(d=>({day:d.day,created:knownDay(d.day) ? d.created : null,completed:knownDay(d.day) ? d.completed : null,pending:d.pending})) || [])
const taskSeries=computed(()=>[{key:'created',label:t('analytics.created'),color:'hsl(var(--muted-foreground) / .35)'},{key:'completed',label:t('analytics.completed'),color:'hsl(var(--primary))'},{key:'pending',label:t('analytics.pending'),color:'hsl(var(--foreground) / .65)',type:'line' as const}])
const buckets=computed(()=>ageBuckets(report.value?.items || [],today.value,timezone.value))
const detailItems=computed(()=>({
  backlog:[...openItems.value].filter(item=>ageFilter.value===null || (itemAge(item,today.value,timezone.value)>=buckets.value[ageFilter.value].min && itemAge(item,today.value,timezone.value)<=buckets.value[ageFilter.value].max)).sort((a,b)=>a.item_created_at.localeCompare(b.item_created_at)),
  plans:[...carried.value].sort((a,b)=>a.item_created_at.localeCompare(b.item_created_at)),
  daily:[],
}))
const periods=computed(()=>['daily','weekly','monthly','yearly'].map(key=>{const items=report.value?.items.filter(i=>i.module==='plans' && i.period===key) || [];return {key,total:items.length,done:items.filter(i=>i.completed).length,carried:items.filter(i=>!i.completed && i.carry_count>0).length}}))
const visibleDays=computed(()=>report.value?.daily.filter(d=>!selectedDay.value || d.day===selectedDay.value) || [])
const insights=computed(()=>{
  const list=[]
  if (historyKnown.value && sum.value.created>sum.value.completed) list.push({key:'flow',target:'daily',text:t('analytics.flowFinding',{created:sum.value.created,completed:sum.value.completed})})
  if (oldItems.value.length) list.push({key:'age',target:'backlog',text:t('analytics.ageFinding',{count:oldItems.value.length,days:Math.max(...oldItems.value.map(i=>itemAge(i,today.value,timezone.value)))})})
  if (carried.value.length) list.push({key:'carry',target:'plans',text:t('analytics.carryFinding',{count:carried.value.length})})
  return list.slice(0,3)
})
const moduleLabel=(module:string)=>t(`workspace.modules.${module==='quick'?'plans':module}Name`)
function scroll(panel?:HTMLElement) {panel?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'})}
async function chooseMetric(key:string) {
 if(key!=='focus' && !reportPanels.includes(key as ReportPanel))return
 selectedDay.value=null
 if(key==='backlog'){ageFilter.value=null;limits.backlog=12}
 if(key==='plans')limits.plans=12
 await nextTick();scroll(key==='focus'?focusPanel.value:reportPanelElements.value[key as ReportPanel])
}
async function selectDay(day:string) {selectedDay.value=selectedDay.value===day ? null : day;await nextTick();scroll(reportPanelElements.value.daily)}
function canOpen(item:AnalyticsItem) {return workspaces.available.some(w=>w.id===(item.workspace_id || workspace.value) && w.active_modules.includes(item.module==='quick'?'plans':item.module))}
function openItem(item:AnalyticsItem) {
  if(!canOpen(item))return
  const wid=item.workspace_id || workspace.value
  if(wid!==workspaces.activeId)workspaces.switchTo(wid)
  emit('enter-workspace',item.module==='quick'?'plans':item.module)
}
const aiSummary=ref(''),aiLoading=ref(false)
async function generateAiInsight() {
  if(aiLoading.value)return
  aiLoading.value=true
  try {
    const wid=workspace.value || workspaces.activeId
    const {invokeAiAssistant}=await import('@/features/ai/lib/aiClient')
    const prompt=`Dönem analizi (${dateLabel.value}): Odak ${duration(sum.value.seconds)}, Tamamlanan ${sum.value.completed}, 30+ gün bekleyen ${oldItems.value.length}, Devreden plan ${carried.value.length}. Bu dönem için kısa verimlilik yorumu ve 2 somut öneri ver.`
    const res=await invokeAiAssistant({workspace_id:wid,mode:'analyze',prompt})
    aiSummary.value=res.reply || 'Dönem analizi hazır.'
  } catch {
    aiSummary.value=`Özet (${dateLabel.value}): ${duration(sum.value.seconds)} odak, ${sum.value.completed} tamamlanan iş, ${oldItems.value.length} bekleyen ve ${carried.value.length} devreden plan.`
  } finally {
    aiLoading.value=false
  }
}
const exporting=ref(false),exportFailed=ref(false)
let exportDisposed=false
onBeforeUnmount(()=>{exportDisposed=true})
async function exportReport() {
  if(!report.value||exporting.value)return
  const current=report.value
  exporting.value=true;exportFailed.value=false
  try{
  const lines=['day,focus_seconds,created,completed_unique,reopened,deleted,pending']
  for(const d of report.value.daily) lines.push([d.day,knownDay(d.day) || d.seconds>0 ? d.seconds : '',...(knownDay(d.day) ? [d.created,d.completed,d.reopened,d.deleted,d.pending ?? ''] : ['','','','',''])].join(','))
  const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),filename=`analytics-${current.date_from}-${current.date_to}.csv`
  if(exportDisposed||report.value!==current)return
  if(typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true){
    const {downloadBlob}=await import('@/lib/mobileTransfer')
    await downloadBlob(blob,filename,{isCurrent:()=>!exportDisposed&&report.value===current})
  }else{
    const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  }catch{exportFailed.value=true}finally{exporting.value=false}
}
</script>

<style scoped>
.analytics-icon { display:flex; align-items:center; justify-content:center; height:2rem; width:2rem; border-radius:.65rem; color:hsl(var(--muted-foreground)); transition:background 150ms,color 150ms; }
.analytics-icon:hover { background:hsl(var(--muted)/.6);color:hsl(var(--foreground)); }
.analytics-icon:disabled { opacity:.4; }
.analytics-date { height:2rem; max-width:10rem; padding:0 .6rem; border:1px solid hsl(var(--border)/.6); border-radius:.65rem; background:hsl(var(--card)/.6); color:hsl(var(--foreground)); color-scheme:light; }
:global(.dark) .analytics-date { color-scheme:dark; }
button:focus-visible,.analytics-date:focus-visible { outline:2px solid hsl(var(--primary)/.45);outline-offset:3px; }
section { scroll-margin-top:5rem; }
@media(prefers-reduced-motion:reduce) { * {transition:none !important;} }
</style>
