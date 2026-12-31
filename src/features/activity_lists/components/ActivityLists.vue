<template>
 <div ref="libraryRoot" class="activity-library workspace-content mx-auto space-y-3">
  <div class="workspace-toolbar space-y-2.5">
   <template v-if="!opened">
    <form v-if="canWrite" class="flex items-center gap-2" @submit.prevent="createCollection"><input v-model="newName" class="activity-input flex-1" maxlength="80" :placeholder="t('activityLibrary.collectionPlaceholder')" :aria-label="t('activityLibrary.collectionName')" :disabled="working||store.setupRequired" /><button type="submit" class="workspace-add-button" :disabled="working||store.isLoading||store.setupRequired||!newName.trim()">{{ t('common.add') }}</button></form>
    <div v-if="hasArchives||showArchived||$slots.sharedStatus" class="activity-collection-tools">
     <span v-if="showArchived">{{ t('activityLibrary.archivedCollections') }}</span>
     <button v-if="hasArchives||showArchived" type="button" class="activity-subtle" @click="showArchived=!showArchived"><Archive :size="13" />{{ t(showArchived?'activityLibrary.showActive':'activityLibrary.showArchived') }}</button>
     <slot name="sharedStatus" />
    </div>
   </template>
   <template v-else>
    <div class="activity-breadcrumb"><button type="button" class="activity-back" :aria-label="t('activityLibrary.back')" @click="opened=''"><ArrowLeft :size="16" /></button><button class="activity-subtle" @click="opened=''">{{ t('activityLibrary.collections') }}</button><ChevronRight :size="12" class="opacity-40" /><span class="activity-collection-title"><span v-if="currentCollection" class="activity-color-dot" :style="{backgroundColor:currentCollection.color}" />{{ collectionName }}</span><button v-if="canWrite&&currentCollection" type="button" class="activity-icon ml-auto" :aria-label="t('activityLibrary.editCollection')" @click="editCollection(currentCollection)"><MoreHorizontal :size="17" /></button></div>
    <div v-if="currentCollection?.archived_at" class="activity-notice"><span>{{ t('activityLibrary.collectionArchived') }}</span><button v-if="canWrite" class="activity-button" :disabled="working" @click="changeArchive(currentCollection,true)"><RotateCcw :size="14" />{{ t('activityLibrary.restore') }}</button></div>
    <div v-else-if="canWrite" class="space-y-2">
     <form class="activity-add" :class="{'is-custom':isCustomSelection}" @submit.prevent="addManual">
      <CustomSelect v-model="selectedType" :options="typeOptions" size="sm" popover :aria-label="t('activityLibrary.type')" :disabled="store.setupRequired" class="activity-add-type" />
      <input v-model="searchQuery" class="activity-input" maxlength="240" :placeholder="addInputPlaceholder" :aria-label="addInputPlaceholder" :disabled="store.setupRequired" />
      <button v-if="!isCustomSelection" type="button" @click="runSearch" class="activity-button !min-h-[40px]" :disabled="!searchQuery.trim()||isSearching||store.setupRequired" :title="t('activities.search')" :aria-label="t('activities.search')"><Loader2 v-if="isSearching" :size="15" class="animate-spin" /><Search v-else :size="15" /><span class="hidden sm:inline">{{ t('activities.search') }}</span></button>
      <button type="button" class="workspace-add-button" :disabled="!searchQuery.trim()||working||uploadingCustomCover||store.setupRequired" :title="t('activityLibrary.addByName')" :aria-label="t('activityLibrary.addByName')" @click="addManual">{{ t('common.add') }}</button>
     </form>
     <div v-if="isCustomSelection" class="activity-custom-composer">
      <input v-model="customSubtitle" class="activity-input !h-9 text-xs" maxlength="500" :placeholder="t('activityLibrary.customSubtitlePlaceholder')" :aria-label="t('activityLibrary.customSubtitle')" :disabled="working||store.setupRequired" />
      <input v-model="customLinkUrl" type="url" class="activity-input !h-9 text-xs" maxlength="2000" :placeholder="t('activityLibrary.customLinkPlaceholder')" :aria-label="t('activityLibrary.customLinkUrl')" :disabled="working||store.setupRequired" />
      <div class="flex items-center gap-1.5 min-w-0">
       <input v-model="customImageUrl" type="url" class="activity-input !h-9 text-xs flex-1" maxlength="2000" :placeholder="t('activityLibrary.coverImagePlaceholder')" :aria-label="t('activityLibrary.coverImageUrl')" :disabled="working||uploadingCustomCover||store.setupRequired" />
       <input ref="customCoverInput" type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleCustomCoverUpload" />
       <button type="button" class="activity-button !min-h-[36px] shrink-0" :disabled="working||uploadingCustomCover||store.setupRequired" :title="t('activityLibrary.uploadCoverPhoto')" :aria-label="t('activityLibrary.uploadCoverPhoto')" @click="customCoverInput?.click()"><Loader2 v-if="uploadingCustomCover" :size="14" class="animate-spin" /><Upload v-else :size="14" /><span class="hidden md:inline">{{ t(uploadingCustomCover?'activityLibrary.uploadingPhoto':'activityLibrary.uploadCoverPhoto') }}</span></button>
       <div v-if="validCustomImage" class="relative shrink-0 h-9 w-7 rounded overflow-hidden border border-border/70">
        <img :src="validCustomImage" alt="" referrerpolicy="no-referrer" class="h-full w-full object-cover" />
        <button type="button" class="activity-cover-remove absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 hover:opacity-100 transition-opacity" :aria-label="t('activityLibrary.removeCoverPhoto')" @click="customImageUrl=''"><X :size="12" /></button>
       </div>
      </div>
     </div>
    </div>
    <div v-if="!currentCollection?.archived_at&&!store.setupRequired" class="activity-categories-bar">
     <span class="activity-hint shrink-0">{{ t('activityLibrary.categoriesLabel') }}:</span>
     <button v-for="fixed in activityTypes" :key="fixed" type="button" class="activity-cat-chip is-fixed" :aria-pressed="typeFilter===fixed" @click="toggleCategoryFilter(fixed)">
      <component :is="typeIcons[fixed]" :size="12" />{{ t('activities.types.'+fixed) }}
     </button>
     <span v-for="cat in store.categories" :key="cat.id" class="activity-cat-chip" :class="{selected:typeFilter===customCategoryKey(cat.id)}">
      <button type="button" class="flex min-w-0 items-center gap-1.5 h-full" :aria-pressed="typeFilter===customCategoryKey(cat.id)" @click="toggleCategoryFilter(customCategoryKey(cat.id))">
       <span class="activity-color-dot" :style="{backgroundColor:cat.color}" />
       <span class="truncate">{{ cat.name }}</span>
      </button>
      <button v-if="canWrite" type="button" class="activity-cat-remove" :disabled="working" :aria-label="t('common.delete')+': '+cat.name" @click="deleteCategory(cat)"><X :size="11" /></button>
     </span>
     <button v-if="canWrite" type="button" class="activity-cat-add" :aria-expanded="showCategoryForm" @click="toggleCategoryForm"><Plus :size="11" />{{ t('activityLibrary.newCategory') }}</button>
    </div>
    <div v-if="showCategoryForm&&!currentCollection?.archived_at&&canWrite&&!store.setupRequired" class="activity-category-creator">
     <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_140px] gap-2">
      <input v-model="categoryName" class="activity-input !h-9 text-xs" maxlength="40" :placeholder="t('activityLibrary.categoryNamePlaceholder')" :aria-label="t('activityLibrary.categoryNamePlaceholder')" @keydown.enter.prevent="createCategory" />
      <input v-model="categoryWantLabel" class="activity-input !h-9 text-xs" maxlength="30" :placeholder="t('activityLibrary.categoryWantPlaceholder')" :aria-label="t('activityLibrary.wantStatusLabel')" />
      <input v-model="categoryDoneLabel" class="activity-input !h-9 text-xs" maxlength="30" :placeholder="t('activityLibrary.categoryDonePlaceholder')" :aria-label="t('activityLibrary.doneStatusLabel')" />
     </div>
     <div class="flex flex-wrap items-center justify-between gap-2">
      <ColorPalette class="flex-[1_1_320px] max-w-md" v-model="categoryColor" :options="collectionColors" allow-custom horizontal />
      <div class="flex items-center gap-1.5 ml-auto">
       <button type="button" class="activity-button !min-h-[32px]" :disabled="working" @click="showCategoryForm=false">{{ t('common.cancel') }}</button>
       <button type="button" class="activity-button is-primary !min-h-[32px]" :disabled="working||!categoryName.trim()" @click="createCategory">{{ t('common.save') }}</button>
      </div>
     </div>
    </div>
    <div class="activity-list-filters">
     <CustomSelect v-model="typeFilter" :options="filterTypes" size="sm" variant="ghost" popover :aria-label="t('activityLibrary.filterType')" class="w-[130px]" />
     <CustomSelect v-model="statusFilter" :options="statusOptions" size="sm" variant="ghost" popover :aria-label="t('activityLibrary.filterStatus')" class="w-[130px]" />
     <span class="activity-hint ml-auto">{{ t('activityLibrary.itemCount',{count:currentItems.length}) }}</span><div class="card-layout-selector" role="group" :aria-label="t('workspace.cardLayout')">
  <button type="button" :aria-pressed="itemLayout==='list'" :aria-label="t('workspace.cardLayoutList')" :title="t('workspace.cardLayoutList')" @click="itemLayout='list'"><span aria-hidden="true" class="card-layout-icon is-list" /></button>
  <button type="button" :aria-pressed="itemLayout==='grid'" :aria-label="t('workspace.cardLayoutGrid')" :title="t('workspace.cardLayoutGrid')" @click="itemLayout='grid'"><span aria-hidden="true" class="card-layout-icon is-grid" /></button>
