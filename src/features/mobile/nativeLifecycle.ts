import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Keyboard } from '@capacitor/keyboard'
import { Network } from '@capacitor/network'

export const MOBILE_BACK_EVENT = 'pomodolist:mobile-back'
export const MOBILE_RESUME_EVENT = 'pomodolist:mobile-resume'
export const MOBILE_NETWORK_EVENT = 'pomodolist:mobile-network'

let installation: Promise<() => void> | undefined

/**
 * The browser build does not register native listeners. A native build always
 * derives keyboard/network state from its own device, does not simulate it on
 * web, and has a single lifecycle owner. Feature-specific resume handlers
 * must revalidate workspace/permissions before performing network operations.
 *
 * Keyboard height describes the OS event; native resize already shortens the
 * viewport. Use the flag for hiding redundant chrome, not double-padding.
 */
export function installNativeLifecycle(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve(() => {})
  if (installation) return installation
  installation = install()
  return installation
}

async function install(): Promise<() => void> {
  const root = document.documentElement
  const handles: PluginListenerHandle[] = []
  let disposed = false
  let keyboardOpen = false
  let interactiveBack = false
  const safeRegister = async (registration: Promise<PluginListenerHandle>) => {
    try {
      const handle = await registration
      if (disposed) await handle.remove()
      else handles.push(handle)
    } catch {
      root.dataset.mobileNativeIncomplete = 'true'
    }
  }
  const keyboardState = (height: number) => {
    if (disposed) return
    keyboardOpen = height > 0
    if (keyboardOpen) root.dataset.mobileKeyboard = 'open'
    else delete root.dataset.mobileKeyboard
    root.style.setProperty('--mobile-keyboard-height', `${Math.max(0, Math.round(height))}px`)
  }
  const networkState = (connected: boolean) => {
    if (disposed) return
    root.dataset.mobileNetwork = connected ? 'online' : 'offline'
    window.dispatchEvent(new CustomEvent(MOBILE_NETWORK_EVENT, { detail: { connected } }))
  }
  const clearExpiredTransfers=()=>{void import('@/lib/mobileTransfer').then(module=>module.cleanupNativeTransfers()).catch(()=>{/* Expired cache cleanup never blocks app startup. */})}
  root.dataset.mobileNative = 'true'
  clearExpiredTransfers()
  const registrations = [
    safeRegister(Keyboard.addListener('keyboardWillShow', state => keyboardState(state.keyboardHeight))),
    safeRegister(Keyboard.addListener('keyboardDidShow', state => keyboardState(state.keyboardHeight))),
    safeRegister(Keyboard.addListener('keyboardWillHide', () => keyboardState(0))),
    safeRegister(Keyboard.addListener('keyboardDidHide', () => keyboardState(0))),
    safeRegister(App.addListener('appStateChange', state => {
      root.dataset.mobileActive = state.isActive ? 'true' : 'false'
      if (state.isActive) { clearExpiredTransfers(); window.dispatchEvent(new Event(MOBILE_RESUME_EVENT)) }
    })),
    safeRegister(Network.addListener('networkStatusChange', state => networkState(state.connected))),
  ]
  if (Capacitor.getPlatform() === 'android') {
    registrations.push(safeRegister(App.addListener('backButton', state => {
      if (interactiveBack || disposed) return
      interactiveBack = true
      void (async () => {
        try {
          if (keyboardOpen) {
            await Keyboard.hide()
            keyboardState(0)
            return
          }
          const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'))
          const top = dialogs[dialogs.length - 1]
          if (top) {
            // Respect an editor's canceled dismissal; never discard a draft.
            const cancel = new Event('cancel', { cancelable: true })
            if (top.dispatchEvent(cancel) && top.open) top.close()
            return
          }
          // Feature code may consume back (e.g., close a selected chat or
          // active voice panel) without leaving the canonical root route.
          const backEvent = new Event(MOBILE_BACK_EVENT, { cancelable: true })
          if (!window.dispatchEvent(backEvent)) return
          if (state.canGoBack) window.history.back()
          else await App.minimizeApp()
        } catch {
          root.dataset.mobileNativeIncomplete = 'true'
        } finally {
          interactiveBack = false
        }
      })()
    })))
  }
  await Promise.allSettled(registrations)
  try {
    networkState((await Network.getStatus()).connected)
    root.dataset.mobileActive = (await App.getState()).isActive ? 'true' : 'false'
  } catch {
    root.dataset.mobileNativeIncomplete = 'true'
  }
  return () => {
    if (disposed) return
    disposed = true
    handles.forEach(handle => { void handle.remove().catch(() => {}) })
    delete root.dataset.mobileNative
    delete root.dataset.mobileKeyboard
    delete root.dataset.mobileNetwork
    delete root.dataset.mobileActive
    delete root.dataset.mobileNativeIncomplete
    root.style.removeProperty('--mobile-keyboard-height')
    installation = undefined
  }
}
