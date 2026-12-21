import type { EditorView } from 'prosemirror-view'
import type { Transaction } from 'prosemirror-state'
import { caretDistance, curves, getMotion, spring, strength, subscribeMotion } from './motion'

import { recentPace, type InputPace } from './editorInput.ts'

let nextScope = 0
type Point = { x: number; y: number; h: number }
const translate = (x: number, y: number, sx = 1, sy = 1) =>
  'translate3d(' + x + 'px,' + y + 'px,0) scale(' + sx + ',' + sy + ')'

// The caret, flash and focus treatment live outside of contenteditable.
// Composition never reads layout or replaces the native caret.
export function attachWritingMotion(view: EditorView, scroll: HTMLElement | null) {
  const editor = view.dom
  const host = editor.parentElement!
  const writer = editor.closest<HTMLElement>('.writer')!
  const app = editor.closest<HTMLElement>('.app')!
  const scope = 'ocm' + ++nextScope
  host.dataset.ocMotion = scope
  const selector = '[data-oc-motion="' + scope + '"] > .ProseMirror > p:nth-child('
  const tools = writer.querySelector<HTMLElement>('.selection-tools')
  const coarse = matchMedia('(pointer: coarse)')
  const layer = document.createElement('div')
  layer.className = 'wm-layer'
  layer.setAttribute('aria-hidden', 'true')
  const caret = document.createElement('span'),
    flash = document.createElement('span')
  caret.className = 'wm-caret'
  flash.className = 'wm-ink'
  const focusSheet = document.createElement('style')
  layer.append(caret, flash, focusSheet)
  host.append(layer)
  const clean: (() => void)[] = []
  const listen = (
    el: EventTarget | null | undefined,
    key: string,
    fn: EventListener,
    opt?: AddEventListenerOptions,
  ) => {
    if (!el) return
    el.addEventListener(key, fn, opt)
    clean.push(() => el.removeEventListener(key, fn, opt))
  }
  let frame = 0,
    idle = 0,
    dimTimer = 0,
    streak = 0,
    lastInput = 0,
    speed = 125
  let composing = false,
    pressed = false,
    gone = false,
    edit = 0,
    follow = false,
    first = true,
    focusLine = -1
  let last: Point | undefined, painted: Point | undefined, feedback: Animation | undefined
  let caretFrame = 0
  let immediate = false
  function pace(mode: InputPace) {
    if (writer.dataset.pace !== mode) writer.dataset.pace = mode
  }
  pace('normal')
  // The second pane must never clear feedback owned by the active editor.
  function flag(name: 'input-priority' | 'writing-quiet', value: boolean) {
    const key = name === 'input-priority' ? 'ocPriority' : 'ocQuiet'
    if (value) {
      if (app.dataset[key] !== scope) app.dataset[key] = scope
      if (!app.classList.contains(name)) app.classList.add(name)
    } else if (app.dataset[key] === scope) {
      delete app.dataset[key]
      app.classList.remove(name)
    }
  }
  function prioritizeInput(active: boolean) {
    if (active === immediate) return
    immediate = active
    flag('input-priority', active)
    if (active) {
      feedback?.cancel()
      if (last) {
        cancelAnimationFrame(caretFrame)
        caretFrame = 0
        painted = last
        caret.style.transform = translate(last.x, last.y)
      }
    }
  }
  // A fast CPU can still miss presentation deadlines. Watch the browser's
  // own asynchronous input measurements and shed visual work for this burst.
  let timing: PerformanceObserver | undefined
  if (
    typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes?.includes('event')
  ) {
    let previous = -Infinity
    timing = new PerformanceObserver((list) => {
      if (
        gone ||
        composing ||
        view.composing ||
        immediate ||
        !view.hasFocus() ||
        performance.now() - lastInput > 550
      )
        return
      for (const entry of list.getEntries()) {
        if (entry.name !== 'beforeinput' || entry.duration < 32) continue
        if (entry.startTime - previous < 550) {
          prioritizeInput(true)
          break
        }
        previous = entry.startTime
      }
    })
    timing.observe({ type: 'event', durationThreshold: 32 } as PerformanceObserverInit)
  }
  let previousScrollAt = 0,
    nativeReturn = 0,
    resizeFrame = 0
  const glide = spring(
    (y) => {
      if (scroll) scroll.scrollTop = y
    },
    0,
    32,
    0.96,
  )

  function queue() {
    if (!gone && !frame && !composing) frame = requestAnimationFrame(render)
  }
  function hide() {
    host.classList.remove('custom-caret')
    caret.hidden = true
    cancelAnimationFrame(caretFrame)
    caretFrame = 0
    painted = undefined
    last = undefined
  }
  // In a long chapter, a changed stylesheet or a selector keyed by pace can
  // invalidate thousands of paragraphs. Paint only the arriving and leaving
  // lines. Animations do not touch the DOM observed by ProseMirror.
  let tint: Animation | undefined, leaving: Animation | undefined, tinted: Element | undefined
  function clearFocus() {
    if (focusLine < 0) return
    focusLine = -1
    tint?.cancel()
    leaving?.cancel()
    tint = leaving = tinted = undefined
    if (focusSheet.firstChild) focusSheet.textContent = ''
    host.classList.remove('wm-focus', 'wm-soft')
  }
  function undim() {
    clearTimeout(dimTimer)
    flag('writing-quiet', false)
    streak = 0
  }
  function showTools(visible: boolean) {
    if (tools && tools.hidden === visible) tools.hidden = !visible
  }
  function reset() {
    clearTimeout(idle)
    prioritizeInput(false)
    hide()
    showTools(false)
    clearFocus()
    undim()
    writer.classList.remove('wm-writing')
    glide.stop()
    follow = false
    edit = 0
    feedback?.cancel()
  }
  function cancelFollow() {
    previousScrollAt = performance.now()
    glide.stop()
    follow = false
  }
  function active() {
    return !composing && !view.composing && view.hasFocus() && !document.hidden
  }
  function updateFocus() {
    const n = view.state.selection.$head.index(0) + 1
    if (!getMotion().focus && host.classList.contains('oc-large') && typeof editor.animate === 'function') {
      if (focusLine === n && tinted?.isConnected) return
      const line = editor.children[n - 1]
      if (!line) return
      if (!tinted && focusLine >= 0) clearFocus()
      focusLine = n
      leaving?.cancel()
      leaving = tint
      const ms = strength() && !immediate ? 125 : 0
      if (leaving && ms && tinted?.isConnected && leaving.effect?.getTiming().duration) {
        const departing = leaving
        departing.onfinish = () => departing.cancel()
        leaving.reverse()
      } else leaving?.cancel()
      tinted = line
      tint = line.animate(
        [
          { backgroundColor: 'transparent' },
          { backgroundColor: 'color-mix(in srgb, var(--accent) 4%, transparent)' },
        ],
        { duration: ms, easing: curves.ease, fill: 'forwards' },
      )
      return
    }
    if (tinted) clearFocus()
    if (focusLine === n) return
    focusLine = n
    if (!getMotion().focus) {
      host.classList.add('wm-soft')
      focusSheet.textContent = selector + n + '){background-color:var(--oc-current);color:var(--ink)}'
      return
    }
    host.classList.add('wm-focus')
    focusSheet.textContent = [-2, -1, 0, 1, 2]
      .filter((i) => n + i > 0)
      .map((i) => selector + (n + i) + '){opacity:' + [1, 0.79, 0.62][Math.abs(i)] + '}')
      .join('')
  }
  function selectedTools() {
    if (!tools || !getMotion().floating || !scroll || pressed || scroll.clientHeight < 95)
      return showTools(false)
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount || sel.isCollapsed || !editor.contains(sel.focusNode)) return showTools(false)
    const box = scroll.getBoundingClientRect(),
      parent = writer.getBoundingClientRect()
    const range = sel.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    if (!rect.height || rect.bottom < box.top || rect.top > box.bottom) return showTools(false)
    showTools(true)
    const width = tools.offsetWidth || 180
    const height = tools.offsetHeight || 36
    const min = box.top - parent.top + 5,
      max = box.bottom - parent.top - height - 8
    const x = Math.max(
      7,
      Math.min(parent.width - width - 7, rect.left - parent.left + rect.width * 0.5 - width / 2),
    )
    let y = rect.top - parent.top - height - 10
    if (y < min) y = Math.min(max, rect.bottom - parent.top + 8)
    tools.style.transform = translate(Math.round(x), Math.round(Math.max(min, y)))
  }
  function paintCaret(p: Point, level: number, intent: number) {
    if (!level || !getMotion().smooth || coarse.matches) {
      if (last || !caret.hidden) hide()
      return
    }

    if (last && p.x === last.x && p.y === last.y && p.h === last.h && !first) return
    const from = painted
    cancelAnimationFrame(caretFrame)
    caretFrame = 0
    if (!last || last.h !== p.h) caret.style.height = p.h + 'px'
    if (from && !first && !immediate) {
      const dx = from.x - p.x,
        dy = from.y - p.y
      const nearLine = Math.abs(dy) < p.h * 6
      if (nearLine) {
        // Only one interpolation at a time. Retarget from the last visible point
        // without a style read, a compositor roundtrip or an animation per key.
        const wrap = Math.abs(dx) >= p.h * 4
        const ax = wrap ? Math.sign(dx) * 3 * level : dx
        const ay = wrap ? Math.sign(dy) * Math.min(Math.abs(dy), 10) * level : dy
        const stretch = wrap ? 0 : Math.min(0.48, Math.abs(dx) / 42) * level
        const sy = level * (wrap ? -0.14 : intent < 0 ? -0.09 : 0.045)
        const start = intent ? lastInput : performance.now()
        const pace = speed
        function advance() {
          caretFrame = 0
          const remain = caretDistance(
            pace,
            (performance.now() - start) * (intent < 0 ? 1.6 : pace < 95 ? 1.22 : 1),
          )
          const x = p.x + ax * remain,
            y = p.y + ay * remain
          painted = { x, y, h: p.h }
          caret.style.transform = translate(x, y, 1 + stretch * remain, 1 + sy * remain)
          if (remain > 0) caretFrame = requestAnimationFrame(advance)
        }
        advance()
      }
      if (intent && speed >= 70 && getMotion().appear && nearLine) {
        const width = Math.max(2, Math.min(Math.abs(dx) || p.h * 0.6, p.h * 1.4))
        const x = intent < 0 ? p.x : p.x - width
        flash.style.transform = translate(x, p.y)
        flash.style.height = p.h + 'px'
        flash.style.width = width + 'px'
        flash.style.background = intent < 0 ? 'var(--accent)' : 'var(--paper)'
        feedback?.cancel()
        feedback = flash.animate([{ opacity: (intent < 0 ? 0.12 : 0.22) * level }, { opacity: 0 }], {
          duration: Math.min(110, 58 + speed * 0.22),
          easing: curves.ease,
        })
      }
    }
    if (!caretFrame) {
      painted = p
      caret.style.transform = translate(p.x, p.y)
    }
    first = false
    last = p
    caret.hidden = false
    if (!host.classList.contains('custom-caret')) host.classList.add('custom-caret')
  }
  function track(rect: { top: number; bottom: number }) {
    if (!scroll || !follow || pressed) return
    follow = false
    const m = getMotion()
    const bounds = scroll.getBoundingClientRect(),
      mid = (rect.top + rect.bottom) / 2
    const extent = scroll.clientHeight
    const offset = mid - bounds.top
    const margin = Math.min(
      extent * 0.45,
      Math.max(
        (rect.bottom - rect.top) * (speed < 95 ? 2.6 : 1.75) + 7,
        Math.min(speed < 95 ? 196 : 160, extent * 0.27),
      ),
    )
    const outside = rect.top < bounds.top || rect.bottom > bounds.bottom
    if (!outside && !m.typewriter && performance.now() - previousScrollAt < 280) return
    let shift = 0
    if (m.typewriter) shift = offset - extent * 0.46
    else if (offset > extent - margin) shift = offset - extent + margin
    else if (offset < margin) shift = offset - margin
    if (Math.abs(shift) < 1.5) {
      if (glide.active) glide.stop()
      return
    }
    const current = scroll.scrollTop
    const dest = Math.max(0, Math.min(scroll.scrollHeight - extent, current + shift))
    if (Math.abs(dest - current) < 1) return
    if (outside || !strength() || Math.abs(shift) > extent * 0.85 || (!m.magnet && !m.typewriter)) {
      glide.jump(dest)
      return
    }
    if (!glide.active) glide.jump(current)
    glide.to(dest)
  }
  function render() {
    frame = 0
    if (gone) return
    if (!active()) {
      reset()
      return
    }
    const { selection } = view.state
    if (!selection.empty) {
      hide()
      clearFocus()
      undim()
      if (follow) {
        const r = view.coordsAtPos(selection.head)
        track(r)
      }
      selectedTools()
      return
    }
    showTools(false)
    const current = getMotion(),
      level = strength()
    const change = edit
    edit = 0
    if (!follow && (!level || !current.smooth || coarse.matches)) {
      hide()
      updateFocus()
      return
    }
    try {
      const rect = view.coordsAtPos(selection.head)
      if (!level || !current.smooth || coarse.matches) {
        track(rect)
        hide()
        updateFocus()
        return
      }
      const base = host.getBoundingClientRect()
      const h = Math.max(
        10,
        Math.min(rect.bottom - rect.top, parseFloat(getComputedStyle(editor).fontSize) * 1.2),
      )
      const px = (n: number) => Math.round(n * devicePixelRatio) / devicePixelRatio
      const point = {
        x: px(rect.left - base.left),
        y: px((rect.top + rect.bottom - h) / 2 - base.top),
        h: px(h),
      }
      track(rect)
      paintCaret(point, level, change)
      updateFocus()
    } catch {
      hide()
    }
  }
  function note(repeatDelete: boolean) {
    const now = performance.now(),
      gap = now - lastInput
    lastInput = now
    streak = gap < 560 ? streak + 1 : 1
    speed = streak === 1 ? 240 : streak === 2 ? gap : 0.47 * speed + 0.53 * gap
    const mode = recentPace(speed)
    pace(mode)
    if (!repeatDelete && immediate && speed > 105) prioritizeInput(false)
    // At sustained repeat rates above the shortest glide even a perfect
    // animation would trail the next edit. Keep the caret on the newest glyph.
    if (repeatDelete || (mode === 'rapid' && streak >= 3)) prioritizeInput(true)
    if (!writer.classList.contains('wm-writing')) writer.classList.add('wm-writing')
    clearTimeout(idle)
    idle = window.setTimeout(() => {
      writer.classList.remove('wm-writing')
      if (!composing && !view.composing) pace('slow')
      prioritizeInput(false)
    }, 550)
    if (streak >= 4 && strength() && getMotion().fade) {
      flag('writing-quiet', true)
      clearTimeout(dimTimer)
      dimTimer = window.setTimeout(undim, 1200)
    }
  }
  function takeFocus() {
    if (!composing) pace('normal')
    first = true
    if (!writer.classList.contains('wm-writing')) writer.classList.add('wm-writing')
    clearTimeout(idle)
    idle = window.setTimeout(() => writer.classList.remove('wm-writing'), 620)
    queue()
  }
  function compositionStart() {
    composing = true
    pace('ime')
    prioritizeInput(false)
    streak = 0
    clearTimeout(nativeReturn)
    cancelAnimationFrame(frame)
    frame = 0
    glide.stop()
    hide()
    showTools(false)
    feedback?.cancel()
  }
  function compositionEnd() {
    clearTimeout(nativeReturn)
    nativeReturn = window.setTimeout(() => {
      composing = false
      pace('normal')
      if (!view.composing && !gone) {
        first = true
        follow = true
        queue()
      }
    }, 28)
  }
  function movePointer() {
    if (streak || app.dataset.ocQuiet === scope) undim()
  }
  function resize() {
    cancelAnimationFrame(resizeFrame)
    resizeFrame = requestAnimationFrame(() => {
      if (!gone && active()) {
        first = true
        follow = true
        queue()
      }
    })
  }
  listen(editor, 'focus', takeFocus)
  listen(editor, 'blur', reset)
  listen(editor, 'compositionstart', compositionStart, { capture: true })
  listen(editor, 'compositionend', compositionEnd)
  listen(editor, 'pointerdown', () => {
    pressed = true
    first = true
    glide.stop()
    follow = false
    showTools(false)
  })
  listen(window, 'pointerup', () => {
    if (pressed) {
      pressed = false
      queue()
    }
  })
  listen(window, 'pointercancel', () => {
    if (!pressed) return
    pressed = false
    queue()
  })
  listen(window, 'pointermove', movePointer, { passive: true })
  listen(window, 'pointerdown', movePointer, { passive: true })
  listen(document, 'visibilitychange', () => {
    if (document.hidden) reset()
    else queue()
  })
  listen(scroll, 'wheel', cancelFollow, { passive: true })
  listen(scroll, 'touchmove', cancelFollow, { passive: true })
  listen(
    scroll,
    'scroll',
    () => {
      if (!view.state.selection.empty) queue()
    },
    { passive: true },
  )
  listen(window.visualViewport, 'resize', resize)
  listen(window, 'resize', resize)
  const observer = new ResizeObserver(() => {
    if (!gone && !composing) {
      first = true
      if (active() && innerHeight < 500) follow = true
      queue()
    }
  })
  if (scroll) observer.observe(scroll)
  const unsub = subscribeMotion(() => {
    reset()
    first = true
    queue()
  })
  hide()
  queue()
  return {
    cancelFollow,
    refresh() {
      first = true
      queue()
    },
    handleScroll() {
      if (!active() || pressed) return false
      const m = getMotion()
      if (m.typewriter || (m.magnet && strength() > 0)) {
        follow = true
        queue()
        return true
      }
      return false
    },
    update(tr: Transaction) {
      if (gone || (!tr.docChanged && !tr.selectionSet)) return
      if (composing || view.composing) return
      if (tr.docChanged && view.hasFocus() && !tr.getMeta('oc-rewrite')) {
        edit = tr.doc.content.size - tr.before.content.size
        note(!!tr.getMeta('oc-repeat-delete'))
        follow = true
      }
      queue()
    },
    destroy() {
      gone = true
      reset()
      unsub()
      observer.disconnect()
      timing?.disconnect()
      clearTimeout(idle)
      clearTimeout(nativeReturn)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(resizeFrame)
      clean.forEach((fn) => fn())
      delete writer.dataset.pace
      delete host.dataset.ocMotion
      layer.remove()
    },
  }
}
