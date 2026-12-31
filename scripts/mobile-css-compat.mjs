// Keep older Android WebViews usable while modern browsers retain dynamic units
// and relational selectors. Exact mobile selectors only; no generic :has shim.
export default function mobileCssCompat() {
  return {
    postcssPlugin: 'pomodolist-mobile-css-compat',
    OnceExit(root) {
      root.walkDecls(decl => {
        if (!/\b\d*\.?\d+(?:dvh|svh|lvh|dvw|svw|lvw)\b/i.test(decl.value)) return
        const value = decl.value.replace(/(\d*\.?\d+)(?:dv|sv|lv)([hw])\b/gi, '$1v$2')
        if (value !== decl.value && decl.prev()?.prop === decl.prop && decl.prev()?.value === value) return
        if (value !== decl.value) decl.cloneBefore({ value })
      })
      root.walkRules(rule => {
        if (!rule.selector.includes(':has(')) return
        const selector = rule.selector
          .replaceAll('body:has([data-mobile-app])', 'body[data-mobile-app-active]')
          .replaceAll('body:has([data-voice-mini-player])', 'body[data-mobile-voice-active]')
          .replaceAll(':has([data-mobile-chat-detail="true"])', '[data-mobile-chat-detail-active]')
        if (selector !== rule.selector && !selector.includes(':has(')) rule.cloneBefore({ selector })
      })
    }
  }
}
