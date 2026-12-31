<script setup lang="ts">
import { computed,inject,ref,onMounted,onActivated,onDeactivated,onUnmounted,watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowUpRight,Check,Copy,FileText,History,Trash2,Play,Pause } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useSearchReveal } from '@/lib/searchNavigation'
import { useModuleAccess,useModuleLoad,useWorkspaceDraft } from '@/lib/workspaceScope'
import { workspaceNavigationKey,workspaceActiveViewKey } from '@/lib/workspaceNavigation'
import { usePomodoroStore } from '@/features/pomodoro/stores/pomodoro'
import { useSettingsStore } from '@/stores/settings'
import { useUIStore } from '@/stores/ui'
import { usePlansStore,type Plan } from '../stores/plans'
import { firstPopulatedPeriod,periodStart,periods,type Period } from '../lib/periods'
const {canWrite}=useModuleAccess('plans'),store=usePlansStore(),timer=usePomodoroStore(),settings=useSettingsStore(),ui=useUIStore(),{locale,t}=useI18n()
const copy=computed(()=>locale.value==='tr'?{
 timeless:'Hızlı Not',daily:'Günlük',weekly:'Haftalık',monthly:'Aylık',yearly:'Yıllık',placeholder:'Aklında ne var?',add:'Ekle',archive:'Geçmişi göster',current:'Bu dönem',done:'tamamlandı',pending:'yapılacak',carried:'Önceki dönemden',history:'Geçmiş dönemler',historyEmpty:'Henüz geçmiş bir dönem yok.',setup:'Planlar yüklenemedi. Bağlantıyı kontrol et; yeni kurulumda PLANS_SETUP.md dosyasındaki güncellemeyi tamamla.',retry:'Tekrar dene',complete:'Tamamla',undo:'Tamamlanmadı olarak işaretle',copy:'Kopyala',copied:'Kopyalandı',copyFailed:'Kopyalama başarısız',delete:'Sil',deleteFailed:'Plan silinemedi',focus:'Odaklan',pause:'Duraklat',next:'Sıradaki odak',goals:'Pomodoro ayarları',sessions:'Oturum hedefi',minutes:'Oturum süresi (dakika)',save:'Kaydet',cancel:'Vazgeç',focusFailed:'Odak başlatılamadı. Veritabanı güncellemesini ve bağlantını kontrol et.',goalHint:'Hedefe ulaşmak planı otomatik tamamlamaz.',notes:'Plan notu',notesPlaceholder:'Bu plan için detay, kontrol listesi veya AI notu ekleyin...',titleLabel:'Başlık'
}:{timeless:'Quick Notes',daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly',placeholder:'What’s on your mind?',add:'Add',archive:'Show history',current:'This period',done:'completed',pending:'to do',carried:'Carried forward',history:'Past periods',historyEmpty:'No past periods yet.',setup:'Could not load plans. Check your connection and complete the update in PLANS_SETUP.md.',retry:'Retry',complete:'Complete',undo:'Mark incomplete',copy:'Copy',copied:'Copied',copyFailed:'Could not copy',delete:'Delete',deleteFailed:'Could not delete plan',focus:'Focus',pause:'Pause',next:'Next focus',goals:'Pomodoro settings',sessions:'Session goal',minutes:'Session duration (minutes)',save:'Save',cancel:'Cancel',focusFailed:'Could not start focus. Check the database update and your connection.',goalHint:'Reaching the goal does not complete the plan automatically.',notes:'Plan note',notesPlaceholder:'Add details, checklist, or AI notes for this plan...',titleLabel:'Title'})
const selected=ref<Period>('timeless'),inputPeriod=ref<Period>('timeless'),title=ref(''),showHistory=ref(false),today=ref(new Date())
const layoutDraft=useWorkspaceDraft('plans-card-layout','list')
// Retire the old compact preference without changing this workspace's records.
watch(layoutDraft,value=>{if(value!=='list'&&value!=='grid')layoutDraft.value='list'},{immediate:true})
const layout=computed({get:()=>layoutDraft.value==='grid'?'grid':'list',set:(value:string)=>{if(value==='list'||value==='grid')layoutDraft.value=value}})
const editingNoteId=ref(''),titleDraft=ref(''),noteDraft=ref('')
function plainNotePreview(raw?:string){return String(raw||'').replace(/<[^>]+>/g,' ').replace(/[#*_`~>-]/g,' ').replace(/\s+/g,' ').trim()}
function toggleNoteEditor(plan:Plan){
 if(editingNoteId.value===plan.id){editingNoteId.value='';titleDraft.value='';noteDraft.value='';return}
 editingNoteId.value=plan.id;titleDraft.value=plan.title;noteDraft.value=plan.notes||''
}
async function savePlanNote(plan:Plan){
 if(!editable(plan)||store.isSaving(plan.id))return
 const current=store.plans.find(p=>p.id===plan.id&&p.source===plan.source)
 if(current&&await store.update(current,{title:titleDraft.value.trim()||current.title,notes:noteDraft.value.trim()})){editingNoteId.value='';titleDraft.value='';noteDraft.value=''}
}
let periodChosen=false
const periodOptions=computed(()=>periods.map(value=>({value,label:copy.value[value]})))
const inPeriod=(plan:Plan,period:Period)=>plan.period===period&&(period==='timeless'||plan.period_date===periodStart(period,today.value,store.timezone))
const currentPlans=computed(()=>store.plans.filter(plan=>inPeriod(plan,selected.value)))
const active=computed(()=>currentPlans.value.filter(plan=>!plan.completed).sort((a,b)=>b.history.length-a.history.length))
const completed=computed(()=>currentPlans.value.filter(plan=>plan.completed))
// Quick notes keep their creation order even when completion changes.
const displayedPlans=computed(()=>selected.value==='timeless'
 ? [...currentPlans.value].reverse().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))
 : [...active.value,...completed.value])
const emptyMessage=computed(()=>selected.value==='timeless'?(locale.value==='tr'?'Henüz hızlı not eklenmedi.':'No quick notes added yet.'):locale.value==='tr'?`Henüz ${copy.value[selected.value].toLocaleLowerCase('tr-TR')} plan eklenmedi.`:`No ${copy.value[selected.value].toLowerCase()} plans added yet.`)
const archived=computed(()=>{
 if(selected.value==='timeless')return []
 const groups=new Map<string,{id:string;title:string;completed:boolean}[]>()
 for(const plan of store.plans.filter(plan=>plan.period===selected.value))for(const entry of [...plan.history,{date:plan.period_date,completed:plan.completed}]){
  if(entry.date>=periodStart(selected.value,today.value,store.timezone))continue
  const rows=groups.get(entry.date)||[];rows.push({id:plan.id,title:plan.title,completed:entry.completed});groups.set(entry.date,rows)
 }
 return [...groups.entries()].sort(([a],[b])=>b.localeCompare(a))
})
function formatDate(value:string,period=selected.value){const date=new Date(value+'T12:00:00'),language=locale.value==='tr'?'tr-TR':'en-GB';if(period==='yearly')return String(date.getFullYear());if(period==='monthly')return date.toLocaleDateString(language,{month:'long',year:'numeric'});const start=date.toLocaleDateString(language,{day:'numeric',month:'long',year:'numeric'});if(period!=='weekly')return start;date.setDate(date.getDate()+6);return start+' – '+date.toLocaleDateString(language,{day:'numeric',month:'long'})}
const count=(period:Period)=>store.plans.filter(plan=>inPeriod(plan,period)).length
const editable=(plan:Plan)=>plan.can_write??canWrite.value
async function refresh(choose=false){today.value=new Date();if(await store.load()&&choose&&!periodChosen){selected.value=firstPopulatedPeriod(store.plans,today.value,store.timezone);inputPeriod.value=selected.value;periodChosen=true}}
async function add(){if(!await store.load())return;if(await store.add(title.value,inputPeriod.value)){selected.value=inputPeriod.value;title.value='';today.value=new Date()}}
async function toggle(plan:Plan){if(!editable(plan)||store.isSaving(plan.id))return;if(periodStart('daily',new Date(),store.timezone)!==periodStart('daily',today.value,store.timezone)&&!await store.load())return;const current=store.plans.find(p=>p.id===plan.id&&p.source===plan.source);if(current&&await store.update(current,{completed:!current.completed})){if(current.completed&&current.focus)timer.completedTask(current.focus.id);else if(current.focus&&timer.currentTarget?.id===current.focus.id)timer.updateTarget({...timer.currentTarget,completed:false})}today.value=new Date()}
async function copyPlan(plan:Plan){try{await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(plan.title):navigator.clipboard.writeText(plan.title));ui.addToast(copy.value.copied,'success')}catch{ui.addToast(copy.value.copyFailed,'error')}}
async function deletePlan(plan:Plan){if(!editable(plan)||store.busy||store.isSaving(plan.id))return;if(plan.focus?.id===timer.currentTarget?.id){await timer.clearFocus();if(timer.error)return}if(await store.remove(plan.id,plan.source||'plans')){if(plan.focus)timer.forgetTask(plan.focus.id)}else ui.addToast(copy.value.deleteFailed,'error')}
const isSelected=(plan:Plan)=>Boolean(plan.focus&&timer.currentTarget?.id===plan.focus.id)
const isRunning=(plan:Plan)=>isSelected(plan)&&timer.isRunning&&timer.modeKey==='focus'
function openGoal(plan:Plan){
 if(plan.completed||store.isFocusing(plan)||timer.starting||timer.clearing)return
 timer.openPlanSettings({source:plan.source||'plans',record_id:plan.id,title:plan.title,target:plan.focus?{...plan.focus,title:plan.title,collection_id:'',workspace_id:''}:undefined})
}
const navigation=inject(workspaceNavigationKey,null),reportView=inject(workspaceActiveViewKey,()=>{})
watch(()=>navigation?.value,intent=>{if(intent?.module==='plans'&&periods.includes(intent.view as Period)){selected.value=intent.view as Period;inputPeriod.value=selected.value;periodChosen=true}},{immediate:true})
watch(selected,value=>{inputPeriod.value=value;periodChosen=true;if(value==='timeless')showHistory.value=false;reportView('plans',value)})
watch(()=>timer.taskStatsSequence,()=>{void refresh()})
let clock:ReturnType<typeof setInterval>|undefined
function watchDay(){clearInterval(clock);clock=setInterval(()=>{if(periodStart('daily',new Date(),store.timezone)!==periodStart('daily',today.value,store.timezone))void refresh()},30000)}
onMounted(watchDay);onActivated(watchDay);useModuleLoad(()=>refresh(true),()=>refresh());onDeactivated(()=>{title.value='';editingNoteId.value='';titleDraft.value='';noteDraft.value='';clearInterval(clock);showHistory.value=false;selected.value='timeless';inputPeriod.value='timeless';periodChosen=false});onUnmounted(()=>{clearInterval(clock)})
useSearchReveal('plans',async(hit,isCurrent)=>{if(periods.includes(hit.meta.period as Period))selected.value=hit.meta.period as Period;periodChosen=true;today.value=new Date();await store.load(hit.record_id);if(!isCurrent())return;const plan=store.plans.find(p=>p.id===hit.record_id);if(plan){selected.value=plan.period;showHistory.value=plan.period!=='timeless'&&plan.period_date<periodStart(plan.period,today.value,store.timezone)}})
</script>
<template>
 <section class="plans-shell" :aria-busy="store.busy">
  <div class="workspace-toolbar">
   <form v-if="canWrite" class="capture" @submit.prevent="add"><div class="capture-field"><input v-model="title" type="text" :aria-label="copy.placeholder" :placeholder="copy.placeholder" maxlength="1000" /><div class="period-select"><CustomSelect :model-value="inputPeriod" @update:model-value="inputPeriod=$event as Period" :options="periodOptions" variant="ghost" size="sm" :aria-label="copy.current + ' · ' + copy[inputPeriod]" popover /></div></div><button class="add-button" :disabled="!title.trim()||store.busy">{{ copy.add }}</button></form>
   <div v-if="store.error" role="alert" class="error-message"><p>{{ copy.setup }}</p><button :disabled="store.busy" @click="refresh(true)">{{ copy.retry }}</button></div>
   <div class="period-toolbar"><nav class="period-tabs" :aria-label="copy.current"><button v-for="period in periods" :key="period" :class="{selected:selected===period}" :aria-pressed="selected===period" @click="selected=period">{{ copy[period] }}<span v-if="count(period)">{{ count(period) }}</span></button></nav><div class="period-view-controls"><button v-if="selected!=='timeless'" class="history-switch" role="switch" :aria-checked="showHistory" @click="showHistory=!showHistory"><History :size="15" />{{ copy.archive }}<span class="switch-track" :class="{on:showHistory}"><i /></span></button><div class="card-layout-selector" role="group" :aria-label="t('workspace.cardLayout')">
  <button type="button" :aria-pressed="layout==='list'" :aria-label="t('workspace.cardLayoutList')" :title="t('workspace.cardLayoutList')" @click="layout='list'"><span aria-hidden="true" class="card-layout-icon is-list" /></button>
  <button type="button" :aria-pressed="layout==='grid'" :aria-label="t('workspace.cardLayoutGrid')" :title="t('workspace.cardLayoutGrid')" @click="layout='grid'"><span aria-hidden="true" class="card-layout-icon is-grid" /></button>
</div></div><slot name="sharedStatus" /></div>
  </div>
  <div v-if="!currentPlans.length&&!store.busy&&!store.error" class="empty-state"><p>{{ emptyMessage }}</p></div>
  <div class="task-list card-layout-collection" :data-card-layout="layout"><template v-for="plan in displayedPlans" :key="(plan.source||'plans')+plan.id"><article :data-search-record="plan.id" class="workspace-card task-row" :class="{completed:plan.completed}" @click="editable(plan)&&toggle(plan)">
   <button :disabled="!editable(plan)" class="task-check" :aria-disabled="store.busy||store.isSaving(plan.id)" :aria-label="plan.completed?copy.undo:copy.complete" :aria-pressed="plan.completed" @click.stop="toggle(plan)"><Check v-if="plan.completed" :size="13" /></button>
   <button :disabled="!editable(plan)" class="task-content" :aria-disabled="store.busy||store.isSaving(plan.id)" :aria-pressed="plan.completed" @click.stop="toggle(plan)"><span>{{ plan.title }}</span><small v-if="plan.notes" class="plan-note-preview">{{ plainNotePreview(plan.notes) }}</small><small v-if="plan.period!=='timeless'&&plan.history.length&&!plan.completed"><ArrowUpRight :size="11" />{{ copy.carried }}</small></button>
   <div class="task-actions" @click.stop>
    <button v-if="plan.focus && settings.isModuleActive('pomodoro')" type="button" class="focus-goal" :disabled="plan.completed||store.busy||store.isSaving(plan.id)||timer.starting||timer.clearing" :aria-label="copy.goals" :title="copy.goals" @click.stop="openGoal(plan)">{{ plan.focus.sessions }}/{{ plan.focus.estimated_sessions }}</button>
    <button v-if="editable(plan) || plan.notes" type="button" class="task-action note-action" :class="{'is-focused':Boolean(plan.notes)||editingNoteId===plan.id}" :aria-label="copy.notes" :title="copy.notes" :aria-expanded="editingNoteId===plan.id" @click.stop="toggleNoteEditor(plan)"><FileText :size="15" /></button>
    <button type="button" class="task-action" :aria-label="copy.copy" :title="copy.copy" @click.stop="copyPlan(plan)"><Copy :size="15" /></button>
    <button v-if="settings.isModuleActive('pomodoro')" type="button" class="task-action focus-action" :class="{'is-focused':isRunning(plan)}" :disabled="plan.completed||store.busy||store.isSaving(plan.id)||store.isFocusing(plan)||timer.starting||timer.clearing" :aria-label="copy.goals" :title="copy.goals" :aria-pressed="isRunning(plan)" @click.stop="openGoal(plan)"><Pause v-if="isRunning(plan)" :size="15" /><Play v-else :size="15" /></button>
    <button v-if="editable(plan)" type="button" class="task-action delete-action" :disabled="store.busy||store.isSaving(plan.id)" :aria-label="copy.delete" :title="copy.delete" @click.stop="deletePlan(plan)"><Trash2 :size="15" /></button>
   </div>
  </article>
  <div v-if="editingNoteId===plan.id" class="workspace-card plan-note-panel" @click.stop>
   <input v-model="titleDraft" type="text" maxlength="500" :readonly="!editable(plan)" :disabled="store.busy||store.isSaving(plan.id)" :aria-label="copy.titleLabel" :placeholder="copy.titleLabel" class="plan-title-input" />
   <textarea v-model="noteDraft" rows="3" maxlength="20000" :readonly="!editable(plan)" :disabled="store.busy||store.isSaving(plan.id)" :aria-label="copy.notes" :placeholder="copy.notesPlaceholder" class="plan-note-textarea" />
   <div v-if="editable(plan)" class="plan-note-actions">
    <button type="button" class="plan-note-cancel" :disabled="store.busy||store.isSaving(plan.id)" @click="editingNoteId='';titleDraft='';noteDraft=''">{{ copy.cancel }}</button>
    <button type="button" class="plan-note-save" :disabled="store.busy||store.isSaving(plan.id)" @click="savePlanNote(plan)">{{ copy.save }}</button>
   </div>
  </div></template></div>
  <section v-if="selected!=='timeless'&&showHistory" class="archive-section"><h3><History :size="16" />{{ copy.history }}</h3><p v-if="!archived.length" class="archive-empty">{{ copy.historyEmpty }}</p><details v-for="[date,rows] in archived" :key="date" class="workspace-card archive-group"><summary>{{ formatDate(date) }}<span>{{ rows.filter(row=>row.completed).length }} / {{ rows.length }} {{ copy.done }}</span></summary><div v-for="row in rows" :key="row.id" :data-search-record="row.id" class="archive-row"><Check v-if="row.completed" :size="15" /><History v-else :size="15" /><div><span :class="{'past-done':row.completed}">{{ row.title }}</span><small>{{ row.completed?copy.done:copy.pending }}</small></div></div></details></section>
 </section>
</template>
<style scoped>
.plans-shell {
  --plan-accent:hsl(var(--primary));
  padding:0;
  color:hsl(var(--foreground));
  container-type:inline-size
}
.plans-shell > .workspace-toolbar {
  margin-bottom:12px
}
.capture {
  display:flex;
  align-items:center;
  gap:10px;
  width:100%
}
.capture-field {
  display:flex;
  align-items:center;
  flex:1;
  min-width:0;
  height:44px;
  border:1px solid hsl(var(--border)/.8);
  border-radius:12px;
  background:hsl(var(--background)/.5);
  transition:border-color .2s,background .2s,box-shadow .2s
}
.capture-field:hover {
  border-color:hsl(var(--border)/.8);
  background:hsl(var(--background)/.7)
}
.capture-field:focus-within {
  border-color:hsl(var(--primary)/.4);
  background:hsl(var(--background));
  box-shadow:0 0 0 1px hsl(var(--primary)/.3)
}
.capture input {
  min-width:0;
  width:100%;
  flex:1;
  height:100%;
  background:transparent;
  outline:none;
  font-size:14px;
  padding:0 12px 0 16px;
  border-radius:12px 0 0 12px
}
.capture input::placeholder {
  color:hsl(var(--muted-foreground)/.6)
}
.period-select {
  display:flex;
  align-items:center;
  position:relative;
  flex-shrink:0;
  border-left:1px solid hsl(var(--border)/.5);
  padding:0 4px;
  color:hsl(var(--muted-foreground));
  font-size:12px
}
.period-select :deep(.absolute) {
  right:0
}
.add-button {
  display:flex;
  align-items:center;
  justify-content:center;
  flex-shrink:0;
  height:44px;
  background:hsl(var(--primary));
  color:hsl(var(--primary-foreground));
  font-size:12px;
  font-weight:600;
  padding:0 20px;
  border-radius:12px;
  box-shadow:0 1px 2px #0000000d;
  transition:background .2s,box-shadow .2s
}
.add-button:hover:not(:disabled) {
  background:hsl(var(--primary)/.9)
}
.add-button:disabled {
  opacity:.45;
  cursor:not-allowed
}
.period-toolbar {
  display:flex;
  align-items:center;
  gap:12px;
  margin:10px 0 0;
  padding-bottom:0;
  flex-wrap:wrap
}
.period-view-controls {
  display:flex;
  align-items:center;
  justify-content:flex-end;
  gap:10px;
  max-width:100%;
  margin-inline-start:auto;
  flex-wrap:wrap
}
.period-toolbar :deep(.workspace-shared-status) {
  flex-basis:100%;
  margin:0
}
.period-tabs {
  display:flex;
  min-width:0;
  gap:5px;
  flex-wrap:wrap
}
.period-tabs button {
  display:flex;
  align-items:center;
  gap:6px;
  font-size:12px;
  padding:7px 12px;
  border-radius:8px;
  color:hsl(var(--muted-foreground))
}
.period-tabs button.selected {
  background:color-mix(in srgb,var(--plan-accent) 12%,transparent);
  color:var(--plan-accent);
  font-weight:600
}
.period-tabs button span {
  font-size:10px;
  opacity:.7
}
.history-switch {
  display:flex;
  align-items:center;
  gap:7px;
  font-size:11px;
  color:hsl(var(--muted-foreground));
  white-space:nowrap;
  min-height:36px
}
.switch-track {
  width:28px;
  height:16px;
  flex-shrink:0;
  border-radius:20px;
  background:hsl(var(--muted));
  padding:3px
}
.switch-track i {
  display:block;
  width:10px;
  height:10px;
  background:hsl(var(--muted-foreground));
  border-radius:50%;
  transition:transform .2s
}
.switch-track.on {
  background:var(--plan-accent)
}
.switch-track.on i {
  transform:translateX(12px);
  background:hsl(var(--primary-foreground))
}
.task-row {
  display:flex;
  align-items:center;
  gap:13px;
  padding:8px 12px;
  background:var(--workspace-surface);
  cursor:pointer
}
.task-list {
  display:grid;
  grid-template-columns:minmax(0,1fr);
  gap:6px
}
.task-row:hover,.task-row:focus-within {
  background:color-mix(in srgb,var(--workspace-surface) 94%,hsl(var(--foreground)) 6%);
  border-color:hsl(var(--primary)/.24)
}
.task-row.completed {
  background:color-mix(in srgb,var(--workspace-surface) 93%,var(--plan-accent) 7%);
  border-color:hsl(var(--primary)/.16)
}
.task-row.completed:hover,.task-row.completed:focus-within {
  background:color-mix(in srgb,var(--workspace-surface) 88%,var(--plan-accent) 12%);
  border-color:hsl(var(--primary)/.28)
}
.task-check {
  height:19px;
  width:19px;
  border:1px solid hsl(var(--muted-foreground)/.4);
  border-radius:6px;
  display:flex;
  align-items:center;
  justify-content:center;
  flex-shrink:0
}
.completed .task-check {
  background:var(--plan-accent);
  border-color:var(--plan-accent);
  color:hsl(var(--primary-foreground))
}
.task-content {
  flex:1;
  min-width:0;
  overflow-wrap:anywhere;
  font-size:13px;
  text-align:left;
  cursor:pointer
}
.task-content small {
  display:flex;
  align-items:center;
  gap:3px;
  font-size:10px;
  color:var(--plan-accent);
  margin-top:5px
}
.completed .task-content>span {
  color:color-mix(in srgb,hsl(var(--foreground)) 80%,hsl(var(--muted-foreground)) 20%);
  text-decoration:line-through
}
.task-actions {
  display:flex;
  align-items:center;
  gap:2px;
  flex-shrink:0
}
.task-action {
  display:flex;
  align-items:center;
  justify-content:center;
  color:hsl(var(--muted-foreground));
  width:32px;
  height:32px;
  padding:6px;
  border-radius:6px;
  transition:background .18s,color .18s
}
.task-action:hover:not(:disabled) {
  background:hsl(var(--muted));
  color:hsl(var(--foreground))
}
.delete-action:hover:not(:disabled) {
  background:hsl(var(--destructive)/.1);
  color:hsl(var(--destructive))
}
.task-action:disabled {
  opacity:.4
}
.focus-goal {
  padding:4px 7px;
  border-radius:7px;
  font-size:11px;
  font-variant-numeric:tabular-nums;
  color:hsl(var(--muted-foreground));
  transition:background .18s,color .18s
}
.focus-goal:hover:not(:disabled) {
  color:var(--plan-accent);
  background:color-mix(in srgb,var(--plan-accent) 8%,transparent)
}
.focus-goal:disabled { opacity:.4 }
.focus-action.is-focused {
  color:var(--plan-accent);
  background:color-mix(in srgb,var(--plan-accent) 9%,transparent)
}
.archive-section>h3 {
  font-size:12px;
  display:flex;
  gap:8px;
  align-items:center;
  font-weight:500;
  color:hsl(var(--muted-foreground))
}
.empty-state {
  text-align:center;
  padding:28px 12px;
  border:1px dashed hsl(var(--border)/.4);
  border-radius:12px;
  background:hsl(var(--muted)/.05)
}
.empty-state p {
  font-size:12px;
  color:hsl(var(--muted-foreground))
}
.archive-section {
  margin-top:20px;
  border-top:1px solid hsl(var(--border));
  padding-top:16px
}
.archive-empty {
  font-size:11px;
  color:hsl(var(--muted-foreground));
  margin:10px 0 16px
}
.archive-group {
  margin-top:10px;
  overflow:hidden
}
.archive-group summary {
  cursor:pointer;
  font-size:12px;
  padding:15px
}
.archive-group summary span {
  float:right;
  font-size:10px;
  color:hsl(var(--muted-foreground))
}
.archive-row {
  display:flex;
  gap:12px;
  padding:12px 18px;
  font-size:12px;
  border-top:1px solid hsl(var(--border)/.7);
  transition:background .18s
}
.archive-row:hover {
  background:hsl(var(--muted)/.35)
}
.archive-row svg {
  color:var(--plan-accent);
  flex-shrink:0
}
.archive-row small {
  display:block;
  font-size:10px;
  color:hsl(var(--muted-foreground));
  margin-top:3px
}
.past-done {
  text-decoration:line-through
}
.error-message {
  font-size:12px;
  margin-top:16px;
  padding:16px;
  border-radius:10px;
  background:hsl(var(--destructive)/.08);
  color:hsl(var(--destructive))
}
.error-message button {
  margin-top:8px;
  text-decoration:underline
}
button:focus-visible,summary:focus-visible,textarea:focus-visible {
  outline:2px solid var(--plan-accent);
  outline-offset:4px
}
.capture input:focus-visible {
  outline:none
}
button:disabled {
  cursor:not-allowed
}
.plans-shell button:focus-visible {
  outline:2px solid hsl(var(--primary));
  outline-offset:1px
}
@media(pointer:coarse) {
  .history-switch { min-height:44px }
}
@container(max-width:640px) {
  .period-toolbar {
    gap:10px
  }
  .period-tabs {
    gap:2px
  }
  .period-tabs button {
    padding:6px 9px
  }
  .archive-group summary span {
    float:none;
    display:block;
    margin-top:6px
  }
}
@container(max-width:520px) {
  .task-row { display:grid; grid-template-columns:auto minmax(0,1fr); gap:4px 10px; padding:10px 10px 6px }
  .task-actions { grid-column:2; justify-content:flex-end; gap:4px }
  .task-check { width:22px; height:22px }
  .task-action { width:34px; height:34px }
  .capture { gap:6px }
  .capture input { padding-inline:10px; font-size:16px }
  .period-select { padding-inline:0 }
  .add-button { padding-inline:12px }
  .period-tabs { flex-wrap:nowrap; overflow-x:auto; padding:3px; max-width:100% }
  .period-tabs button { white-space:nowrap }
  .period-view-controls { flex-basis:100%; gap:8px }
}
@container(max-width:310px) {
  .capture input { padding-inline:7px; font-size:14px }
  .period-tabs button { padding-inline:7px }
}
.plan-note-preview {
  display:-webkit-box;
  -webkit-line-clamp:2;
  -webkit-box-orient:vertical;
  overflow:hidden;
  margin-top:3px;
  font-size:11px;
  color:hsl(var(--muted-foreground));
  line-height:1.45
}
.plan-note-panel {
  padding:12px 14px;
  border-radius:14px;
  background:hsl(var(--card)/.6);
  border:1px solid hsl(var(--border)/.6);
  display:flex;
  flex-direction:column;
  gap:8px
}
.plan-title-input {
  width:100%;
  height:34px;
  border-radius:10px;
  border:1px solid hsl(var(--border)/.6);
  background:hsl(var(--background)/.6);
  padding:0 11px;
  font-size:13px;
  font-weight:500;
  color:hsl(var(--foreground));
  outline:none
}
.plan-title-input:focus {
  border-color:hsl(var(--primary)/.45);
  box-shadow:0 0 0 1px hsl(var(--primary)/.25)
}
.plan-note-textarea {
  width:100%;
  min-height:68px;
  resize:vertical;
  border-radius:10px;
  border:1px solid hsl(var(--border)/.6);
  background:hsl(var(--background)/.6);
  padding:8px 11px;
  font-size:12px;
  line-height:1.5;
  color:hsl(var(--foreground));
  outline:none
}
.plan-note-textarea:focus {
  border-color:hsl(var(--primary)/.45);
  box-shadow:0 0 0 1px hsl(var(--primary)/.25)
}
.plan-note-actions {
  display:flex;
  justify-content:flex-end;
  gap:6px
}
.plan-note-cancel,.plan-note-save {
  height:30px;
  padding:0 12px;
  border-radius:8px;
  font-size:11px;
  font-weight:500
}
.plan-note-cancel {
  border:1px solid hsl(var(--border)/.6);
  color:hsl(var(--muted-foreground))
}
.plan-note-save {
  background:hsl(var(--primary));
  color:hsl(var(--primary-foreground))
}
@media(prefers-reduced-motion:reduce) {
  * {
    transition:none!important
  }
}
.task-list[data-card-layout="grid"] { grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr)); gap:10px }
.task-list[data-card-layout="grid"] .task-row { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:start; gap:8px; min-height:105px; padding:12px }
.task-list[data-card-layout="grid"] .task-actions { grid-column:2; justify-content:flex-end; flex-wrap:wrap; align-self:end }
.task-list[data-card-layout="grid"] .plan-note-panel { grid-column:1/-1 }
</style>
