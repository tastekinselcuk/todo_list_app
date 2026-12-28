<template>
  <form class="mt-3 space-y-3 rounded-2xl border border-border/60 bg-card/70 p-4 text-xs" @submit.prevent="save">
    <h3 class="text-sm font-semibold">AI Tercihleri · Bu çalışma alanı</h3>
    <p class="text-muted-foreground">Yalnızca açıkça seçtiğiniz iki tercih saklanır. Sohbet metni, kayıt içerikleri ve anahtarlar tercih hafızasına yazılmaz. Tercihler işlem yetkisi değildir.</p>
    <p v-if="!loaded" class="text-muted-foreground">Tercihler henüz yüklenmedi. <button type="button" class="underline" :disabled="busy" @click="$emit('retry')">Tekrar dene</button></p>
    <fieldset v-else class="space-y-3" :disabled="busy">
      <label class="block">Kapsamlı raporların varsayılan alanı
        <select v-model="draft.report_destination" class="mt-1 w-full rounded-xl border border-border/60 bg-background p-2">
          <option value="auto">İsteğe göre seç</option>
          <option value="detailed">Detaylı Notlar</option>
        </select>
      </label>
      <label class="block">Yanıt biçimi
        <select v-model="draft.answer_style" class="mt-1 w-full rounded-xl border border-border/60 bg-background p-2">
          <option value="auto">İsteğe göre seç</option>
          <option value="concise">Kısa</option>
          <option value="detailed">Ayrıntılı</option>
        </select>
      </label>
      <div class="flex gap-2">
        <button type="button" class="rounded-xl border px-3 py-2" @click="clear">Tercihleri sil</button>
        <button type="submit" class="flex-1 rounded-xl bg-primary px-3 py-2 text-primary-foreground">Tercihleri kaydet</button>
      </div>
    </fieldset>
    <p class="text-[10px] text-muted-foreground">Sohbet geçmişi bu oturumla sınırlıdır. Yeni sohbet başlatabilir veya sayfayı kapatarak temizleyebilirsiniz.</p>
  </form>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue'
import { defaultAiWorkspacePreferences,type AiWorkspacePreferences } from '@/features/ai/lib/aiClient'
const props=defineProps<{preferences:AiWorkspacePreferences;loaded:boolean;busy:boolean}>()
const emit=defineEmits<{save:[value:AiWorkspacePreferences];retry:[]}>()
const draft=ref<AiWorkspacePreferences>(defaultAiWorkspacePreferences())
watch(()=>props.preferences,value=>{draft.value={...value}},{immediate:true,deep:true})
function save(){if(props.loaded&&!props.busy)emit('save',{...draft.value})}
function clear(){if(props.loaded&&!props.busy){draft.value=defaultAiWorkspacePreferences();save()}}
</script>
