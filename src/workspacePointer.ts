import { useLayoutEffect, useRef, type PointerEvent as ReactPointer } from 'react'

// Listen at window level as well as capturing the pointer. An interrupted gesture
// must leave both the saved layout and the next gesture intact.
export function useDrag<T>(resetKey: string) {
  const cancel = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => cancel.current?.(), [resetKey])
  return (
    e: ReactPointer<HTMLElement>,
    compute: (dx: number, dy: number) => T,
    preview: (next: T | null) => void,
    commit: (next: T) => void,
  ) => {
    if (!e.isPrimary || e.button !== 0 || cancel.current) return
    e.preventDefault()
    const { pointerId, clientX, clientY, currentTarget: el } = e
    const abort = new AbortController()
    const options = { capture: true, signal: abort.signal }
    let frame = 0,
      moved = false,
      value: T
    function update(ev: PointerEvent) {
      const dx = ev.clientX - clientX,
        dy = ev.clientY - clientY
      if (!moved && !dx && !dy) return
      moved = true
      value = compute(dx, dy)
    }
    function finish(save = false) {
      if (abort.signal.aborted) return
      abort.abort()
      cancel.current = null
      cancelAnimationFrame(frame)
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
      if (moved && save) commit(value)
      preview(null)
    }
    const rollback = () => finish()
    cancel.current = rollback
    try {
      el.setPointerCapture(pointerId)
    } catch {
      /* Window events cover capture failures. */
    }
    window.addEventListener(
      'pointermove',
      (ev) => {
        if (ev.pointerId !== pointerId) return
        if (!ev.buttons && ev.pointerType === 'mouse') return rollback()
        update(ev)
        if (moved && !frame)
          frame = requestAnimationFrame(() => {
            frame = 0
            preview(value)
          })
      },
      options,
    )
    window.addEventListener(
      'pointerup',
      (ev) => {
        if (ev.pointerId === pointerId) {
          update(ev)
          finish(true)
        }
      },
      options,
    )
    const lost = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) rollback()
    }
    el.addEventListener('lostpointercapture', lost, options)
    window.addEventListener('pointercancel', lost, options)
    window.addEventListener('blur', rollback, { signal: abort.signal })
    window.addEventListener('pagehide', rollback, options)
    window.addEventListener('resize', rollback, options)
    window.visualViewport?.addEventListener('resize', rollback, options)
    document.addEventListener('visibilitychange', rollback, options)
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault()
          ev.stopPropagation()
          rollback()
        }
      },
      options,
    )
  }
}