</div>
     <slot name="sharedStatus" />
    </div>
   </template>
  </div>

  <div v-if="store.error&&!editorMode" class="activity-notice" role="alert"><span>{{ t('activityLibrary.errors.'+store.error) }}</span><button type="button" class="activity-subtle shrink-0" :disabled="store.isLoading||working" @click="reload">{{ t('activityLibrary.retry') }}</button></div>
  <div v-if="store.isLoading&&!store.items.length&&!store.collections.length" class="activity-empty" role="status"><Loader2 :size="20" class="animate-spin mx-auto mb-2" />{{ t('activityLibrary.loading') }}</div>
  <Transition v-else name="activity-view" mode="out-in">
   <div v-if="!opened" key="collections" class="space-y-3">
    <p v-if="!store.collections.length&&!store.items.length" class="activity-hint mb-3 px-1">{{ t('activityLibrary.startHint') }}</p>
    <div class="activity-collection-grid">
     <article v-for="group in shownCollections" :key="group.id" class="activity-collection-card">
      <button type="button" class="activity-collection-open" :aria-label="t('activityLibrary.openCollection',{name:group.name})" @click="opened=group.id">
       <div class="activity-collection-preview">
        <div v-if="!group.items.length" class="activity-deck-empty">
         <Folder :size="22" :stroke-width="1.5" :style="{color:group.color}" />
         <span class="activity-hint">{{ t('activityLibrary.emptyCollection') }}</span>
        </div>
        <div v-else class="activity-deck" aria-hidden="true">
         <span v-for="cover in group.covers" :key="cover.id" class="activity-mini-cover">
          <component :is="typeIcons[cover.type]" :size="26" :stroke-width="1.4" />
          <img v-if="cover.src" :src="cover.src" alt="" loading="lazy" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true" @load="($event.target as HTMLImageElement).hidden=false" />
         </span>
        </div>
       </div>
       <div class="activity-collection-meta">
        <h3 :class="{'pr-8':canWrite&&group.id!==generalCollection}">{{ group.name }}</h3>
        <div class="activity-collection-summary">
         <span>{{ t('activityLibrary.itemCount',{count:group.items.length}) }}</span>
         <template v-if="group.done"><span aria-hidden="true">·</span><span>{{ t('activityLibrary.completedCount',{count:group.done}) }}</span></template>
        </div>
       </div>
      </button>
      <button v-if="canWrite&&group.id!==generalCollection" type="button" class="activity-icon activity-collection-menu" :aria-label="t('activityLibrary.editCollection')+': '+group.name" @click="editCollection(group.source!)"><MoreHorizontal :size="16" /></button>
     </article>
    </div>
    <p v-if="!shownCollections.length" class="activity-empty">{{ t('activityLibrary.noArchives') }}</p>
   </div>
   <div v-else :key="opened" class="space-y-3">
    <section v-if="searched" class="activity-results" :aria-label="t('activities.searchResults')"><div class="flex items-center justify-between mb-2"><span class="activity-hint">{{ t('activities.searchResults') }}</span><button type="button" class="activity-icon" :aria-label="t('common.close')" @click="clearSearch"><X :size="15" /></button></div><p v-if="isSearching" class="activity-hint py-2" role="status">{{ t('activityLibrary.loading') }}</p><div v-else-if="!searchResults.length" class="space-y-2 py-1"><p class="activity-hint">{{ t('activities.noSearchResults') }}</p><div v-if="selectedType==='place'" class="space-y-2 pt-1 border-t border-border/50"><p class="activity-hint">{{ t('activityLibrary.manualPlaceHint') }}</p><div class="flex flex-col sm:flex-row gap-2"><input v-model="manualMapUrl" type="url" class="activity-input flex-1" maxlength="1000" :placeholder="t('activityLibrary.manualMapUrlPlaceholder')" :aria-label="t('activityLibrary.manualMapUrlPlaceholder')" /><button type="button" class="activity-button is-primary shrink-0" :disabled="working||(!searchQuery.trim()&&!manualMapUrl.trim())" @click="addManualPlaceWithUrl">{{ t('activityLibrary.addManualPlace') }}</button></div></div></div><div v-else class="activity-results-grid"><button v-for="result in searchResults" :key="result.externalSource+result.externalId" type="button" class="activity-result" :disabled="working||resultAdded(result)" @click="addResult(result)"><span class="activity-result-image"><img v-if="resultImage(result)" :src="resultImage(result)!" alt="" loading="lazy" referrerpolicy="no-referrer" /><component v-else :is="typeIcons[result.type]" :size="17" /></span><span class="flex-1 min-w-0"><span class="block text-xs line-clamp-2">{{ result.title }}</span><span class="activity-hint block truncate">{{ result.subtitle }}</span></span><Check v-if="resultAdded(result)" :size="15" class="text-primary shrink-0" /><Plus v-else :size="15" class="text-muted-foreground shrink-0" /></button></div></section>
    <div v-if="filteredItems.length" class="workspace-card-grid activity-items-grid card-layout-collection" :data-card-layout="itemLayout"><ActivityCard v-for="item in filteredItems" :key="item.id" :item="item" :custom-category="customCategoryFor(item)" :busy="store.pending.includes(item.id)||working" :can-organize="!store.setupRequired" :read-only="!!currentCollection?.archived_at" @toggle="toggleItem" @delete="removeItem" @organize="organizeItem" /></div>
    <div v-else class="activity-empty"><FolderOpen :size="26" :stroke-width="1.2" class="mx-auto mb-3 opacity-50" /><p>{{ t(currentItems.length?'activityLibrary.noMatches':'activityLibrary.emptyHint') }}</p></div>
   </div>
  </Transition>
  <Teleport to="body"><ActivityCollectionEditor v-if="editorMode" :mode="editorMode" :collection="editingCollection" :item="editingItem" :collections="store.collections" :group-ids="editingItem?store.memberships.filter(m=>m.item_id===editingItem!.id).map(m=>m.group_id):[]" :busy="working" :error="editorError" @close="closeEditor" @save="saveEditor" @archive="changeArchive(editingCollection!,!!editingCollection?.archived_at)" @duplicate="duplicateCollection(editingCollection!)" @delete="deleteCollection(editingCollection!)" /></Teleport>
 </div>
