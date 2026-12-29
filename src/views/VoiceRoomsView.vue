<template><div class="mx-auto w-full min-w-0 space-y-3 page-width-transition max-w-[98%] pb-10"><VoiceRoomLobby v-model:search="searchInput" /></div></template>
<script setup lang="ts">
import { ref } from 'vue'
import VoiceRoomLobby from '@/components/ui/VoiceRoomLobby.vue'
const searchInput = ref('')
</script>
