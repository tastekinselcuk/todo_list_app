<template>
  <section v-if="nativePushConfigured" class="mb-2 space-y-2 rounded-xl border border-border/50 bg-muted/15 p-3 text-xs" :aria-label="tr?'Cihaz bildirimleri':'Device notifications'">
    <p class="font-medium">{{ tr?'Cihaz bildirimleri':'Device notifications' }}</p>
    <p role="status" class="leading-relaxed text-muted-foreground">{{ statusText }}</p>
    <div class="flex flex-wrap gap-2">
      <button v-if="nativePushState!=='registered'&&nativePushState!=='registering'&&nativePushState!=='unavailable'" type="button" class="min-h-11 rounded-lg border border-border/60 px-3 font-medium" @click="enableNativePush">
        {{ tr?'Bildirimleri etkinleştir':'Enable notifications' }}
      </button>
      <button v-if="['registered','previously-registered','registering','error'].includes(nativePushState)" type="button" class="min-h-11 rounded-lg border border-border/60 px-3 text-muted-foreground" @click="disableNativePush">
        {{ tr?'Cihaz bildirimlerini kapat':'Disable device notifications' }}
      </button>
    </div>
  </section>
</template>
<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {nativePushConfigured,nativePushState,enableNativePush,disableNativePush} from '../nativePush'
const {locale}=useI18n()
const tr=computed(()=>locale.value.startsWith('tr'))
const statusText=computed(()=>{
  const text={
    disabled:['Yeni etkinlikler için cihaz bildirimlerine izin verebilirsiniz.','Allow device notifications for new activity.'],
    'previously-registered':['Bu cihaz daha önce kaydedildi. Bağlantıyı yeniden doğrulayabilirsiniz.','This device was previously registered. You can revalidate its connection.'],
    registering:['Cihaz kaydı bekleniyor…','Waiting for device registration…'],
    registered:['Cihaz kaydedildi. Bildirim teslimi sistem ve bağlantı koşullarına bağlıdır.','Device registered. Delivery depends on system and network conditions.'],
    denied:['Bildirim izni kapalı. Cihaz ayarlarından açabilirsiniz.','Notification permission is disabled. You can enable it in device settings.'],
    error:['Cihaz kaydı veya iptali doğrulanamadı. Yeniden deneyebilirsiniz.','Device registration or removal could not be verified. You can retry.'],
    unavailable:['Cihaz bildirimleri henüz yapılandırılmadı.','Device notifications are not configured yet.'],
  } as const
  return text[nativePushState.value][tr.value?0:1]
})
</script>
