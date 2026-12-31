/** Mirror the three app-owned markers used by mobile CSS when :has is absent. */
export function installMobileCompatibilityMarkers(doc: Document, Observer: typeof MutationObserver = MutationObserver) {
  const body = doc.body
  let previousRoot: Element | null = null
  const refresh = () => {
    const app = doc.querySelector('[data-mobile-app]')
    if (previousRoot && previousRoot !== app) previousRoot.removeAttribute('data-mobile-chat-detail-active')
    previousRoot = app
    body.toggleAttribute('data-mobile-app-active', !!app)
    body.toggleAttribute('data-mobile-voice-active', !!app && !!doc.querySelector('[data-voice-mini-player]'))
    app?.toggleAttribute('data-mobile-chat-detail-active', !!app.querySelector('[data-mobile-chat-detail="true"]'))
  }
  refresh()
  const observer = new Observer(refresh)
  observer.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mobile-app', 'data-mobile-chat-detail', 'data-voice-mini-player'] })
  return () => {
    observer.disconnect()
    body.removeAttribute('data-mobile-app-active')
    body.removeAttribute('data-mobile-voice-active')
    previousRoot?.removeAttribute('data-mobile-chat-detail-active')
  }
}
