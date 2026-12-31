<template>
 <article class="activity-entry workspace-card" :data-search-record="item.id">
  <div
   class="activity-entry-cover"
   :class="{'is-previewable':!!previewUrl}"
   :role="previewUrl?'button':undefined"
   :tabindex="previewUrl?0:undefined"
   :aria-label="previewUrl?t('activityLibrary.previewImage',{title:item.title}):undefined"
   @click="openCoverPreview"
   @keydown.enter.prevent="openCoverPreview"
   @keydown.space.prevent="openCoverPreview"
  ><img v-if="image&&!imgError" :src="image" :alt="item.title" loading="lazy" referrerpolicy="no-referrer" @error="imgError=true" /><div v-else-if="mapPreview&&!mapImgError" class="activity-entry-map"><img :src="mapPreview" :alt="item.title" loading="lazy" referrerpolicy="no-referrer" @error="mapImgError=true" /><span class="activity-entry-map-pin" aria-hidden="true"><MapPin :size="15" :stroke-width="2.2" /></span></div><component v-else :is="typeIcon" :size="25" :stroke-width="1.3" :style="typeColor?{color:typeColor}:undefined" /></div>
  <div class="activity-entry-body">
   <p class="activity-entry-type"><span v-if="typeColor" class="activity-entry-type-dot" :style="{backgroundColor:typeColor}" /><span>{{ typeLabel }}</span></p>
   <h4 :title="item.title">{{ item.title }}</h4><p v-if="item.subtitle" class="activity-entry-subtitle" :title="item.subtitle">{{ item.subtitle }}</p>
   <p v-if="plainNotes" class="activity-entry-notes" :title="plainNotes">{{ plainNotes }}</p>
   <details v-if="plainNotes" class="activity-mobile-notes"><summary>{{ t('activityLibrary.itemNotes') }}</summary><p>{{ item.notes }}</p></details>
   <p v-if="photoAttribution&&image&&!imgError" class="activity-entry-attrib"><a v-if="photoAttribution.uri" :href="photoAttribution.uri" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ t('activityLibrary.photoAttribution',{name:photoAttribution.displayName}) }}</a><span v-else>{{ t('activityLibrary.photoAttribution',{name:photoAttribution.displayName}) }}</span></p>
   <div class="activity-entry-actions">
    <button type="button" role="checkbox" class="activity-status" :class="{'is-done':item.status==='done'}" :aria-checked="item.status==='done'" :aria-label="t('activityLibrary.toggleStatus',{title:item.title,status:statusLabel})" :disabled="!canWrite||busy" @click="$emit('toggle',item.id)"><span class="activity-check"><Check v-if="item.status==='done'" :size="11" :stroke-width="2.5" /></span><span>{{ statusLabel }}</span></button>
    <a v-if="item.type==='place'&&mapUrl" :href="mapUrl" target="_blank" rel="noopener noreferrer" class="activity-icon ml-auto" data-open-in-maps :title="t('activityLibrary.openInMaps')" :aria-label="t('activityLibrary.openInMapsItem',{title:item.title})"><ExternalLink :size="14" :stroke-width="1.7" /></a>
    <a v-else-if="externalUrl" :href="externalUrl" target="_blank" rel="noopener noreferrer" class="activity-icon ml-auto" data-open-external-link :title="t('activityLibrary.openExternalLink')" :aria-label="t('activityLibrary.openExternalLinkItem',{title:item.title})"><ExternalLink :size="14" :stroke-width="1.7" /></a>
    <button v-if="canWrite" type="button" class="activity-icon" :class="{'ml-auto':!hasActionLink}" :disabled="busy||!canOrganize" :title="t('activityLibrary.organize')" :aria-label="t('activityLibrary.organizeItem',{title:item.title})" @click="$emit('organize',item)"><FolderInput :size="15" :stroke-width="1.7" /></button>
    <button v-if="canWrite" type="button" class="activity-icon" :disabled="busy" :title="t('common.delete')" :aria-label="t('activityLibrary.deleteItem',{title:item.title})" @click="$emit('delete',item.id)"><Trash2 :size="15" :stroke-width="1.7" /></button>
   </div>
  </div>
 </article>
