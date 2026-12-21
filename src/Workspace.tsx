import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as Key,
  type PointerEvent as Pointer,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  ArrowLeftRight,
  Columns2,
  FileText,
  GripHorizontal,
  Maximize2,
  NotepadText,
  Plus,
  Undo2,
  Redo2,
  X,
  Search,
  ChevronUp,
  ChevronDown,
  BookOpenText,
  ListFilter,
  TextCursorInput,
} from 'lucide-react'
import { display } from './ChapterTools'
import { ensureChapter, isLoaded, local, chapterWords } from './library'
import { Dialog, Icon, errorText } from './ui'
import { stage, commitDraft, useDraftWords } from './draft'
import Manuscript, { type EditorAPI } from './Manuscript'
import { patchBook } from './WriterPanels'
import { KeyboardBar } from './MotionUI'
import type { Book, Chapter } from './types'
import type { Term } from './prose'
import {
  alter,
  clamp,
  defaultShape,
  fit,
  layoutKey,
  preferred,
  safeDesk,
  type Desk,
  type Shape,
  type WindowName,
} from './workspaceLayout'
import { useDrag } from './workspacePointer'
import './workspaceWindows.css'

function read<T>(key: string, fallback = '{}'): Partial<T> {
  try {
    const data = JSON.parse(local.read(key, fallback))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {
    /* Ignore invalid preferences from previous versions. */
  }
  return {}
}
export function useWorkspace(pid: string, bid: string, at: string, list: Chapter[]) {
  const key = 'desk3:' + pid + ':' + bid
  const load = () => safeDesk(read<Desk>(key))
  const [store, set] = useState(() => ({ key, state: load() }))
  const desk = store.key === key ? store.state : load()
  const positions = new Map(list.map((c, i) => [c.id, i]))
  const tabs = desk.tabs.filter((id) => positions.has(id))
  if (at && positions.has(at) && !tabs.includes(at)) tabs.push(at)
  const other =
    (desk.other !== at ? list[positions.get(desk.other) ?? -1] : undefined) ?? list.find((c) => c.id !== at)
  const state: Desk = { ...desk, tabs, mode: other ? desk.mode : '', other: other?.id || '' }
  // Closing the selected tab may also swap the two panes in the same React event.
  const latest = useRef(state)
  latest.current = state
  function change(patch: Partial<Desk>) {
    const next = { ...latest.current, ...patch }
    latest.current = next
    local.write(key, JSON.stringify(next))
    set({ key, state: next })
  }
  useLayoutEffect(() => {
    if (
      key !== store.key ||
      state.mode !== desk.mode ||
      state.other !== desk.other ||
      tabs.length !== desk.tabs.length ||
      tabs.some((id, i) => id !== desk.tabs[i])
    )
      change({})
  })
  return { state, change, other, positions }
}
export type DeskApi = ReturnType<typeof useWorkspace>

type TabsProps = { desk: DeskApi; list: Chapter[]; at: Chapter; to: (c: Chapter) => void; add: () => void }
export function ChapterTabs({ desk, list, at, to, add }: TabsProps) {
  const {
    state: { tabs },
    change,
    positions,
  } = desk
  const [manager, show] = useState(false)
  const [query, search] = useState('')
  const [offset, more] = useState(0)
  const current = useRef<HTMLButtonElement>(null)
  const selected = tabs.indexOf(at.id)
  const focus = useRef(false)
  const row = (id: string) => list[positions.get(id)!]
  const title = (id: string) => display(row(id), positions.get(id)!)
  useLayoutEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focus.current) {
      current.current?.focus({ preventScroll: true })
      focus.current = false
    }
    if (tabs.length < 2) show(false)
  }, [at.id, tabs.length, manager])
  if (tabs.length < 2) return null
  function activate(id: string, keyboard = false) {
    if (!row(id)) return
    focus.current = keyboard
    show(false)
    to(row(id))
  }
  function close(id: string) {
    const remaining = tabs.filter((k) => k !== id)
    if (!remaining.length) return
    if (id === at.id) activate(remaining[Math.max(0, selected - 1)], true)
    change({ tabs: remaining })
  }
  function handle(e: Key<HTMLButtonElement>, id: string) {
    const i = tabs.indexOf(id)
    const next =
      e.key === 'ArrowLeft'
        ? i - 1
        : e.key === 'ArrowRight'
          ? i + 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? tabs.length - 1
              : undefined
    if (e.key === 'Delete') {
      e.preventDefault()
      close(id)
    }
    if (next !== undefined) {
      e.preventDefault()
      e.stopPropagation()
      activate(tabs[(next + tabs.length) % tabs.length], true)
    }
  }
  // Keep the strip bounded even when hundreds of chapters have been opened.
  const begin = clamp(selected - 9, 0, Math.max(0, tabs.length - 19))
  const term = query.trim().toLocaleLowerCase()
  const results = manager
    ? tabs.filter(
        (id) =>
          !term ||
          [title(id), row(id).volume, String(positions.get(id)! + 1)].some((s) =>
            s.toLocaleLowerCase().includes(term),
          ),
      )
    : []
  const page = Math.max(0, Math.min(offset, Math.floor((results.length - 1) / 30) * 30))
  return (
    <>
      <div className="chapter-tabs" aria-label="已打开章节">
        <button
          className="ws-tab-list"
          aria-label="管理章节标签"
          title="查找或批量关闭标签"
          onClick={() => {
            search('')
            more(Math.floor(selected / 30) * 30)
            show(true)
          }}
        >
          <ListFilter size={15} />
          {tabs.length}
        </button>
        {begin > 0 && <Icon icon={ChevronUp} label="前一组标签" onClick={() => activate(tabs[begin - 1])} />}
        {tabs.slice(begin, begin + 19).map((id) => {
          const name = title(id)
          return (
            <div
              key={id}
              className={at.id === id ? 'selected' : ''}
              onAuxClick={(e) => {
                if (e.button === 1) close(id)
              }}
            >
              <button
                ref={id === at.id ? current : null}
                aria-current={id === at.id ? 'page' : undefined}
                onClick={() => activate(id)}
                title={name}
                onKeyDown={(e) => handle(e, id)}
              >
                <FileText size={13} />
                <span className="truncate">{name}</span>
              </button>
              <Icon icon={X} size={13} label={'关闭标签 ' + name} onClick={() => close(id)} />
            </div>
          )
        })}
        {begin + 19 < tabs.length && (
          <Icon icon={ChevronDown} label="后一组标签" onClick={() => activate(tabs[begin + 19])} />
        )}
        <Icon icon={Plus} size={15} label="添加章节标签" onClick={add} />
      </div>
      {manager && (
        <Dialog title="管理章节标签" close={() => show(false)}>
          <div className="ws-tab-dialog" onKeyDown={(e) => e.stopPropagation()}>
            <input
              aria-label="查找已打开章节"
              placeholder="输入章节名、章序或卷名"
              autoFocus
              value={query}
              onChange={(e) => {
                search(e.target.value)
                more(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && results[page]) {
                  e.preventDefault()
                  activate(results[page])
                }
              }}
            />
            <div className="ws-tab-rows" key={page}>
              {!results.length && <p className="hint">没有匹配的标签</p>}
              {results.slice(page, page + 30).map((id) => (
                <div className="line" key={id}>
                  <button
                    className="truncate grow"
                    aria-current={at.id === id ? 'page' : undefined}
                    onClick={() => activate(id)}
                  >
                    {row(id).volume} · {title(id)}
                  </button>
                  <Icon label={'关闭标签 ' + title(id)} icon={X} size={15} onClick={() => close(id)} />
                </div>
              ))}
            </div>
            <div className="line">
              {results.length > 30 && (
                <>
                  <button className="flat" disabled={!page} onClick={() => more(page - 30)}>
                    上一页
                  </button>
                  <small>
                    {1 + page / 30} / {Math.ceil(results.length / 30)}
                  </small>
                  <button
                    className="flat"
                    disabled={page + 30 >= results.length}
                    onClick={() => more(page + 30)}
                  >
                    下一页
                  </button>
                </>
              )}
              <span className="grow" />
              <button
                className="secondary"
                onClick={() => {
                  show(false)
                  change({ tabs: [at.id] })
                }}
              >
                关闭其他标签
              </button>
            </div>
            <small className="hint">关闭标签会保留章节。可用方向键切换，Delete 关闭当前标签。</small>
          </div>
        </Dialog>
      )}
    </>
  )
}

