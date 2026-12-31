<template>
  <textarea v-if="mobile" :value="modelValue" :placeholder="placeholder" :aria-label="placeholder" :disabled="disabled"
    class="snippet-mobile-input" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" wrap="soft"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)" />
  <Codemirror v-else :model-value="modelValue" :placeholder="placeholder" :style="{height:'100%',fontSize:'13px'}" :disabled="disabled" :indent-with-tab="true" :tab-size="2" :extensions="extensions" class="code-mirror" @update:model-value="value=>emit('update:modelValue',value)" @ready="emit('ready')" />
</template>
<script setup lang="ts">
import {onMounted} from 'vue'
import {Codemirror} from 'vue-codemirror'
import {oneDark} from '@codemirror/theme-one-dark'
import {javascript} from '@codemirror/lang-javascript'
defineProps<{modelValue:string;placeholder:string;disabled?:boolean}>()
const emit=defineEmits<{'update:modelValue':[value:string];ready:[]}>()
const extensions=[oneDark,javascript()]
const mobile=typeof document!=='undefined'&&Boolean(document.querySelector?.('[data-mobile-app]'))
onMounted(()=>{if(mobile)emit('ready')})
</script>

<style scoped>
.snippet-mobile-input {display:block;width:100%;height:100%;min-height:0;resize:none;background:#0d1117;color:#c9d1d9;padding:12px;border:0;outline:none;font:16px/1.5 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;tab-size:2;white-space:pre-wrap;overflow-wrap:anywhere;overscroll-behavior:contain; }
.snippet-mobile-input:focus-visible {outline:2px solid hsl(var(--primary)/.45);outline-offset:-2px; }
</style>
