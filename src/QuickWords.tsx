import { useEffect, useLayoutEffect, useImperativeHandle, useId, useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { Search, UserRound, MapPin, Bookmark, CornerDownLeft, X } from 'lucide-react'
import { closeHistory } from 'prosemirror-history'
import type { EditorView } from 'prosemirror-view'
import type { EditorState } from 'prosemirror-state'
import type { Term } from './prose'
import { prefixCandidates, filterTerms } from './quickTerms'
import { getMotion } from './motion'
import './quickWords.css'

type Picker = {
  manual: boolean
  view: EditorView
  state: EditorState
  completions: ReturnType<typeof prefixCandidates>
  prefix: string
  entries: Term[]
}
export type WordMenuAPI = {
  open: (view: EditorView, manual: boolean) => void
  cancel: () => void
}
export function QuickWords({ ref, entries }: { ref: Ref<WordMenuAPI>; entries: Term[] }) {
  const [pane, show] = useState<Picker | null>(null)
  const [query, write] = useState('')
  const [index, point] = useState(0)
  const box = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const last = useRef<Picker | null>(null)
  function close(refocus = false) {
    const prev = last.current
    if (!prev) return
    last.current = null
    show(null)
    if (refocus && prev.view.dom.isConnected) prev.view.focus()
  }
  useImperativeHandle(
    ref,
    () => ({
      cancel() {
        close()
      },
      open(view, manual) {
        if (view.composing || !view.dom.isConnected) return
        if (!manual && (!getMotion().suggestions || !view.hasFocus() || !view.state.selection.empty)) return
        const state = view.state
        const { empty, $head } = state.selection
        const tail = empty
          ? $head.parent.textBetween(Math.max(0, $head.parentOffset - 38), $head.parentOffset)
          : ''
        const completions = prefixCandidates(entries, tail, manual)
        if (!manual && !completions.length) return
        const prefix = completions.length ? tail.slice(completions[0].start) : ''
        const current = { manual, view, state, completions, prefix, entries }
        last.current = current
        point(0)
        write('')
        show(current)
      },
    }),
    [entries],
  )
  const rows = pane
    ? !query && pane.completions.length
      ? pane.completions.map((x) => x.term)
      : filterTerms(pane.entries, query)
    : []
  const active = Math.min(index, Math.max(0, rows.length - 1))
  function accept(term: Term) {
    if (!pane || pane !== last.current) return
    const { view, state, prefix } = pane
    const { selection } = state
    if (
      view.composing ||
      !view.dom.isConnected ||
      state.doc !== view.state.doc ||
      !selection.eq(view.state.selection) ||
      !entries.includes(term)
    ) {
      close()
      return
    }
    // Only complete a prefix if it is still present and belongs to the chosen name.
    const replace =
      prefix && term.name.normalize('NFC').toLowerCase().startsWith(prefix.normalize('NFC').toLowerCase())
    const start = selection.from - (replace ? prefix.length : 0)
    close()
    const tr = closeHistory(view.state.tr).insertText(term.name, start, selection.to)
    view.dispatch(tr.setMeta('oc-word', true).scrollIntoView())
    view.dispatch(closeHistory(view.state.tr))
    view.focus()
  }
  useLayoutEffect(() => {
    if (!pane || !box.current) return
    const { view, manual } = pane
    const el = box.current
    const scroller = view.dom.closest('.paper-scroll')
    let frame = 0
    function place() {
      frame = 0
      if (!view.dom.isConnected || last.current !== pane) return
      const r = view.coordsAtPos(view.state.selection.head)
      const rect = scroller?.getBoundingClientRect()
      const vp = window.visualViewport
      const left = vp?.offsetLeft ?? 0
      const top = vp?.offsetTop ?? 0
      const w = vp?.width ?? innerWidth
      const h = vp?.height ?? innerHeight
      const width = Math.min(manual ? 322 : 266, w - 20)
      const ceiling = Math.max(top + 6, rect?.top ?? top)
      const floor = Math.min(top + h - 6, rect?.bottom ?? top + h)
      const below = floor - r.bottom - 8
      const above = r.top - ceiling - 8
      const flip = below < Math.min(226, el.scrollHeight) && above > below
      const available = Math.max(above, below)
      if (!manual && (available < 52 || r.bottom < ceiling || r.top > floor)) {
        close()
        return
      }
      const detached = manual && (available < 118 || r.bottom < ceiling || r.top > floor)
      el.style.width = width + 'px'
      el.style.maxHeight =
        Math.min(manual ? 330 : 205, detached ? h - 16 : Math.max(48, flip ? above : below)) + 'px'
      const height = el.offsetHeight
      const y = detached ? top + (h - height) / 2 : flip ? r.top - height - 8 : r.bottom + 8
      el.style.left = Math.max(left + 8, Math.min(r.left - 10, left + w - width - 8)) + 'px'
      el.style.top = Math.max(top + 6, Math.min(y, top + h - height - 6)) + 'px'
      el.style.visibility = 'visible'
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(place)
    }
    function away(ev: Event) {
      if (ev.target instanceof Node && !el.contains(ev.target)) close()
    }
    function escape(ev: KeyboardEvent) {
      if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) {
        ev.preventDefault()
        ev.stopPropagation()
        close(manual)
      }
    }
    function scroll() {
      if (manual) schedule()
      else close()
    }
    place()
    if (manual) field.current?.focus({ preventScroll: true })
    const ctl = new AbortController()
    const opts = { signal: ctl.signal }
    document.addEventListener('pointerdown', away, { ...opts, capture: true })
    document.addEventListener('keydown', escape, { ...opts, capture: true })
    document.addEventListener('focusin', away, opts)
    window.addEventListener('blur', () => close(), opts)
    scroller?.addEventListener('scroll', scroll, opts)
    window.addEventListener('resize', schedule, opts)
    window.visualViewport?.addEventListener('resize', schedule, opts)
    window.visualViewport?.addEventListener('scroll', schedule, opts)
    const resize = new ResizeObserver(schedule)
    resize.observe(el)
    return () => {
      ctl.abort()
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [pane])
  useEffect(() => {
    if (pane && pane.entries !== entries) close()
  }, [entries, pane])
  useEffect(() => {
    if (pane?.manual) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, pane])
  if (!pane) return null
  const { manual, state } = pane
  return createPortal(
    <section
      className={'quick-words' + (manual ? ' manual' : ' suggestion')}
      ref={box}
      aria-label={manual ? '行内选词' : '专名候选'}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {manual && (
        <div className="qw-field">
          <Search size={15} />
          <input
            value={query}
            ref={field}
            aria-label="搜索专名"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={menuId}
            aria-activedescendant={rows.length ? menuId + '-' + active : undefined}
            placeholder={pane.prefix ? '补全「' + pane.prefix + '」或搜索其他词' : '人物、地点或专名'}
            autoComplete="off"
            onChange={(e) => {
              write(e.target.value)
              point(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229 || !rows.length) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                point((active + rows.length + (e.key === 'ArrowUp' ? -1 : 1)) % rows.length)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (!e.repeat) accept(rows[active])
              }
            }}
          />
          <button aria-label="关闭行内选词" onClick={() => close(true)}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className="qw-choices" role="listbox" id={menuId} ref={list} aria-label="可插入的专名">
        {rows.map((t, n) => {
          const Icon = t.profile === 'person' ? UserRound : t.profile === 'place' ? MapPin : Bookmark
          return (
            <button
              role="option"
              key={t.name}
              tabIndex={-1}
              aria-selected={manual && active === n}
              id={menuId + '-' + n}
              title={t.description || t.kind}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => accept(t)}
            >
              <Icon size={15} />
              <b>{t.name}</b>
              <small>{t.kind}</small>
              {manual && active === n ? <CornerDownLeft size={14} /> : null}
            </button>
          )
        })}
        {!rows.length && <p>{entries.length ? '没有匹配的词条' : '先在快捷词库添加专名'}</p>}
      </div>
      {manual && !!rows.length && (
        <footer>
          <span>{!state.selection.empty ? '替换选文' : pane.prefix && !query ? '补全专名' : '插入专名'}</span>
          <span className="qw-hint">{rows[active].description || '↑ ↓ 选择　回车确认'}</span>
        </footer>
      )}
    </section>,
    document.body,
  )
}