</template>
<script setup lang="ts">
import { computed,ref,watch,inject,nextTick,onDeactivated,onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { Folder,FolderOpen,ArrowLeft,ChevronRight,MoreHorizontal,Plus,Search,X,Check,Loader2,Film,Tv,BookOpen,MapPin,Archive,RotateCcw,Tag,Upload } from 'lucide-vue-next'
import ColorPalette from '@/components/ui/ColorPalette.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { uploadActivityCoverPhoto } from '@/lib/profileAvatars'
import { useModuleAccess,useModuleLoad,useWorkspaceDraft } from '@/lib/workspaceScope'
import { useSearchReveal,searchScrollKey } from '@/lib/searchNavigation'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useActivityListsStore,type ActivityItem } from '../stores/activityLists'
import { activityImage,activityLibraryError,activityTypes,collectionColors,customCategoryKey,generalCollection,parseCustomCategoryKey,type ActivityCollection,type ActivityCustomCategory } from '../lib/collections'
import { searchActivities,isTmdbConfigured,parseManualPlaceInput,resolvePlaceFromUrl,fetchPlacePhoto,getCachedPlacePhoto,safeHttpsUrl,type ActivityType,type SearchResult } from '../lib/providers'
import ActivityCard from './ActivityCard.vue'
import ActivityCollectionEditor from './ActivityCollectionEditor.vue'
const {t}=useI18n(),{canWrite}=useModuleAccess('activities'),auth=useAuthStore(),store=useActivityListsStore(),ui=useUIStore(),workspaces=useWorkspacesStore(),scope=workspaces.sessionKey
const libraryRoot=ref<HTMLElement>(),reveal=inject(searchScrollKey,null)
const itemLayoutDraft=useWorkspaceDraft('activity-item-card-layout','grid')
const itemLayout=computed({get:()=>itemLayoutDraft.value==='list'?'list':'grid',set:(value:string)=>{if(['list','grid'].includes(value))itemLayoutDraft.value=value}})
const opened=ref(''),selectedType=useWorkspaceDraft<string>('activity-type','movie'),searchQuery=ref(''),manualMapUrl=ref('')
const customSubtitle=ref(''),customLinkUrl=ref(''),customImageUrl=ref(''),uploadingCustomCover=ref(false),customCoverInput=ref<HTMLInputElement>()
const statusFilter=ref('all'),typeFilter=ref('all'),showArchived=ref(false),newName=ref(''),working=ref(false),createId=ref(crypto.randomUUID())
const showCategoryForm=ref(false),categoryName=ref(''),categoryColor=ref<string|null>('#64748B'),categoryWantLabel=ref(''),categoryDoneLabel=ref(''),categoryRequestId=ref(crypto.randomUUID())
const searchResults=ref<SearchResult[]>([]),isSearching=ref(false),searched=ref(false),typeIcons={movie:Film,series:Tv,book:BookOpen,place:MapPin,custom:Tag}
let searchGeneration=0,entryGeneration=0,controller:AbortController|undefined
const editorMode=ref<'collection'|'memberships'|null>(null),editingCollection=ref<ActivityCollection|null>(null),editingItem=ref<ActivityItem|null>(null),editorError=ref<string|null>(null)
const currentCollection=computed(()=>store.collections.find(c=>c.id===opened.value)),collectionName=computed(()=>opened.value===generalCollection?t('activityLibrary.general'):currentCollection.value?.name||'')
const currentItems=computed(()=>store.inCollection(opened.value)),hasArchives=computed(()=>store.collections.some(c=>c.archived_at))
const selectedCustomCategory=computed(()=>{const id=parseCustomCategoryKey(selectedType.value);return id?store.categories.find(c=>c.id===id)||null:null})
const isCustomSelection=computed(()=>selectedType.value==='custom'||selectedCustomCategory.value!==null)
const validCustomImage=computed(()=>activityImage(customImageUrl.value.trim()))
const addInputPlaceholder=computed(()=>isCustomSelection.value?t('activityLibrary.customTitlePlaceholder'):t('activities.searchPlaceholders.'+selectedType.value))
const shownCollections=computed(()=>{
 const groups:{id:string;name:string;color:string;source:ActivityCollection|null;items:ActivityItem[];done:number}[]=store.collections.filter(c=>Boolean(c.archived_at)===showArchived.value).map(c=>{const items=store.inCollection(c.id);return {id:c.id,name:c.name,color:c.color,source:c,items,done:items.filter(i=>i.status==='done').length}})
 if(!showArchived.value){const items=store.inCollection(generalCollection);if(items.length||!groups.length)groups.unshift({id:generalCollection,name:t('activityLibrary.general'),color:'currentColor',source:null,items,done:items.filter(i=>i.status==='done').length})}
 return groups.map(group=>({...group,covers:collectionCovers(group.items)}))
})
const filteredItems=computed(()=>{
 const catId=parseCustomCategoryKey(typeFilter.value)
 return currentItems.value.filter(i=>{
  const typeOk=typeFilter.value==='all'?true:catId?i.type==='custom'&&i.meta?.customCategoryId===catId:i.type===typeFilter.value
  const statusOk=statusFilter.value==='all'||i.status===statusFilter.value
  return typeOk&&statusOk
 })
})
const typeOptions=computed(()=>[
 ...activityTypes.map(value=>({value,label:t('activities.types.'+value)})),
 ...store.categories.map(c=>({value:customCategoryKey(c.id),label:c.name})),
 {value:'custom',label:t('activities.types.custom')},
])
const filterTypes=computed(()=>[{value:'all',label:t('activityLibrary.allTypes')},...typeOptions.value])
const statusOptions=computed(()=>{
 const customId=parseCustomCategoryKey(typeFilter.value)
 const customCat=customId?store.categories.find(c=>c.id===customId):null
 return ['all','want','done'].map(value=>{
  if(value==='all')return {value,label:t('activities.filters.all')}
  if(typeFilter.value==='all')return {value,label:t('activities.filters.'+value)}
  if(customCat)return {value,label:value==='done'?customCat.done_label:customCat.want_label}
  if(customId||typeFilter.value==='custom')return {value,label:t(`activityLibrary.states.custom.${value}`)}
  return {value,label:t(`activityLibrary.states.${typeFilter.value}.${value}`)}
 })
})
useModuleLoad(reload)
async function reload(){await store.loadItems();if(opened.value&&opened.value!==generalCollection&&!currentCollection.value)opened.value=''}
watch(opened,async()=>{clearSearch();searchQuery.value='';manualMapUrl.value='';customSubtitle.value='';customLinkUrl.value='';customImageUrl.value='';statusFilter.value='all';typeFilter.value='all';showCategoryForm.value=false;await nextTick();const toolbar=libraryRoot.value?.querySelector<HTMLElement>('.workspace-toolbar');if(toolbar&&libraryRoot.value!.getBoundingClientRect().top<0)reveal?.(toolbar,'smooth')})
watch(selectedType,clearSearch)
watch(()=>store.categories,cats=>{
 const selId=parseCustomCategoryKey(selectedType.value)
 if(selId&&!cats.some(c=>c.id===selId))selectedType.value='custom'
 const filId=parseCustomCategoryKey(typeFilter.value)
 if(filId&&!cats.some(c=>c.id===filId))typeFilter.value='all'
},{deep:true})
function clearSearch(){searchGeneration++;controller?.abort();controller=undefined;searchResults.value=[];searched.value=false;isSearching.value=false;manualMapUrl.value=''}
onDeactivated(()=>{entryGeneration++;opened.value='';searchQuery.value='';customSubtitle.value='';customLinkUrl.value='';customImageUrl.value='';statusFilter.value='all';typeFilter.value='all';showArchived.value=false;showCategoryForm.value=false;clearSearch();closeEditor(true)})
onBeforeUnmount(()=>{clearSearch();closeEditor(true)})
function customCategoryFor(item:ActivityItem):ActivityCustomCategory|null{
 if(item.type!=='custom')return null
 const id=typeof item.meta?.customCategoryId==='string'?item.meta.customCategoryId:''
 return id?store.categories.find(c=>c.id===id)||null:null
}
function toggleCategoryForm(){
 showCategoryForm.value=!showCategoryForm.value
 if(showCategoryForm.value){categoryName.value='';categoryWantLabel.value='';categoryDoneLabel.value='';categoryRequestId.value=crypto.randomUUID()}
}
async function createCategory(){
 const name=categoryName.value.trim()
 if(!name)return
 const payload={
  name,
  color:categoryColor.value||'#64748B',
  want_label:categoryWantLabel.value.trim()||t('activityLibrary.categoryWantPlaceholder'),
  done_label:categoryDoneLabel.value.trim()||t('activityLibrary.categoryDonePlaceholder'),
 }
 let created:ActivityCustomCategory|undefined
 if(await run(async()=>{const res=await store.mutate('category.create',categoryRequestId.value,payload);created=res.category})){
  categoryName.value='';categoryWantLabel.value='';categoryDoneLabel.value='';showCategoryForm.value=false;categoryRequestId.value=crypto.randomUUID()
  if(opened.value&&created)selectedType.value=customCategoryKey(created.id)
  ui.addToast(t('activityLibrary.categoryCreated'),'success')
 }
}
async function deleteCategory(cat:ActivityCustomCategory){
 const confirmed=await ui.showConfirm(t('activityLibrary.deleteCategoryTitle'),t('activityLibrary.deleteCategoryConfirm',{name:cat.name}),t('common.delete'),t('common.cancel'))
 if(!confirmed)return
 if(await run(async()=>{await store.mutate('category.delete',cat.id,{})})){
  if(parseCustomCategoryKey(selectedType.value)===cat.id)selectedType.value='custom'
  if(parseCustomCategoryKey(typeFilter.value)===cat.id)typeFilter.value='all'
  ui.addToast(t('activityLibrary.categoryDeleted'),'success')
 }
}
async function handleCustomCoverUpload(event:Event){
 const input=event.target as HTMLInputElement
 const file=input.files?.[0]
 input.value=''
 if(!file||!auth.user?.id||uploadingCustomCover.value)return
 uploadingCustomCover.value=true
 try{
  const uploaded=await uploadActivityCoverPhoto(file,auth.user.id)
  customImageUrl.value=uploaded.url
 }catch{
  ui.addToast(t('activityLibrary.invalidImageUrl'),'error')
 }finally{
  uploadingCustomCover.value=false
 }
}
async function run(action:()=>Promise<unknown>){if(working.value)return false;working.value=true;editorError.value=null;try{await action();return true}catch(error){const code=activityLibraryError(error);if(editorMode.value)editorError.value=code;else ui.addToast(t('activityLibrary.errors.'+code),'error');return false}finally{working.value=false}}
async function createCollection(){if(!newName.value.trim())return;const name=newName.value.trim(),entry=entryGeneration;if(await run(async()=>{const data=await store.mutate('collection.create',createId.value,{name});if(entry===entryGeneration)opened.value=data.collection.id})){if(newName.value.trim()===name)newName.value='';createId.value=crypto.randomUUID();if(entry===entryGeneration)showArchived.value=false}}
function editCollection(collection:ActivityCollection){editingCollection.value={...collection};editingItem.value=null;editorError.value=null;editorMode.value='collection'}
function organizeItem(item:ActivityItem){editingItem.value={...item};editingCollection.value=null;editorError.value=null;editorMode.value='memberships'}
function closeEditor(force=false){if(working.value&&!force)return;editorMode.value=null;editingCollection.value=null;editingItem.value=null;editorError.value=null}
async function saveEditor(payload:{name:string;color:string;group_ids:string[];notes?:string;image_url?:string;subtitle?:string;link_url?:string}){if(await run(async()=>{if(editorMode.value==='memberships'&&editingItem.value){const itemPayload:Record<string,unknown>={group_ids:payload.group_ids};if(payload.notes!==undefined&&payload.notes!==(editingItem.value.notes||''))itemPayload.notes=payload.notes;if(payload.image_url!==undefined&&payload.image_url!==(editingItem.value.image_url||''))itemPayload.image_url=payload.image_url;if(editingItem.value.type==='custom'){if(payload.subtitle!==undefined&&payload.subtitle!==(editingItem.value.subtitle||''))itemPayload.subtitle=payload.subtitle;const prevLink=typeof editingItem.value.meta?.linkUrl==='string'?editingItem.value.meta.linkUrl:'';if(payload.link_url!==undefined&&payload.link_url!==prevLink)itemPayload.link_url=payload.link_url}await store.mutate('item.collections',editingItem.value.id,itemPayload,editingItem.value.version)}else if(editingCollection.value)await store.mutate('collection.update',editingCollection.value.id,{name:payload.name,color:payload.color},editingCollection.value.version)})){closeEditor();ui.addToast(t('activityLibrary.saved'),'success')}}
async function changeArchive(collection:ActivityCollection,restore=false){let receipt:ActivityCollection|undefined
 if(!await run(async()=>{receipt=(await store.mutate(restore?'collection.restore':'collection.archive',collection.id,{},collection.version)).collection}))return
 closeEditor();if(opened.value===collection.id)opened.value=''
 if(!restore&&receipt)ui.addUndoToast(()=>t('activityLibrary.collectionArchivedToast'),t('activityLibrary.undo'),async()=>{try{await store.mutate('collection.restore',collection.id,{},receipt!.version)}catch(error){ui.addToast(t('activityLibrary.errors.'+activityLibraryError(error)),'error');throw error}},`activity-collections:${scope}`)
}
async function duplicateCollection(collection:ActivityCollection){
 let created:ActivityCollection|undefined
 if(!await run(async()=>{const res=await store.mutate('collection.duplicate',collection.id,{new_id:crypto.randomUUID()},collection.version);created=res.collection}))return
 closeEditor();showArchived.value=false
 if(created)opened.value=created.id
 ui.addToast(t('activityLibrary.collectionDuplicated'),'success')
}
async function deleteCollection(collection:ActivityCollection){
 const target={...collection}
 closeEditor()
 const confirmed=await ui.showConfirm(t('activityLibrary.deleteCollectionTitle'),t('activityLibrary.deleteCollectionConfirm',{name:target.name}),t('common.delete'),t('common.cancel'))
 if(!confirmed)return
 if(!await run(async()=>{await store.mutate('collection.delete',target.id,{},target.version)}))return
 if(opened.value===target.id)opened.value=''
 ui.addToast(t('activityLibrary.collectionDeleted'),'success')
}
async function runSearch(){
 if(!searchQuery.value.trim()||isSearching.value||!opened.value||isCustomSelection.value)return
 if((selectedType.value==='movie'||selectedType.value==='series')&&!isTmdbConfigured()){ui.addToast(t('activityLibrary.catalogUnavailable'),'info');return}
 const request=++searchGeneration,type=selectedType.value as ActivityType,group=opened.value,query=searchQuery.value
 controller?.abort();const abort=new AbortController();controller=abort;isSearching.value=true;searched.value=true;searchResults.value=[]
 const timeout=setTimeout(()=>abort.abort(),20000)
 try{const results=await searchActivities(type,query,abort.signal);if(request===searchGeneration&&scope===workspaces.sessionKey&&group===opened.value)searchResults.value=results}
 catch{if(request===searchGeneration&&scope===workspaces.sessionKey)ui.addToast(t('activities.searchError'),'error')}
 finally{clearTimeout(timeout);if(request===searchGeneration){isSearching.value=false;controller=undefined}}
}
const addRequests=new Map<string,string>()
function resultKey(result:SearchResult){return `${opened.value}:${result.type}:${result.externalSource}:${result.externalId}`}
function resultAdded(result:SearchResult){return currentItems.value.some(item=>item.type===result.type&&item.external_source===result.externalSource&&item.external_id===result.externalId)}
async function addResult(result:SearchResult){const key=resultKey(result),id=addRequests.get(key)||crypto.randomUUID(),entry=entryGeneration;addRequests.set(key,id)
 const saved=await run(async()=>{
  let payload=result
  if(result.type==='place'&&!result.imageUrl){
   const photo=await fetchPlacePhoto({
    cacheKey:`${result.externalSource}:${result.externalId}`,
    source:result.externalSource,
    placeId:result.externalId,
    title:result.title,
    subtitle:result.subtitle,
    website:typeof result.meta?.website==='string'?result.meta.website:null,
    mapUrl:typeof result.meta?.mapUrl==='string'?result.meta.mapUrl:null,
    lat:typeof result.meta?.lat==='number'?result.meta.lat:null,
    lon:typeof result.meta?.lon==='number'?result.meta.lon:null,
    allowSerpApi:true,
   }).catch(()=>null)
   if(photo?.uri){
    payload={
     ...result,
     imageUrl:photo.uri,
     meta:{...result.meta,...(photo.googleMapsUri&&!result.meta?.googleMapsUri?{googleMapsUri:photo.googleMapsUri}:{})},
    }
   }
  }
  const data=await store.addFromSearch(payload,opened.value,id)
  if(entry===entryGeneration&&data.already_exists&&opened.value===generalCollection&&data.group_ids?.length){const ids:string[]=data.group_ids;opened.value=ids.find(id=>store.collections.some(c=>c.id===id&&!c.archived_at))||ids[0]!;ui.addToast(t('activities.alreadyExists'),'info')}
  else ui.addToast(t(data.already_exists?'activityLibrary.alreadyInCollection':'activityLibrary.added'),'info')
 })
 if(saved){addRequests.delete(key);searchQuery.value='';clearSearch()}
 return saved
}
function toggleCategoryFilter(key:string){
 typeFilter.value=typeFilter.value===key?'all':key
}
function collectionCovers(items:ActivityItem[]){
 const limit = 3
 const photos = [], placeholders = []
 for (const item of items) {
  const {id,type} = item
  const src = miniCoverImage(item)
  if (src) photos.push({id,type,src})
  else if (placeholders.length < limit) placeholders.push({id,type,src:null})
  if (photos.length === limit) break
 }
 return [...photos,...placeholders].slice(0,limit)
}
function miniCoverImage(item:ActivityItem){
 const cachedKey=item.external_source==='google_places'?item.external_id:item.type==='place'&&item.external_source?`${item.external_source}:${item.external_id||item.id}`:null
 return activityImage(item.image_url)||(cachedKey?activityImage(getCachedPlacePhoto(cachedKey)?.uri):null)
}
function resultImage(result:SearchResult){
 const cachedKey=result.externalSource==='google_places'?result.externalId:result.type==='place'?`${result.externalSource}:${result.externalId}`:null
 return activityImage(result.imageUrl)||(cachedKey?activityImage(getCachedPlacePhoto(cachedKey)?.uri):null)
}
async function addManual(){
 const raw=searchQuery.value.trim()
 if(!raw)return
 if(isCustomSelection.value){
  const cleanImg=customImageUrl.value.trim()
  if(cleanImg&&!activityImage(cleanImg)){ui.addToast(t('activityLibrary.invalidImageUrl'),'error');return}
  const cleanLink=customLinkUrl.value.trim()
  if(cleanLink&&!safeHttpsUrl(cleanLink)){ui.addToast(t('activityLibrary.invalidLinkUrl'),'error');return}
  const cat=selectedCustomCategory.value
  const meta:Record<string,unknown>={}
  if(cat){meta.customCategoryId=cat.id;meta.customCategoryName=cat.name;meta.customCategoryColor=cat.color}
  if(cleanLink)meta.linkUrl=cleanLink
  const result:SearchResult={
   type:'custom',
   title:raw,
   subtitle:customSubtitle.value.trim(),
   imageUrl:cleanImg||null,
   externalSource:'manual',
   externalId:cat?`manual:custom:${cat.id}:${raw}`:`manual:custom:${raw}`,
   meta,
  }
  if(await addResult(result)){
   if(searchQuery.value.trim()===raw)searchQuery.value=''
   customSubtitle.value='';customLinkUrl.value='';customImageUrl.value='';clearSearch()
  }
  return
 }
 if(selectedType.value==='place'){
  const parsed=parseManualPlaceInput(raw)
  if(parsed.isGoogleMapsUrl){
   const resolved=await resolvePlaceFromUrl(raw).catch(()=>null)
   if(resolved){
    if(await addResult(resolved)){if(searchQuery.value.trim()===raw)searchQuery.value='';clearSearch()}
    return
   }
  }
  const title=parsed.title||raw
  const meta:Record<string,unknown>={}
  if(parsed.mapUrl)meta.mapUrl=parsed.mapUrl
  if(parsed.lat!==null&&parsed.lon!==null){meta.lat=parsed.lat;meta.lon=parsed.lon}
  const result:SearchResult={type:'place',title,subtitle:parsed.subtitle,imageUrl:null,externalSource:'manual',externalId:`manual:place:${title}`,meta}
  if(await addResult(result)){if(searchQuery.value.trim()===raw)searchQuery.value='';clearSearch()}
  return
 }
 const type=selectedType.value as ActivityType
 const result:SearchResult={type,title:raw,subtitle:'',imageUrl:null,externalSource:'manual',externalId:`manual:${type}:${raw}`,meta:{}}
 if(await addResult(result)){if(searchQuery.value.trim()===raw)searchQuery.value='';clearSearch()}
}
async function addManualPlaceWithUrl(){
 const urlInput=manualMapUrl.value.trim()
 if(!urlInput){await addManual();return}
 const parsed=parseManualPlaceInput(urlInput)
 if(!parsed.mapUrl){ui.addToast(t('activityLibrary.invalidMapUrl'),'error');return}
 if(parsed.isGoogleMapsUrl){
  const resolved=await resolvePlaceFromUrl(urlInput).catch(()=>null)
  if(resolved){
   if(await addResult(resolved)){searchQuery.value='';clearSearch()}
   return
  }
 }
 const title=searchQuery.value.trim()||parsed.title||urlInput
 const meta:Record<string,unknown>={mapUrl:parsed.mapUrl}
 if(parsed.lat!==null&&parsed.lon!==null){meta.lat=parsed.lat;meta.lon=parsed.lon}
 const result:SearchResult={type:'place',title,subtitle:parsed.subtitle,imageUrl:null,externalSource:'manual',externalId:`manual:place:${title}`,meta}
 if(await addResult(result)){searchQuery.value='';clearSearch()}
}
async function toggleItem(id:string){if(!await store.toggleStatus(id))ui.addToast(t('activityLibrary.errors.'+(store.error||'failed')),'error')}
async function removeItem(id:string){if(!canWrite.value)return;if(!await store.deleteItem(id))ui.addToast(t('activityLibrary.errors.'+(store.error||'failed')),'error')}
useSearchReveal('activities',async(hit,isCurrent)=>{await store.loadItems(hit.record_id);if(!isCurrent())return;const groups=store.memberships.filter(m=>m.item_id===hit.record_id).map(m=>m.group_id);opened.value=groups.find(id=>store.collections.some(c=>c.id===id&&!c.archived_at))||groups[0]||generalCollection;statusFilter.value='all';typeFilter.value='all';clearSearch()})
</script>
<style scoped>
.activity-breadcrumb{display:flex;align-items:center;gap:8px;min-height:28px;color:hsl(var(--muted-foreground));font-size:11px}.activity-breadcrumb>.activity-subtle:last-child{margin-left:auto}.activity-subtle{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:hsl(var(--muted-foreground))}.activity-subtle:hover{color:hsl(var(--foreground))}.activity-back{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;flex-shrink:0}.activity-back:hover{background:hsl(var(--muted)/.5)}.activity-collection-title{display:flex;align-items:center;gap:7px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500;color:hsl(var(--foreground))}.activity-collection-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,304px),352px));gap:36px clamp(32px,3.6vw,56px);padding:12px 10px 8px}.activity-items-grid{--workspace-card-min:18rem;gap:12px}.activity-collection-card{container-type:inline-size;position:relative;border-radius:16px;background:transparent;border:none;box-shadow:none;overflow:visible}.activity-collection-open{display:flex;flex-direction:column;gap:16px;padding:0 0 2px;width:100%;min-height:0;text-align:left;background:transparent;border-radius:16px}.activity-collection-open:focus-visible{outline:2px solid hsl(var(--primary)/.55);outline-offset:6px;border-radius:16px}.activity-collection-meta{display:flex;flex-direction:column;gap:3px;width:100%;min-width:0;padding:0 20px}.activity-collection-card h3{font-size:15px;line-height:1.4;font-weight:600;color:hsl(var(--foreground));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.activity-collection-summary{display:flex;width:100%;align-items:center;gap:6px;font-size:12px;line-height:1.4;color:hsl(var(--muted-foreground));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.activity-collection-menu{position:absolute;bottom:18px;right:16px;width:28px;height:28px;color:hsl(var(--muted-foreground))}.activity-list-filters{display:flex;align-items:center;flex-wrap:wrap;gap:4px;border-bottom:1px solid hsl(var(--border)/.6);padding-bottom:8px}.activity-add{display:grid;grid-template-columns:120px minmax(0,1fr) auto auto;gap:7px;align-items:center}.activity-add.is-custom{grid-template-columns:120px minmax(0,1fr) auto}.activity-custom-composer{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;padding:8px 10px;border:1px solid hsl(var(--border)/.65);border-radius:12px;background:hsl(var(--muted)/.15)}.activity-categories-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:2px 2px 4px}.activity-cat-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:1px solid hsl(var(--border)/.7);border-radius:999px;background:hsl(var(--card));font-size:11px;color:hsl(var(--foreground))}.activity-cat-chip.is-fixed{background:hsl(var(--muted)/.35);border-color:transparent;color:hsl(var(--muted-foreground))}.activity-cat-remove{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;color:hsl(var(--muted-foreground));transition:background 150ms,color 150ms}.activity-cat-remove:hover{background:hsl(var(--destructive)/.14);color:hsl(var(--destructive))}.activity-cat-add{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;border:1px dashed hsl(var(--border));border-radius:999px;font-size:11px;color:hsl(var(--muted-foreground));transition:border-color 150ms,color 150ms,background 150ms}.activity-cat-add:hover{border-color:hsl(var(--primary)/.5);color:hsl(var(--primary));background:hsl(var(--primary)/.05)}.activity-category-creator{display:flex;flex-direction:column;gap:10px;padding:12px;border:1px solid hsl(var(--border)/.7);border-radius:14px;background:hsl(var(--card))}.activity-add-type{min-width:0}.activity-notice{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border:1px solid hsl(var(--border)/.6);border-radius:12px;font-size:12px;color:hsl(var(--muted-foreground))}.activity-empty{text-align:center;padding:30px 14px;color:hsl(var(--muted-foreground));font-size:12px}.activity-results{border:1px solid hsl(var(--border)/.65);border-radius:14px;padding:10px 12px;background:hsl(var(--muted)/.12)}.activity-results-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:6px}.activity-result{display:flex;align-items:center;gap:9px;padding:8px;border:1px solid transparent;border-radius:10px;text-align:left}.activity-result:hover:not(:disabled){border-color:hsl(var(--border));background:hsl(var(--card))}.activity-result:disabled{cursor:default}.activity-result-image{display:flex;align-items:center;justify-content:center;width:30px;height:42px;border-radius:4px;overflow:hidden;flex-shrink:0;background:hsl(var(--muted));color:hsl(var(--muted-foreground))}.activity-result-image img{width:100%;height:100%;object-fit:cover}.activity-view-enter-active{transition:opacity 180ms ease,transform 200ms cubic-bezier(.22,1,.36,1)}.activity-view-leave-active{transition:opacity 100ms ease}.activity-view-enter-from{opacity:0;transform:translateY(5px)}.activity-view-leave-to{opacity:0}@media(max-width:767px){.activity-custom-composer{grid-template-columns:1fr}}@media(max-width:639px){.activity-collection-grid{grid-template-columns:minmax(0,1fr);gap:24px;padding:10px 6px 8px}}@media(max-width:479px){.activity-add{grid-template-columns:96px minmax(0,1fr) 38px auto;gap:5px}.activity-add.is-custom{grid-template-columns:96px minmax(0,1fr) auto}.activity-add .activity-button{padding:8px}.activity-list-filters>.activity-hint{font-size:10px}}@media(prefers-reduced-motion:reduce){.activity-view-enter-active,.activity-view-leave-active,.activity-mini-cover{transition:none}.activity-view-enter-from{transform:none}.activity-collection-card:hover .activity-mini-cover:first-child:not(:only-child){transform:rotate(-8deg)}.activity-collection-card:hover .activity-mini-cover:last-child:not(:only-child){transform:rotate(8deg)}.activity-collection-card:hover .activity-mini-cover:nth-child(2):not(:last-child){transform:translateY(-6px)}.activity-collection-card:hover .activity-mini-cover:only-child{transform:none}}