function viewport(): Shape {
  const v = window.visualViewport
  return { x: v?.offsetLeft ?? 0, y: v?.offsetTop ?? 0, w: v?.width ?? innerWidth, h: v?.height ?? innerHeight }
}

type FloatingProps = {
  id: WindowName
  scope: string
  title: ReactNode
  children: ReactNode
  close: () => void
  docked?: boolean
  basis?: number | null
  active: boolean
  raise: () => void
  edit: () => void
  onKey?: (e: Key<HTMLElement>) => void
}
function Floating({
  id,
  scope,
  title,
  children,
  close,
  docked,
  basis,
  active,
  raise,
  edit,
  onKey,
}: FloatingProps) {
  const [screen, resize] = useState(viewport)
  const [saved, save] = useState(() =>
    preferred(read<Shape>(scope, local.read('float:' + id, '{}')), defaultShape(id, screen)),
  )
  const [preview, show] = useState<Shape | null>(null)
  const drag = useDrag<Shape>(scope + String(docked))
  const text = id === 'note' ? '便签' : '副章'
  useLayoutEffect(() => {
    // Migrate the old global position once per book. Never write back a clipped size.
    local.write(scope, JSON.stringify(saved))
  }, [scope, saved])
  useLayoutEffect(() => {
    const abort = new AbortController()
    const measure = () => resize(viewport())
    window.addEventListener('resize', measure, { signal: abort.signal })
    window.visualViewport?.addEventListener('resize', measure, { signal: abort.signal })
    window.visualViewport?.addEventListener('scroll', measure, { signal: abort.signal })
    return () => abort.abort()
  }, [])
  const r = fit(preview ?? saved, screen)
  function start(e: Pointer<HTMLElement>, edge = '') {
    if (docked || (!edge && (e.target as Element).closest('button,input,select,textarea'))) return
    drag(e, (dx, dy) => alter(saved, screen, edge, dx, dy), show, save)
  }
  function keyboard(e: Key<HTMLElement>, resize = false) {
    if (docked || e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      edit()
      return
    }
    if (e.key === 'Home') {
      e.preventDefault()
      save(defaultShape(id, screen))
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    const n = e.altKey ? Math.max(screen.w, screen.h) : e.ctrlKey ? 1 : 12
    const dx = e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0
    const dy = e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0
    if (!resize && !e.shiftKey) return save(alter(saved, screen, '', dx, dy, 0))
    // A pinned side cannot be dragged out of the viewport. Resize from its opposite.
    const edge = (saved.bottom ? 'n' : 's') + (saved.right ? 'w' : 'e')
    save(alter(saved, screen, edge, saved.right ? -dx : dx, saved.bottom ? -dy : dy, 0))
  }
  const help = '方向键移动，Shift 加方向键缩放，Alt 加方向键贴边，Home 复位，Enter 编辑'
  return (
    <section
      aria-label={id === 'note' ? '悬浮便签' : docked ? '分栏章节' : '悬浮章节'}
      onPointerDownCapture={raise}
      onFocusCapture={raise}
      onKeyDown={onKey}
      className={
        'studio-window ' +
        id +
        (docked ? ' docked' : ' floating') +
        (active ? ' front' : '') +
        (preview ? ' ws-dragging' : '')
      }
      style={
        docked
          ? { flexBasis: basis != null ? basis + '%' : undefined }
          : { left: r.x, top: r.y, width: r.w, height: r.h }
      }
    >
      <header
        onPointerDown={(e) => start(e)}
        onDoubleClick={(e) => {
          if (!docked && !(e.target as Element).closest('button,select')) save(defaultShape(id, screen))
        }}
      >
        {!docked && (
          <span
            className="ws-mover"
            role="button"
            tabIndex={0}
            title={help}
            aria-label={'移动' + text}
            aria-description={help}
            onKeyDown={keyboard}
          >
            <GripHorizontal size={16} />
          </span>
        )}
        {title}
        <Icon icon={X} size={16} label={'关闭' + text} onClick={close} />
      </header>
      {children}
      {!docked &&
        ['n', 's', 'w', 'e', 'nw', 'sw', 'ne', 'se'].map((edge) =>
          edge === 'se' ? (
            <button
              key={edge}
              className="window-grip"
              aria-label={'调整' + text + '大小'}
              title="拖动或按方向键调整大小，Home 复位"
              onPointerDown={(e) => start(e, edge)}
              onKeyDown={(e) => keyboard(e, true)}
            />
          ) : (
            <span
              key={edge}
              className={'ws-edge ws-' + edge}
              aria-hidden
              onPointerDown={(e) => start(e, edge)}
            />
          ),
        )}
    </section>
  )
}

type Pane = 'main' | 'chapter' | 'note'
type WindowProps = {
  desk: DeskApi
  pid: string
  book: Book
  list: Chapter[]
  at: Chapter
  to: (c: Chapter) => void
  highlights: string[]
  shortcuts: () => void
  main: RefObject<EditorAPI | null>
  entries: Term[]
  openBank: (insert: (value: string) => void) => void
  matchTool: (e: KeyboardEvent) => string | undefined
}

function SecondaryCount({ chapter }: { chapter: Chapter }) {
  const words = useDraftWords(chapter.id)
  return <small>{(words ?? chapterWords(chapter)).toLocaleString()} 字</small>
}
function Notes({
  pid,
  book,
  field,
}: {
  pid: string
  book: Book
  field: RefObject<HTMLTextAreaElement | null>
}) {
  const key = layoutKey(pid, book.id, 'note-cursor')
  useLayoutEffect(() => {
    const el = field.current!
    const cursor = read<{ a: number; b: number; top: number; reverse: boolean }>(key)
    if (Number.isSafeInteger(cursor.a) && Number.isSafeInteger(cursor.b))
      el.setSelectionRange(cursor.a!, cursor.b!, cursor.reverse ? 'backward' : 'forward')
    if (Number.isFinite(cursor.top)) el.scrollTop = cursor.top!
    const persist = () =>
      local.write(
        key,
        JSON.stringify({
          a: el.selectionStart,
          b: el.selectionEnd,
          reverse: el.selectionDirection === 'backward',
          top: el.scrollTop,
        }),
      )
    el.addEventListener('blur', persist)
    window.addEventListener('pagehide', persist)
    return () => {
      persist()
      el.removeEventListener('blur', persist)
      window.removeEventListener('pagehide', persist)
    }
  }, [key, field])
  return (
    <textarea
      ref={field}
      aria-label="便签内容"
      placeholder="记下灵感、对白或待办事项…"
      value={book.notes || ''}
      onChange={(e) => patchBook(pid, book.id, { notes: e.target.value })}
    />
  )
}

export function ExtraWindows({
  desk,
  pid,
  book,
  list,
  at,
  to,
  highlights,
  shortcuts,
  main,
  entries,
  openBank,
  matchTool,
}: WindowProps) {
  const { state, change, other } = desk
  const [front, raise] = useState<WindowName>('chapter')
  const [wide, resize] = useState(innerWidth >= 920)
  const [error, warn] = useState('')
  const [attempt, retry] = useState(0)
  const [ratio, preview] = useState<number | null>(null)
  const [search, find] = useState(false)
  const [query, setQuery] = useState('')
  const editor = useRef<EditorAPI | null>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const intent = useRef<Pane | null>(null)
  const recent = useRef<Pane>('main')
  const prior = useRef({ id: at.id, mode: state.mode, other: other?.id, note: state.note })
  const frame = useRef(0)
  const docked = wide && state.mode === 'split'
  const loaded = !!other && isLoaded(other)
  const splitDrag = useDrag<number>(pid + book.id + String(docked))
  const active = !!(state.mode && other)

  function activate(pane: Pane) {
    commitDraft()
    const dest = pane === 'chapter' && !active ? 'main' : pane
    if (dest === 'note') {
      note.current?.focus({ preventScroll: true })
      return
    }
    const api = dest === 'main' ? main.current : editor.current
    if (api) {
      intent.current = null
      api.focus()
    } else intent.current = dest
  }
  function afterRender(pane: Pane) {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      if (document.querySelector('dialog[open]')) return
      activate(pane)
    })
  }
  useLayoutEffect(() => {
    const measure = () => resize(innerWidth >= 920)
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('resize', measure)
      cancelAnimationFrame(frame.current)
    }
  }, [])
  useLayoutEffect(() => {
    const last = prior.current
    prior.current = { id: at.id, mode: state.mode, other: other?.id, note: state.note }
    if (last.other !== other?.id || !state.mode) {
      find(false)
      setQuery('')
    }
    if (state.note && !last.note) afterRender('note')
    else if (last.note && !state.note) afterRender(recent.current)
    else if (last.mode && !state.mode) afterRender('main')
    else if (active && last.other === at.id && last.id === other?.id) afterRender('main')
    else if (active && (last.mode !== state.mode || last.other !== other?.id)) afterRender('chapter')
    else if (
      intent.current &&
      ((intent.current === 'chapter' && loaded) || (intent.current === 'main' && main.current))
    )
      afterRender(intent.current)
  }, [at.id, other?.id, state.mode, state.note, loaded, at.deferred])
  useEffect(() => {
    let ignore = false
    warn('')
    if (other && active && !loaded)
      void ensureChapter(pid, other.id).catch((e) => {
        if (!ignore) warn(errorText(e))
      })
    return () => {
      ignore = true
    }
  }, [pid, other?.id, loaded, active, attempt])
  useLayoutEffect(() => {
    if (!search) return
    input.current?.focus()
    input.current?.select()
  }, [search])

  function swap() {
    if (!other || !active) return
    commitDraft()
    to(other)
  }
  function otherTool(tool: string | undefined) {
    const api = editor.current
    if (!api) return
    if (tool === 'bank') {
      commitDraft()
      openBank((text) => {
        if (editor.current === api) api.insert(text)
      })
    } else if (tool === 'quickWords') {
      if (!document.activeElement?.closest('.secondary-writer .ProseMirror')) api.focus()
      // Allow a native arrow-key selection change to reach ProseMirror before
      // deciding which range an accepted completion will replace.
      requestAnimationFrame(() => {
        if (editor.current === api && document.activeElement?.closest('.secondary-writer .ProseMirror'))
          api.quickWords()
      })
    }
  }
  function showFind() {
    find(true)
    input.current?.focus()
    input.current?.select()
  }
  function subKey(e: Key<HTMLElement>) {
    if (e.nativeEvent.isComposing || e.defaultPrevented || e.keyCode === 229) return
    const cmd = e.ctrlKey || e.metaKey
    if (e.key === 'Escape' && search) {
      e.preventDefault()
      e.stopPropagation()
      find(false)
      editor.current?.focus()
      return
    }
    if (cmd && !e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      e.stopPropagation()
      showFind()
      return
    }
    if ((e.target as Element).closest('input,textarea,select')) return
    const tool = matchTool(e.nativeEvent)
    if (tool === 'bank' || tool === 'quickWords') {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) otherTool(tool)
    }
  }
  useEffect(() => {
    if (!active && !state.note) return
    const owner = (el: Element | null): Pane =>
      el?.closest('.studio-window.note') ? 'note' : el?.closest('.studio-window.chapter') ? 'chapter' : 'main'
    const remember = (ev: FocusEvent) => {
      const el = ev.target as HTMLElement
      if (!el.closest('.ProseMirror,.ws-search input,.page-title input')) return
      recent.current = owner(el)
      intent.current = null
    }
    function keyboard(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || document.querySelector('dialog[open]'))
        return
      if (e.key === 'F6' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const order: Pane[] = ['main']
        if (active) order.push('chapter')
        if (state.note) order.push('note')
        const i = order.indexOf(owner(document.activeElement))
        e.preventDefault()
        e.stopPropagation()
        activate(order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length])
      } else if (active && e.altKey && e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) swap()
      }
    }
    document.addEventListener('focusin', remember)
    window.addEventListener('keydown', keyboard, true)
    return () => {
      document.removeEventListener('focusin', remember)
      window.removeEventListener('keydown', keyboard, true)
    }
  })

  function width(e: Pointer<HTMLDivElement>) {
    const size = e.currentTarget.parentElement!.getBoundingClientRect().width
    splitDrag(
      e,
      (dx) => clamp(state.ratio - (dx * 100) / size, 32, 58),
      preview,
      (next) => change({ ratio: next }),
    )
  }
  function dividerKey(e: Key<HTMLDivElement>) {
    const step = e.shiftKey ? 5 : 1
    const n =
      e.key === 'ArrowLeft'
        ? state.ratio + step
        : e.key === 'ArrowRight'
          ? state.ratio - step
          : e.key === 'Home'
            ? 32
            : e.key === 'End'
              ? 58
              : e.key === 'Enter'
                ? 45
                : undefined
    if (n === undefined) return
    e.preventDefault()
    e.stopPropagation()
    change({ ratio: clamp(n, 32, 58) })
  }
  const needle = search ? query : ''
  const matches =
    needle && other && loaded
      ? (editor.current?.read() ?? other.text).toLocaleLowerCase().split(needle.toLocaleLowerCase()).length - 1
      : 0
  return (
    <>
      {docked && (
        <div
          className="pair-width"
          tabIndex={0}
          role="separator"
          aria-orientation="vertical"
          aria-label="调整双栏宽度"
          aria-valuemin={32}
          aria-valuemax={58}
          aria-valuenow={Math.round(ratio ?? state.ratio)}
          title="拖动或按左右方向键调整宽度，双击复位"
          onPointerDown={width}
          onDoubleClick={() => change({ ratio: 45 })}
          onKeyDown={dividerKey}
        />
      )}
      {other && active && (
        <Floating
          key="chapter"
          id="chapter"
          scope={layoutKey(pid, book.id, 'chapter')}
          docked={docked}
          active={front === 'chapter'}
          raise={() => raise('chapter')}
          edit={() => activate('chapter')}
          close={() => {
            commitDraft()
            change({ mode: '' })
          }}
          onKey={subKey}
          basis={docked ? ratio : null}
          title={
            <>
              <select
                value={other.id}
                aria-label="副章"
                onChange={(e) => {
                  commitDraft()
                  change({ other: e.target.value })
                }}
              >
                {list.map((c, i) =>
                  c.id === at.id ? null : (
                    <option key={c.id} value={c.id}>
                      {display(c, i)}
                    </option>
                  ),
                )}
              </select>
              <Icon
                label="交换两章"
                title="交换两章 · Alt + Shift + →"
                icon={ArrowLeftRight}
                size={16}
                onClick={swap}
              />
              {wide && (
                <Icon
                  icon={docked ? Maximize2 : Columns2}
                  size={15}
                  label={docked ? '转为悬浮' : '停靠为双栏'}
                  onClick={() => change({ mode: docked ? 'float' : 'split' })}
                />
              )}
            </>
          }
        >
          <div className="writer secondary-writer">
            {loaded && (
              <div className="ws-tools">
                <Icon
                  label="副章撤销"
                  icon={Undo2}
                  size={15}
                  onClick={() => {
                    editor.current?.undo()
                    editor.current?.focus()
                  }}
                />
                <Icon
                  label="副章重做"
                  icon={Redo2}
                  size={15}
                  onClick={() => {
                    editor.current?.redo()
                    editor.current?.focus()
                  }}
                />
                <Icon
                  label="查找副章"
                  icon={Search}
                  active={search}
                  size={15}
                  onClick={() => {
                    if (search) {
                      find(false)
                      editor.current?.focus()
                    } else showFind()
                  }}
                />
                <Icon
                  label="副章快捷词"
                  icon={TextCursorInput}
                  size={16}
                  onClick={() => otherTool('quickWords')}
                />
                <Icon label="副章词库" icon={BookOpenText} size={16} onClick={() => otherTool('bank')} />
                <span className="grow" />
                <SecondaryCount chapter={other} />
              </div>
            )}
            {search && loaded && (
              <div className="ws-search">
                <input
                  ref={input}
                  aria-label="查找副章正文"
                  placeholder="查找副章"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      editor.current?.find(query, e.shiftKey)
                    }
                  }}
                />
                <small aria-live="polite">{needle ? matches + ' 处' : ''}</small>
                <Icon
                  label="副章上一处"
                  icon={ChevronUp}
                  size={15}
                  disabled={!matches}
                  onClick={() => editor.current?.find(query, true)}
                />
                <Icon
                  label="副章下一处"
                  icon={ChevronDown}
                  size={15}
                  disabled={!matches}
                  onClick={() => editor.current?.find(query)}
                />
                <Icon
                  label="关闭副章查找"
                  icon={X}
                  size={15}
                  onClick={() => {
                    find(false)
                    editor.current?.focus()
                  }}
                />
              </div>
            )}
            <div className="paper-scroll">
              {loaded ? (
                <div className="page">
                  <h2>{display(other, desk.positions.get(other.id)!)}</h2>
                  <Manuscript
                    key={pid + other.id}
                    projectId={pid}
                    chapter={other}
                    entries={entries}
                    onChange={(text, delta, change) => stage(pid, other.id, text, delta, change)}
                    onSelection={() => {}}
                    onReady={(v) => {
                      editor.current = v
                    }}
                    search={needle}
                    highlights={highlights}
                  />
                </div>
              ) : (
                <div className="ws-loading" role="status">
                  {error || '读取章节…'}
                  {error && (
                    <button className="flat" onClick={() => retry((n) => n + 1)}>
                      重新读取
                    </button>
                  )}
                </div>
              )}
            </div>
            <KeyboardBar editor={editor} settings={shortcuts} />
          </div>
        </Floating>
      )}
      {state.note && (
        <Floating
          key="note"
          id="note"
          scope={layoutKey(pid, book.id, 'note')}
          active={front === 'note'}
          raise={() => raise('note')}
          close={() => change({ note: false })}
          edit={() => activate('note')}
          title={
            <>
              <NotepadText size={16} />
              <strong className="grow">作品便签</strong>
            </>
          }
        >
          <Notes pid={pid} book={book} field={note} />
        </Floating>
      )}
    </>
  )
}
