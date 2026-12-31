import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Keyboard } from '@capacitor/keyboard'
import { Network } from '@capacitor/network'

export const MOBILE_BACK_EVENT = 'pomodolist:mobile-back'
export const MOBILE_RESUME_EVENT = 'pomodolist:mobile-resume'
export const MOBILE_BACKGROUND_EVENT = 'pomodolist:mobile-background'
export const MOBILE_EXTERNAL_LINK_FAILED = 'pomodolist:mobile-external-link-failed'
export const MOBILE_NETWORK_EVENT = 'pomodolist:mobile-network'

let installation: Promise<() => void> | undefined

/** A real text-editing focus may own the IME even when a legacy native
 * WebView misses the WindowInsetsAnimation keyboard callbacks. */
export function isSoftKeyboardEditable(element:Element|null|undefined):element is HTMLElement {
  if(!element)return false
  const field=element as HTMLInputElement|HTMLTextAreaElement
  if(field.disabled||field.readOnly||field.inputMode==='none')return false
  const tag=field.tagName?.toUpperCase()
  if(tag==='TEXTAREA')return true
  if(tag==='INPUT')return ['text','search','email','password','tel','url','number'].includes((field as HTMLInputElement).type||'text')
  return Boolean(field.isContentEditable)
}


/** Explicit non-credential HTTPS links only; never load these in the privileged WebView. */
export function externalBrowserUrl(raw:string, localOrigin:string):string|null {
  try {
    const url = new URL(raw)
    if(url.protocol!=='https:'||url.username||url.password||url.origin===localOrigin||
       url.hostname==='localhost'||url.hostname.endsWith('.localhost'))return null
    return url.href
  }catch{return null}
}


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
  let keyboardDismissedByBack=false
  let interactiveBack = false
  let active: boolean | undefined
  let activityRevision=0,networkRevision=0
  const safeRegister = async (registration: () => Promise<PluginListenerHandle>) => {
    try {
      const handle = await registration()
      if (disposed) await handle.remove()
      else handles.push(handle)
    } catch {
      root.dataset.mobileNativeIncomplete = 'true'
    }
  }
  const keyboardState = (height: number) => {
    if (disposed) return
    height=Number.isFinite(height)?Math.max(0,height):0
    // Some older WebViews deliver a delayed show event after a Back blur.
    // A newly focused editor can always reopen the keyboard normally.
    if(height>0&&keyboardDismissedByBack){
      if(!isSoftKeyboardEditable(document.activeElement))return
      keyboardDismissedByBack=false
    }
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
  const updateActive=(isActive:boolean,notify:boolean)=>{
    if(disposed)return
    const previous=active
    active=isActive;root.dataset.mobileActive=isActive?'true':'false'
    if(!notify||previous===isActive)return
    if(isActive){
      // Backgrounding may close the IME without a matching native callback.
      const focused=document.activeElement
      if(keyboardOpen&&!isSoftKeyboardEditable(focused))keyboardState(0)
      clearExpiredTransfers();window.dispatchEvent(new Event(MOBILE_RESUME_EVENT))
    }else window.dispatchEvent(new Event(MOBILE_BACKGROUND_EVENT))
  }
  const onLinkClick = (event: MouseEvent) => {
    if(disposed||!event.isTrusted||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return
    const target=event.target as Element|null
    const anchor=target?.closest?.<HTMLAnchorElement>('a[href][target="_blank"]')
    if(!anchor||anchor.hasAttribute('download')||!anchor.relList.contains('noopener'))return
    const href=anchor.getAttribute('href')||''
    // Internal routes and explicit export/share adapters retain their behavior.
    if(!/^(?:https?:|javascript:|data:|file:|intent:)/i.test(href))return
    const destination=externalBrowserUrl(href,window.location.origin)
    if(!destination&&href.startsWith(window.location.origin+'/'))return
    event.preventDefault()
    if(!destination){window.dispatchEvent(new Event(MOBILE_EXTERNAL_LINK_FAILED));return}
    void import('@capacitor/browser').then(({Browser})=>Browser.open({url:destination})).catch(()=>window.dispatchEvent(new Event(MOBILE_EXTERNAL_LINK_FAILED)))
  }
  const clearExpiredTransfers=()=>{void import('@/lib/mobileTransfer').then(module=>module.cleanupNativeTransfers()).catch(()=>{/* Expired cache cleanup never blocks app startup. */})}
  root.dataset.mobileNative = 'true'
  clearExpiredTransfers()
  document.addEventListener?.('click',onLinkClick)
  const registrations = [
    safeRegister(()=>Keyboard.addListener('keyboardWillShow', state => keyboardState(state.keyboardHeight))),
    safeRegister(()=>Keyboard.addListener('keyboardDidShow', state => keyboardState(state.keyboardHeight))),
    safeRegister(()=>Keyboard.addListener('keyboardWillHide', () => {/* Keep back intercepted until the actual IME dismissal. */})),
    safeRegister(()=>Keyboard.addListener('keyboardDidHide', () => keyboardState(0))),
    safeRegister(()=>App.addListener('appStateChange', state => {
      activityRevision++;updateActive(state.isActive,true)
    })),
    safeRegister(()=>Network.addListener('networkStatusChange', state => {networkRevision++;networkState(state.connected)})),
  ]
  if (Capacitor.getPlatform() === 'android') {
    registrations.push(safeRegister(()=>App.addListener('backButton', state => {
      if (interactiveBack || disposed) return
      interactiveBack = true
      void (async () => {
        try {
          const focused=document.activeElement
          const editor=isSoftKeyboardEditable(focused)?focused:null
          if (keyboardOpen || editor) {
            // WindowInsetsAnimation events are not guaranteed on every older
            // Android/WebView combination. Hide the OS IME and release only
            // this actual editing focus, then return before dialog/navigation
            // handlers. Blurring does not clear the form's draft.
            keyboardDismissedByBack=true
            try {
              const hiding=Keyboard.hide()
              editor?.blur()
              keyboardState(0)
              await hiding
            } finally {
              if(editor&&document.activeElement===editor)editor.blur()
              keyboardState(0)
            }
            return
          }
          // Selector popovers live above their editing dialog. Close the
          // selector first so Back does not cancel a form with unsaved values.
          try {
            const popovers=Array.from(document.querySelectorAll<HTMLElement>(':popover-open'))
            const popover=popovers[popovers.length-1]
            if(popover&&typeof popover.hidePopover==='function'){popover.hidePopover();return}
          }catch{/* Older WebViews may lack the popover selector. */}
          // Older WebViews have no top-layer Popover API. A component
          // explicitly marks its open replacement and handles this dedicated
          // cancelable event. Never consume Back just for a stale marker, and
          // never send an early ordinary mobile-back to other screen handlers.
          const fallbackPopovers=Array.from(document.querySelectorAll<HTMLElement>('[data-mobile-popover-open="true"]'))
          for(const popup of fallbackPopovers.reverse()){
            if(!popup.dispatchEvent(new Event('pomodolist:mobile-popover-back',{cancelable:true})))return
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
  // A delayed initial plugin read must not overwrite a newer event.
  const initialNetwork=networkRevision,initialActivity=activityRevision
  await Promise.allSettled([
    Promise.resolve().then(()=>Network.getStatus()).then(value=>{if(initialNetwork===0&&initialNetwork===networkRevision)networkState(value.connected)}).catch(()=>{root.dataset.mobileNativeIncomplete='true'}),
    Promise.resolve().then(()=>App.getState()).then(value=>{if(initialActivity===0&&initialActivity===activityRevision)updateActive(value.isActive,false)}).catch(()=>{root.dataset.mobileNativeIncomplete='true'}),
  ])
  return () => {
    if (disposed) return
    disposed = true
    document.removeEventListener?.('click',onLinkClick)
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