@container (max-width: 360px) {
  .activity-add { grid-template-columns:minmax(0,1fr) auto auto; }
  .activity-add.is-custom { grid-template-columns:minmax(0,1fr) auto; }
  .activity-add-type { grid-column:1 / -1; }
}
.activity-list-filters:has(.workspace-shared-status) > .activity-hint { margin-inline-start:8px; }
.activity-collection-tools { display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:11px; color:hsl(var(--muted-foreground)); }
.activity-library .workspace-toolbar > .activity-collection-tools { margin-top:4px; }
.activity-cat-chip { max-width:100%; }
.activity-cat-chip.selected, .activity-cat-chip[aria-pressed="true"] { background:hsl(var(--primary)/.1); color:hsl(var(--primary)); border-color:hsl(var(--primary)/.35); }
.activity-collection-preview {
  display:flex; align-items:center; justify-content:center;
  width:100%; min-height:clamp(158px, 50cqw, 180px); padding:14px 16px 10px;
}
.activity-deck-empty {
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px;
  width:100%; height:clamp(144px, 48cqw, 162px); border-radius:16px;
  border:1px dashed hsl(var(--border)/.75); background:hsl(var(--muted)/.18);
}
.activity-deck { display:flex; align-items:center; isolation:isolate; }
.activity-mini-cover {
  position:relative; display:grid; place-items:center; overflow:hidden;
  width:clamp(92px, 32cqw, 116px); aspect-ratio: 5 / 6; border-radius:14px;
  border:2px solid hsl(var(--background)); background:hsl(var(--muted));
  color:hsl(var(--muted-foreground)); box-shadow:0 4px 12px rgb(0 0 0 / .16);
  transition:transform 220ms cubic-bezier(.22, 1, .36, 1), box-shadow 220ms ease;
}
.activity-mini-cover img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.activity-mini-cover + .activity-mini-cover { margin-inline-start:max(-7cqw, -24px); }
.activity-mini-cover:first-child:not(:only-child) { z-index:1; transform:rotate(-8deg); }
.activity-mini-cover:last-child:not(:only-child) { z-index:1; transform:rotate(8deg); }
.activity-mini-cover:nth-child(2):not(:last-child) { z-index:2; transform:translateY(-6px); box-shadow:0 8px 18px rgb(0 0 0 / .22); }
.activity-mini-cover:only-child { z-index:2; }
.activity-collection-card:hover .activity-mini-cover:first-child:not(:only-child) { transform:rotate(-10deg) translate(-2px, -1px); }
.activity-collection-card:hover .activity-mini-cover:last-child:not(:only-child) { transform:rotate(10deg) translate(2px, -1px); }
.activity-collection-card:hover .activity-mini-cover:nth-child(2):not(:last-child) { transform:translateY(-10px) scale(1.02); }
.activity-collection-card:hover .activity-mini-cover:only-child { transform:translateY(-4px) scale(1.02); }
.activity-items-grid[data-card-layout="list"] { grid-template-columns:minmax(0,1fr); gap:8px }

