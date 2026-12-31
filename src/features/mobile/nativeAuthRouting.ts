import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'

/**
 * Register OS link events, including cold launch. Actual route validation,
 * PKCE and permissions are handled by the shared auth and route stores.
 * Never put a raw URL in logs, error reporting, history or a DOM event.
 */
export async function installNativeAuthRouting(
  receive: (url: string) => Promise<void>,
  browserFinished: () => void,
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => {}
  const handles: PluginListenerHandle[] = []
  let closed = false
  let serial: Promise<void> = Promise.resolve()
  function enqueue(url: string): Promise<void> {
    serial = serial.then(async () => {
      if (!closed) await receive(url)
    }).catch(() => { /* Auth store surfaces sanitized failure; never log the URL. */ })
    return serial
  }
  try {
    handles.push(await App.addListener('appUrlOpen', event => { void enqueue(event.url) }))
    handles.push(await Browser.addListener('browserFinished', () => { if (!closed) browserFinished() }))
    const launched = await App.getLaunchUrl()
    if (launched?.url) await enqueue(launched.url)
  } catch {
    document.documentElement.dataset.mobileNativeIncomplete = 'true'
  }
  return () => {
    closed = true
    handles.forEach(handle => { void handle.remove().catch(() => {}) })
  }
}
