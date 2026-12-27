import { createI18n } from 'vue-i18n'
import en from './locales/en'
import tr from './locales/tr'
import { supportedLanguage } from '@/lib/storage'

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: supportedLanguage(),
  fallbackLocale: 'en',
  messages: {
    en,
    tr
  }
})

if (import.meta.hot) {
  const applyLocale = (lang: 'en' | 'tr', messages: typeof en) => {
    i18n.global.setLocaleMessage(lang, messages)
    const current = i18n.global.locale.value
    if (current === lang) {
      i18n.global.locale.value = lang === 'en' ? 'tr' : 'en'
      i18n.global.locale.value = lang
    }
  }
  import.meta.hot.accept('./locales/en', mod => {
    if (mod?.default) applyLocale('en', mod.default)
  })
  import.meta.hot.accept('./locales/tr', mod => {
    if (mod?.default) applyLocale('tr', mod.default)
  })
}