/* The app shell remains independent from responsive desktop web. */
:global([data-mobile-app]) .activity-add { grid-template-columns:minmax(0,1fr) auto auto;gap:8px }
:global([data-mobile-app]) .activity-add.is-custom { grid-template-columns:minmax(0,1fr) auto; }
:global([data-mobile-app]) .activity-add-type { grid-column:1/-1; }
:global([data-mobile-app]) .activity-input { min-height:44px;font-size:16px;min-width:0; }
:global([data-mobile-app]) .activity-button, :global([data-mobile-app]) .activity-icon, :global([data-mobile-app]) .activity-back { min-height:44px!important;min-width:44px; }
:global([data-mobile-app]) .activity-subtle, :global([data-mobile-app]) .activity-cat-add { min-height:44px; }
:global([data-mobile-app]) .activity-cat-chip { min-height:44px;height:auto;max-width:100%;padding-block:4px; }
:global([data-mobile-app]) .activity-cat-chip:not(.is-fixed)>button:first-child { min-height:44px; }
:global([data-mobile-app]) .activity-cat-remove { width:44px;height:44px;flex-shrink:0; }
:global([data-mobile-app]) .activity-custom-composer { grid-template-columns:minmax(0,1fr);padding:8px; }
:global([data-mobile-app]) .activity-custom-composer .activity-cover-remove { opacity:1; }
:global([data-mobile-app]) .activity-custom-composer :has(>.activity-cover-remove) { min-width:44px;min-height:44px; }
:global([data-mobile-app]) .activity-collection-grid { grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:18px;padding:6px 4px; }
:global([data-mobile-app]) .activity-collection-meta { padding-inline:6px 54px; }
:global([data-mobile-app]) .activity-collection-menu { bottom:0;right:0; }
:global([data-mobile-app]) .activity-items-grid { --workspace-card-min:20rem;gap:10px; }
:global([data-mobile-app]) .activity-items-grid[data-card-layout="grid"] { grid-template-columns:repeat(auto-fill,minmax(min(100%,9.5rem),1fr)); }
:global([data-mobile-app]) .activity-list-filters .card-layout-selector button { min-width:44px;min-height:44px; }
:global([data-mobile-app]) .activity-result { min-height:54px; }
</style>
