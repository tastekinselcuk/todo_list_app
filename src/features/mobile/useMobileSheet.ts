import { computed, ref, watch, type Ref } from 'vue'

export type SheetState = 'compact' | 'expanded'
export type SheetSnap = SheetState | 'dismiss'
const DRAG_THRESHOLD = 36
const START_THRESHOLD = 9

/** Coarse snap decisions avoid the half-height resting state. */
export function resolveSheetSnap(state: SheetState, dy: number, velocity = 0): SheetSnap {
  if (dy <= -DRAG_THRESHOLD || (dy < -START_THRESHOLD && velocity < -.45)) return 'expanded'
  if (dy >= DRAG_THRESHOLD || (dy > START_THRESHOLD && velocity > .45)) return state === 'expanded' ? 'compact' : 'dismiss'
  return state
}

type Gesture = {x:number;y:number;time:number;height:number;maxHeight:number;active:boolean;fromGrip:boolean;ignore:boolean}

/**
 * Native modal dialogs supply focus containment/backdrop semantics. The grip is
 * a real toggle button and also a drag handle. A compact sheet accepts vertical
 * swipes anywhere; expanded content keeps native scrolling until its top.
 * Touch and mouse paths are independent, so a touchscreen pointer event cannot
 * trigger the same gesture twice. Drag state always snaps or resets.
 */
export function useMobileSheet<T extends HTMLElement>(dialog: Ref<T|undefined>, close: () => void) {
  const state = ref<SheetState>('compact')
  const dragHeight = ref<number>()
  const dragging = computed(()=>dragHeight.value!==undefined)
  // Older native WebViews may calculate viewport-relative dialog sizes against
  // the wrong layout viewport after the IME resizes. Measured CSS pixels from
  // the actual visible viewport provide an independent size on every snap.
  const viewportHeight = ref<number>()
  function measureViewport(){
    const viewport=dialog.value?.ownerDocument.defaultView
    if(!viewport)return
    const visible=viewport.visualViewport?.height
    const layout=viewport.innerHeight
    const height=visible&&layout?Math.min(visible,layout):visible||layout
    if(height&&height>0)viewportHeight.value=Math.floor(height)
  }
  watch(dialog,(element,_,onCleanup)=>{
    const window=element?.ownerDocument.defaultView
    if(!window)return
    measureViewport()
    window.addEventListener('resize',measureViewport)
    window.visualViewport?.addEventListener('resize',measureViewport)
    onCleanup(()=>{window.removeEventListener('resize',measureViewport);window.visualViewport?.removeEventListener('resize',measureViewport)})
  },{flush:'post'})
  const style = computed(()=>({
    ...(viewportHeight.value?{'--sheet-viewport-height':viewportHeight.value+'px'}:{}),
    ...(dragHeight.value!==undefined?{'--sheet-drag-height':dragHeight.value+'px'}:{}),
  }))
  let gesture:Gesture|undefined
  let suppressUntil=0
  function reset(){measureViewport();gesture=undefined;dragHeight.value=undefined;state.value='compact';suppressUntil=0;if(scrollContent())scrollContent()!.scrollTop=0}
  function scrollContent(){return dialog.value?.querySelector<HTMLElement>('.mobile-sheet-content')}
  function toggle(){if(dragging.value)return;measureViewport();state.value=state.value==='compact'?'expanded':'compact';if(state.value==='compact'&&scrollContent())scrollContent()!.scrollTop=0}
  function cancel(){if(state.value==='expanded'){state.value='compact';dragHeight.value=undefined;gesture=undefined;if(scrollContent())scrollContent()!.scrollTop=0}else close()}
  function start(x:number,y:number,fromGrip:boolean){
    const element=dialog.value
    if(!element?.isConnected || ('open' in element && !element.open))return
    const viewport=element.ownerDocument.defaultView
    measureViewport()
    const height=element.getBoundingClientRect().height
    gesture={x,y,time:Date.now(),height,maxHeight:viewportHeight.value||viewport?.innerHeight||height,active:false,fromGrip,ignore:false}
  }
  function move(x:number,y:number,prevent:()=>void){
    const g=gesture
    if(!g||g.ignore)return
    const dy=y-g.y,dx=x-g.x
    if(!g.active){
      if(Math.abs(dx)>START_THRESHOLD&&Math.abs(dx)>=Math.abs(dy)){g.ignore=true;return}
      if(Math.abs(dy)<START_THRESHOLD||Math.abs(dy)<=Math.abs(dx))return
      // In full-height mode, upward swipes and downward swipes while scrolled
      // remain ordinary content scroll. The grip always controls the sheet.
      if(!g.fromGrip&&state.value==='expanded'&&(dy<0||(scrollContent()?.scrollTop||0)>2)){g.ignore=true;return}
      g.active=true
    }
    prevent()
    dragHeight.value=Math.round(Math.max(140,Math.min(g.maxHeight-4,g.height-dy)))
  }
  function finish(y:number){const g=gesture;gesture=undefined;dragHeight.value=undefined;measureViewport()
    if(!g?.active||g.ignore)return
    suppressUntil=Date.now()+300
    const dy=y-g.y
    const target=resolveSheetSnap(state.value,dy,dy/Math.max(1,Date.now()-g.time))
    if(target==='dismiss')close()
    else{state.value=target;if(target==='compact'&&scrollContent())scrollContent()!.scrollTop=0}
  }
  function abort(){gesture=undefined;dragHeight.value=undefined}
  function captureClick(event:MouseEvent){if(Date.now()<suppressUntil){event.preventDefault();event.stopPropagation();suppressUntil=0}}
  function touchStart(event:TouchEvent){
    if(event.touches.length!==1){abort();return}
    const target=event.target as HTMLElement|null
    if(target?.closest('input,textarea,select,[contenteditable=true]'))return
    const point=event.touches[0]!
    start(point.clientX,point.clientY,Boolean(target?.closest('[data-sheet-grip],[data-sheet-drag-header]')))
  }
  function touchMove(event:TouchEvent){if(event.touches.length!==1){abort();return}const point=event.touches[0]!;move(point.clientX,point.clientY,()=>{if(event.cancelable)event.preventDefault()})}
  function touchEnd(event:TouchEvent){const point=event.changedTouches[0];if(point)finish(point.clientY);else abort()}
  function pointerStart(event:PointerEvent){
    if(event.pointerType==='touch'||event.button!==0)return
    start(event.clientX,event.clientY,true)
    ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
  }
  function pointerMove(event:PointerEvent){if(event.pointerType!=='touch')move(event.clientX,event.clientY,()=>event.preventDefault())}
  function pointerEnd(event:PointerEvent){if(event.pointerType!=='touch')finish(event.clientY)}
  return {state,dragging,style,reset,toggle,cancel,captureClick,touchStart,touchMove,touchEnd,abort,pointerStart,pointerMove,pointerEnd}
}