</template>
<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check,Trash2,Film,Tv,MapPin,BookOpen,FolderInput,ExternalLink,Tag } from 'lucide-vue-next'
import { openProfilePhotoPreview } from '@/lib/accountProfile'
import { useModuleAccess } from '@/lib/workspaceScope'
import { activityImage,type ActivityCustomCategory } from '../lib/collections'
import { fetchPlacePhoto,itemExternalUrl,placeMapPreviewUrl,placeMapUrl,type PlacePhoto } from '../lib/providers'
import type { ActivityItem } from '../stores/activityLists'
const props=withDefaults(defineProps<{item:ActivityItem;customCategory?:ActivityCustomCategory|null;busy?:boolean;canOrganize?:boolean;readOnly?:boolean}>(),{customCategory:null,canOrganize:true})
defineEmits<{toggle:[id:string];delete:[id:string];organize:[item:ActivityItem]}>()
const {canWrite:moduleWrite}=useModuleAccess('activities'),canWrite=computed(()=>moduleWrite.value&&!props.readOnly),{t}=useI18n(),imgError=ref(false),mapImgError=ref(false),placePhoto=ref<PlacePhoto|null>(null)
const typeIcon=computed(()=>({movie:Film,series:Tv,book:BookOpen,place:MapPin,custom:Tag}[props.item.type]||Tag))
const typeLabel=computed(()=>{
 if(props.item.type!=='custom')return t('activities.types.'+props.item.type)
 if(props.customCategory?.name)return props.customCategory.name
 const metaName=typeof props.item.meta?.customCategoryName==='string'?props.item.meta.customCategoryName.trim():''
 return metaName||t('activities.types.custom')
})
const typeColor=computed(()=>{
 if(props.item.type!=='custom')return null
 if(props.customCategory?.color)return props.customCategory.color
 return typeof props.item.meta?.customCategoryColor==='string'?props.item.meta.customCategoryColor:null
})
const mapUrl=computed(()=>placeMapUrl(props.item))
const externalUrl=computed(()=>itemExternalUrl(props.item))
const hasActionLink=computed(()=>Boolean((props.item.type==='place'&&mapUrl.value)||externalUrl.value))
const image=computed(()=>activityImage(props.item.image_url)||activityImage(placePhoto.value?.uri))
const mapPreview=computed(()=>!image.value||imgError.value?placeMapPreviewUrl(props.item):null)
const previewUrl=computed(()=>(image.value&&!imgError.value?image.value:mapPreview.value&&!mapImgError.value?mapPreview.value:null))
const photoAttribution=computed(()=>placePhoto.value?.attributions?.[0]||null)
const statusLabel=computed(()=>{
 if(props.item.type==='custom'){
  if(props.item.status==='done')return props.customCategory?.done_label||t('activityLibrary.states.custom.done')
  return props.customCategory?.want_label||t('activityLibrary.states.custom.want')
 }
 return t(`activityLibrary.states.${props.item.type}.${props.item.status}`)
})
const plainNotes=computed(()=>String(props.item.notes||'').replace(/<[^>]+>/g,' ').replace(/[#*_`~>-]/g,' ').replace(/\s+/g,' ').trim())
function openCoverPreview(){
 if(!previewUrl.value)return
 openProfilePhotoPreview({url:previewUrl.value,name:props.item.title,subtitle:props.item.subtitle||typeLabel.value,fit:'contain'})
}
watch(()=>props.item.image_url,()=>{imgError.value=false;mapImgError.value=false})
let photoRequestId=0
watch(()=>[props.item.id,props.item.type,props.item.external_source,props.item.external_id,props.item.image_url] as const,async([id,type,source,extId,imgUrl])=>{
 const req=++photoRequestId
 imgError.value=false
 mapImgError.value=false
 if(type!=='place'||imgUrl){placePhoto.value=null;return}
 const meta=props.item.meta||{}
 const website=typeof meta.website==='string'?meta.website:null
 const lat=typeof meta.lat==='number'&&Number.isFinite(meta.lat)?meta.lat:null
 const lon=typeof meta.lon==='number'&&Number.isFinite(meta.lon)?meta.lon:null
 let resolved:PlacePhoto|null=null
 if(source==='google_places'&&extId){
  resolved=await fetchPlacePhoto(extId)
 }else if(source==='tomtom'||(source==='manual'&&(website||(lat!==null&&lon!==null)))){
  resolved=await fetchPlacePhoto({
   cacheKey:`${source}:${extId||id}`,
   source,
   placeId:extId,
   title:props.item.title,
   website,
   lat,
   lon,
  })
 }else{
  placePhoto.value=null
  return
 }
 if(req===photoRequestId&&props.item.id===id)placePhoto.value=resolved
},{immediate:true})
</script>
<style scoped>
.activity-entry{display:flex;align-items:stretch;min-width:0;min-height:136px;overflow:hidden;border-radius:15px;background:hsl(var(--card));padding:10px;gap:12px}.activity-entry-cover{display:flex;align-items:center;justify-content:center;width:76px;min-width:76px;align-self:stretch;min-height:108px;overflow:hidden;border-radius:9px;background:linear-gradient(145deg,hsl(var(--primary)/.08),hsl(var(--muted)/.6));color:hsl(var(--primary)/.6);transition:transform 150ms,box-shadow 150ms}.activity-entry-cover.is-previewable{cursor:zoom-in}.activity-entry-cover.is-previewable:hover{box-shadow:0 0 0 2px hsl(var(--primary)/.28)}.activity-entry-cover.is-previewable:focus-visible{outline:2px solid hsl(var(--primary)/.5);outline-offset:2px}.activity-entry-cover img{width:100%;height:100%;max-height:130px;object-fit:cover}.activity-entry-map{position:relative;width:100%;height:100%}.activity-entry-map-pin{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;color:hsl(var(--primary));filter:drop-shadow(0 1px 2px rgba(255,255,255,.95))}.activity-entry-body{display:flex;flex-direction:column;flex:1;min-width:0;padding:1px 0}.activity-entry-type{display:flex;align-items:center;gap:5px;font-size:10px;line-height:15px;color:hsl(var(--muted-foreground))}.activity-entry-type-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0}.activity-entry h4{font-size:13px;font-weight:500;line-height:1.5;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.activity-entry-subtitle{font-size:11px;color:hsl(var(--muted-foreground));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}.activity-entry-notes{font-size:11px;line-height:1.4;color:hsl(var(--muted-foreground)/.9);margin-top:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.activity-entry-attrib{font-size:9px;line-height:1.3;color:hsl(var(--muted-foreground)/.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}.activity-entry-actions{display:flex;align-items:center;gap:2px;margin-top:auto;padding-top:8px}.activity-status{display:flex;align-items:center;gap:7px;font-size:11px;color:hsl(var(--muted-foreground));text-align:left;min-height:30px;min-width:0}.activity-check{display:flex;align-items:center;justify-content:center;width:16px;height:16px;flex-shrink:0;border:1px solid hsl(var(--border));border-radius:5px;background:hsl(var(--background))}.activity-status:hover:not(:disabled){color:hsl(var(--primary))}.activity-status.is-done{color:hsl(var(--foreground))}.activity-status.is-done .activity-check{background:hsl(var(--primary));border-color:hsl(var(--primary));color:hsl(var(--primary-foreground))}.activity-status:focus-visible{outline:2px solid hsl(var(--primary)/.4);outline-offset:3px;border-radius:4px}.activity-status:disabled{cursor:default}.activity-entry .activity-icon{width:27px;height:28px}

:global([data-mobile-app]) .activity-entry { min-width:0; }
:global([data-mobile-app]) .activity-entry-actions { gap:2px;flex-wrap:wrap; }
:global([data-mobile-app]) .activity-entry-actions .activity-icon { width:44px;height:44px; }
:global([data-mobile-app]) .activity-status { min-height:44px;min-width:0; }
:global([data-mobile-app]) .activity-status span:last-child { overflow-wrap:anywhere; }
:global([data-mobile-app]) .activity-entry-attrib { white-space:normal;overflow-wrap:anywhere; }
.activity-mobile-notes { display:none; }
:global([data-mobile-app]) .activity-entry-notes { display:none; }
:global([data-mobile-app]) .activity-entry-subtitle { white-space:normal;overflow-wrap:anywhere; }
:global([data-mobile-app]) .activity-mobile-notes { display:block;color:hsl(var(--muted-foreground));font-size:12px;line-height:1.5; }
:global([data-mobile-app]) .activity-mobile-notes summary { cursor:pointer;min-height:44px;padding-block:12px; }
:global([data-mobile-app]) .activity-mobile-notes p { white-space:pre-wrap;overflow-wrap:anywhere; }


:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry { display:flex;flex-direction:column;gap:8px;padding:8px; }
:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry-cover { width:100%;min-width:0;aspect-ratio:4/3;min-height:0;align-self:auto; }
:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry-cover img { max-height:none; }
:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry-actions .activity-status { flex-basis:100%; }
:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry-actions { justify-content:flex-end; }
:global([data-mobile-app] .activity-items-grid[data-card-layout="grid"]) .activity-entry-actions .activity-icon { margin-left:0; }
</style>
