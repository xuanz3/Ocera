import { Initial } from './Initial'
import { AccountEntry } from './AccountEntry'
import { Brand } from './Brand'
import { t as uiText } from './i18n'
import { BoardLinks, type BoardTarget } from './BoardLinks'
import { ChapterView } from './ChapterView'
import {
  MotionSettings,
  Drawer,
  RailIndicator,
  SelectionBar,
  KeyboardBar,
  Saving,
  WordStatus,
  useTransitions,
  useViewport,
} from './MotionUI'
import { commitDraft, stage } from './draft'
import { useMemo, lazy, Suspense } from 'react'
import type { Range } from './storyboard'
import { dictionary } from './prose'
import { WordBank, Polish, Reader, TermPreview, patchBook } from './WriterPanels'
import { ChapterTabs, ExtraWindows, useWorkspace } from './Workspace'
import { useTools, AllTools, Favorites } from './Tools'
import { Pace, StudioStats } from './StudioStats'
import { Sync, SyncStatus } from './Sync'
import { Recovery } from './Recovery'
import type { EditorCommand } from './editorCommands'
import { useState, useRef, useEffect, useLayoutEffect, type CSSProperties, type PointerEvent } from 'react'
import {
  Feather,
  Globe2,
  GitBranch,
  History,
  Check,
  Waves,
  FileText,
  Sun,
  Moon,
  Settings2,
  LibraryBig,
  PanelLeft,
  PanelRight,
  Redo2,
  Undo2,
  Plus,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  Ellipsis,
  LayoutGrid,
  Search,
  Bookmark,
  Maximize,
  Minimize,
  Trash2,
  X,
  UsersRound,
  MapPin,
  Route,
  PenLine,
  Download,
  ShieldAlert,
  Lightbulb,
  MonitorDown,
  type LucideIcon,
} from 'lucide-react'
import {
  useLibrary,
  put,
  local,
  flush,
  retry,
  resolveConflict,
  pendingProjects,
  emergencyBackup,
  chapterWords as count,
  isLoaded,
  ensureChapter,
  ensureBook,
  ensureProject,
  current,
} from './library'
import { facts, ordered, quoteState } from './story'
import { type Chapter } from './types'
import Manuscript, { type EditorAPI, type SessionHistory } from './Manuscript'
import { path, route, type Mode, type Tab } from './navigation'
import { Review } from './Review'
import RecordForm from './RecordForm'
import Shelf, { shelfTitles, type ShelfMode, type Go } from './Shelf'
import { Dialog, Icon, download, errorText } from './ui'
import { ChapterForm, Trash, Versions, BookSearch, display, volumeTitle } from './ChapterTools'

const Studio = lazy(() => import('./Studio'))
const Storyboard = lazy(() =>
  import('./StoryboardView').catch(() => ({
    default: () => (
      <p className="error" role="alert">
        分镜组件未能载入，请保存后重开 Ocera。
      </p>
    ),
  })),
)
const recordNames = { person: '人物', place: '地点', event: '剧情事件', clue: '伏笔', relation: '人物关系' }
type Kind = keyof typeof recordNames
type Popup =
  | 'boards'
  | 'tools'
  | 'customize'
  | 'bank'
  | 'proof'
  | 'format'
  | 'read'
  | 'stats'
  | 'sync'
  | ShelfMode
  | 'motion'
  | 'shortcuts'
  | 'settings'
  | 'new'
  | 'trash'
  | 'history'
  | 'record'
  | 'chapter'
  | 'cast'
  | 'location'
  | 'searchBook'
  | 'goal'
  | 'impact'
  | ''
const initialStyle = {
  font: 'serif',
  size: 18,
  tracking: 0.018,
  custom: '',
  leading: 1.98,
  indent: false,
  layoutRevision: 2,
  grid: false,
  space: 0.82,
  width: 680,
  names: false,
  goal: 2000,
  left: 248,
  right: 288,
  dark: false,
}
function readStyle() {
  try {
    const saved = JSON.parse(local.read('style', '{}'))
    return {
      ...initialStyle,
      ...saved,
      indent: saved.layoutRevision === 2 && !!saved.indent,
      layoutRevision: 2,
    } as typeof initialStyle
  } catch {
    return initialStyle
  }
}
function sections(chapters: Chapter[]) {
  const groups: { name: string; items: Chapter[] }[] = []
  for (const c of chapters) {
    if (groups.at(-1)?.name !== c.volume) groups.push({ name: c.volume, items: [] })
    groups.at(-1)!.items.push(c)
  }
  return groups
}
export function App() {
  const db = useLibrary()
  const [pid, setPid] = useState(
    () => db.projects.find((q) => q.id === local.read('project'))?.id || db.projects[0].id,
  )
  const p = db.projects.find((q) => q.id === pid) ?? db.projects[0]
  const [bid, setBid] = useState(() => local.read('book:' + p.id))
  const book = p.books.find((b) => b.id === bid) ?? p.books[0]
  const bookId = book?.id || ''
  const list = p.chapters.filter((c) => c.bookId === bookId && !c.deleted)
  const [cid, setCid] = useState(() =>
    local.read('chapter:' + p.id + bookId, p.id === 'mist-demo' ? 'ch4' : ''),
  )
  const at = list.find((c) => c.id === cid) ?? list[0]
  const [firstPage] = useState(() => route(location.hash, !!book, local.read('mode')))
  const [mode, section] = useState<Mode>(firstPage.mode)
  const [tab, setTab] = useState<Tab>(firstPage.tab)
  const [locate, mark] = useState<string>()
  const [initialWord, word] = useState('')
  const bankTarget = useRef<((text: string) => void) | null>(null)
  const desk = useWorkspace(p.id, bookId, at?.id || '', list)
  const entries = useMemo(() => dictionary(p, book), [p.people, p.places, book])
  const config = useTools()
  const [dialog, setDialog] = useState<Popup>('')
  const [style, design] = useState(readStyle)
  const highlights = useMemo(() => (style.names ? entries.map((t) => t.name) : []), [style.names, entries])
  const [loadError, loadFailed] = useState('')
  const [retryLoad, attempt] = useState(0)
  const dialogSeq = useRef(0)
  const excerptRange = useRef<Range | undefined>(undefined)
  const jumpQuote = useRef<{ id: string; quote: string } | undefined>(undefined)
  const jumpResult = useRef<{ project: string; chapter: Chapter; from: number; to: number } | null>(null)
  const ready = !at || isLoaded(at)
  useTransitions(mode, at?.id)
  useViewport()
  useLayoutEffect(() => {
    loadFailed('')
    let disposed = false
    if (at)
      void ensureChapter(p.id, at.id).catch((err) => {
        if (!disposed) loadFailed(errorText(err))
      })
    return () => {
      disposed = true
    }
  }, [p.id, at?.id, ready, retryLoad])
  const [boardTarget, targetBoard] = useState<BoardTarget>()
  function open(d: Popup, board?: BoardTarget) {
    commitDraft()
    if (d === 'boards') targetBoard(board)
    if (d === 'boards' || d === 'shelf' || d === 'stats') {
      switchTab(d)
      return
    }
    if (d === 'branches') excerptRange.current = mode === 'write' ? editor.current?.range() : undefined
    const ticket = ++dialogSeq.current
    if (d === 'searchBook' || d === 'transfer' || (d === 'branches' && at?.deferred)) {
      const pending =
        d === 'searchBook'
          ? ensureBook(p.id, bookId)
          : d === 'branches' && at
            ? ensureChapter(p.id, at.id)
            : ensureProject(p.id)
      void pending
        .then(() => {
          if (ticket === dialogSeq.current) setDialog(d)
        })
        .catch((e) => tell(errorText(e)))
    } else setDialog(d)
  }
  useLayoutEffect(() => {
    const result = jumpResult.current
    if (result && !dialog && mode === 'write' && ready) {
      jumpResult.current = null
      const api = editor.current
      if (
        result.project !== p.id ||
        at?.id !== result.chapter.id ||
        !api ||
        api.read() !== result.chapter.text
      ) {
        tell('正文有更新，请重新检索')
      } else {
        api.selectRange(result.from, result.to)
      }
    }
    const link = jumpQuote.current
    if (link && link.id === at?.id && ready && mode === 'write') {
      jumpQuote.current = undefined
      requestAnimationFrame(() => {
        const api = editor.current
        if (api?.find(link.quote)) api.focus()
        else tell('未找到原句，请核对出处')
      })
    }
  })

  const [outline, showOutline] = useState(false)
  const [focus, full] = useState(false)
  const [drawer, slide] = useState('')
  const [left, setLeft] = useState(true),
    [right, setRight] = useState(true)
  const [fold, foldVolume] = useState<string[]>([])
  const [find, finding] = useState(false),
    [q, query] = useState(''),
    [sub, replace] = useState('')
  const [selection, setSelection] = useState('')
  const [record, setRecord] = useState<{ kind: Kind; id?: string; quote: string }>({ kind: 'event', quote: '' })
  const [toast, tell] = useState('')
  const [error, setError] = useState('')
  const [panelTab, panel] = useState<'current' | 'outline' | 'viewpoint'>('current')
  const editorMemory = useRef<SessionHistory | null>(null)
  const editor = useRef<EditorAPI | null>(null),
    search = useRef<HTMLInputElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const [dragging, drag] = useState('')
  const [dragTo, target] = useState('')
  const [narrow, isNarrow] = useState(window.innerWidth < 1030)
  const groups = sections(list),
    index = list.indexOf(at),
    group = groups.find((g) => g.items.includes(at))
  const currentVolume = group ? volumeTitle(group.name, groups.indexOf(group)) : ''
  const words = at ? count(at) : 0
  const lastGoal = useRef({ id: at?.id, words })
  useEffect(() => {
    const prior = lastGoal.current
    if (at?.id === prior.id && prior.words < style.goal && words >= style.goal)
      tell('本章已达 ' + style.goal.toLocaleString() + ' 字目标')
    lastGoal.current = { id: at?.id, words }
  }, [at?.id, words, style.goal])
  const cast = p.people.filter((h) => at?.people.includes(h.id))
  const place = p.places.find((t) => t.id === at?.placeId)
  const clues = p.clues.filter(
    (t) => ordered(p, at, t.chapterId) && (!t.resolvedId || !ordered(p, at, t.resolvedId)),
  )
  const events = p.events.filter((t) => t.chapterId === at?.id)
  const issues = [...p.events, ...p.clues].filter((t) => quoteState(p, t.chapterId, t.quote))
  const close = () => open('')
  function action(k: Kind, id?: string) {
    setRecord({ kind: k, id, quote: mode === 'write' ? selection : '' })
    open('record')
  }
  function edit(c: Chapter, part: Partial<Chapter>) {
    commitDraft()
    const latest = current(p.id)
    put({
      ...latest,
      chapters: latest.chapters.map((t) => (t.id === c.id ? { ...t, ...part, modified: Date.now() } : t)),
    })
  }
  function move(dest: string) {
    const a = list.find((c) => c.id === dragging),
      b = list.find((c) => c.id === dest)
    if (a && b && a !== b) {
      const next = list.filter((c) => c.id !== a.id)
      next.splice(list.indexOf(b), 0, { ...a, volume: b.volume })
      put({ ...p, chapters: [...p.chapters.filter((c) => c.bookId !== bookId || c.deleted), ...next] })
    }
    drag('')
    target('')
  }
  function switchTab(
    page: Mode,
    next: Tab = page === 'account' ? 'cloud' : 'map',
    spot?: string,
    record = true,
  ) {
    if (mode === 'write' && page !== 'write') excerptRange.current = editor.current?.range()
    commitDraft()
    if (page === 'boards' && !at) page = 'write'
    const url = path(page, next)
    if (record && location.hash !== url) history.pushState(null, '', url)
    section(page)
    setTab(next)
    mark(spot)
    slide('')
    full(false)
    close()
    setSelection('')
    finding(false)
  }
  useEffect(() => {
    const back = () => {
      const next = route(location.hash, !!book)
      switchTab(next.mode, next.tab, undefined, false)
    }
    window.addEventListener('hashchange', back)
    return () => window.removeEventListener('hashchange', back)
  })
  const go: Go = (next, b, c, tab) => {
    const bid =
      next.books.find((t) => t.id === (b || local.read('book:' + next.id)))?.id || next.books[0]?.id || ''
    setPid(next.id)
    setBid(bid)
    setCid(c || local.read('chapter:' + next.id + bid))
    foldVolume([])
    switchTab(tab || (bid ? 'write' : 'world'))
    panel('current')
  }
  function to(c?: Chapter) {
    commitDraft()
    if (c) {
      if (c.id === desk.other?.id && desk.state.mode && at) desk.change({ other: at.id })
      setBid(c.bookId)
      setCid(c.id)
    } else setCid('')
    slide('')
    if (mode !== 'write') switchTab('write')
    close()
    finding(false)
    if (c?.id !== at?.id) setSelection('')
  }
  function jump(id: string, quote?: string) {
    const c = p.chapters.find((t) => t.id === id && !t.deleted)
    if (!c) {
      open('trash')
      return
    }
    if (quote) jumpQuote.current = { id, quote }
    to(c)
    if (quote && mode === 'write' && at?.id === id && ready && !dialog) {
      jumpQuote.current = undefined
      if (editor.current?.find(quote)) editor.current.focus()
    }
  }
  function toggle(side: 'left' | 'right') {
    if (narrow || split) slide(drawer === side ? '' : side)
    else if (side === 'left') setLeft(!left)
    else setRight(!right)
  }
  function resize(e: PointerEvent<HTMLDivElement>, side: 'left' | 'right') {
    const start = e.clientX,
      base = style[side]
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.onpointermove = (ev) => {
      const max = Math.min(side === 'left' ? 340 : 380, (window.innerWidth - 450) * 0.5)
      design((v) => ({
        ...v,
        [side]: Math.max(
          side === 'left' ? 205 : 237,
          Math.min(max, base + (ev.clientX - start) * (side === 'left' ? 1 : -1)),
        ),
      }))
    }
    e.currentTarget.onlostpointercapture = (ev) => {
      ;(ev.currentTarget as HTMLElement).onpointermove = null
    }
  }
  useEffect(() => {
    const mq = matchMedia('(max-width: 1029px)')
    function detect() {
      isNarrow(mq.matches)
      slide('')
    }
    mq.addEventListener('change', detect)
    return () => mq.removeEventListener('change', detect)
  }, [])
  useEffect(() => {
    local.write('project', p.id)
    local.write('book:' + p.id, bookId)
    local.write('mode', mode)
    if (at) local.write('chapter:' + p.id + bookId, at.id)
    document.title = (mode === 'write' ? book?.title || '写作' : p.name) + ' · Ocera'
  }, [p.id, bookId, book?.title, at?.id, mode, p.name])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = style.dark ? 'dark' : 'light'
    local.write('style', JSON.stringify(style))
  }, [style])
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => tell(''), 2350)
      return () => clearTimeout(timer)
    }
  }, [toast])
  useEffect(() => {
    if (find) search.current?.focus()
  }, [find])
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [at?.id, drawer, left, mode, focus])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        dialog ||
        db.error ||
        e.defaultPrevented ||
        (e.target as Element)?.closest?.('dialog,.quick-words')
      )
        return
      const cmd = e.metaKey || e.ctrlKey
      const tool = cmd && mode === 'write' && config.match(e)
      const aux = (e.target as Element)?.closest?.('.secondary-writer,.studio-window.note')
      if (tool && !aux && !(e.target as Element)?.closest?.('input,textarea,select')) {
        e.preventDefault()
        if (!e.repeat) run(tool)
        return
      }
      if (cmd && e.key.toLowerCase() === 's') {
        e.preventDefault()
        commitDraft()
        if (at && ready) put(current(p.id), at.id)
        void flush()
          .then(() => tell('已保存到本机'))
          .catch(() => {})
      } else if (e.key === 'Escape') {
        if (find) finding(false)
        else if (drawer) slide('')
        else if (mode !== 'write') switchTab('write')
        else full(false)
      } else if (cmd && e.key.toLowerCase() === 'f' && at && mode === 'write') {
        e.preventDefault()
        if (e.shiftKey) open('searchBook')
        else {
          finding(true)
          search.current?.focus()
        }
      } else if (aux || mode !== 'write') return
      else if (
        e.altKey &&
        e.key === 'ArrowRight' &&
        list[index + 1] &&
        !(e.target as Element)?.closest?.('input,textarea,select')
      ) {
        e.preventDefault()
        to(list[index + 1])
      } else if (
        e.altKey &&
        e.key === 'ArrowLeft' &&
        list[index - 1] &&
        !(e.target as Element)?.closest?.('input,textarea,select')
      ) {
        e.preventDefault()
        to(list[index - 1])
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const css = {
    '--body-font':
      style.font === 'custom' && style.custom.trim()
        ? '"' + style.custom.replace(/["\\]/g, '') + '",var(--serif)'
        : style.font === 'serif'
          ? 'var(--serif)'
          : style.font === 'sans'
            ? 'var(--sans)'
            : 'monospace',
    '--body-size': style.size + 'px',
    '--tracking': style.tracking + 'em',
    '--leading': style.leading,
    '--indent': style.indent ? '2em' : '0',
    '--space': style.space + 'em',
    '--width': style.width + 'px',
    '--left': style.left + 'px',
    '--right': style.right + 'px',
    '--pair': desk.state.ratio + '%',
  } as CSSProperties
  const pane = { p, bookId, list, at, go: to, close }
  const split = desk.state.mode === 'split' && !focus && !!at && !!desk.other
  const showLeft = !focus && (narrow || split ? drawer === 'left' : left),
    showRight = !focus && (narrow || split ? drawer === 'right' : right)
  const toggleFocus = () => {
    full(!focus)
    slide('')
  }
  const activeTools = [
    desk.state.mode,
    desk.state.note ? 'note' : '',
    style.names ? 'names' : '',
    style.grid ? 'grid' : '',
    focus ? 'focus' : '',
  ]
  function run(name: string) {
    commitDraft()
    if (
      name === 'tools' ||
      name === 'customize' ||
      name === 'stats' ||
      name === 'branches' ||
      name === 'sync' ||
      name === 'settings' ||
      name === 'motion'
    ) {
      open(name)
      return
    }
    if (name === 'new') {
      open(book ? 'new' : 'newbook')
      return
    }
    if (name === 'map' || name === 'person' || name === 'place' || name === 'relation' || name === 'clue') {
      switchTab('world', name)
      return
    }
    if (!at || !ready || !book) {
      close()
      tell('请先打开一个章节')
      return
    }
    if (name === 'event' || name === 'plant') {
      action(name === 'plant' ? 'clue' : 'event')
      return
    }
    if (name === 'quickWords') {
      const api = editor.current
      close()
      if (dialog)
        requestAnimationFrame(() => {
          if (api === editor.current) api?.quickWords()
        })
      else api?.quickWords()
      return
    }
    if (name === 'bank') {
      bankTarget.current = null
      word('')
      open('bank')
      return
    }
    if (['format', 'read', 'proof', 'searchBook', 'boards'].includes(name)) {
      open(name as Popup)
      return
    }
    close()
    if (name === 'grid' || name === 'names') {
      design({ ...style, [name]: !style[name] })
      return
    }
    if (name === 'focus') {
      toggleFocus()
      return
    }
    if (name === 'outline') {
      full(false)
      panel('outline')
      setRight(true)
      if (narrow || split) slide('right')
      return
    }
    if (name === 'split' || name === 'float' || name === 'note') {
      full(false)
      slide('')
      if (name === 'note') {
        desk.change({ note: !desk.state.note })
        return
      }
      if (!desk.other) {
        tell('再新建一章即可并排编辑')
        return
      }
      desk.change({ mode: desk.state.mode === name ? '' : name })
      return
    }
    const api = editor.current
    api?.command(name as EditorCommand)
    requestAnimationFrame(() => {
      if (api === editor.current) api?.focus()
    })
  }
  const nav = [
    ['write', '写作', Feather],
    ['world', '世界观', Globe2],
  ] as const
  function sideHeading(title: string, I: LucideIcon, buttonLabel: string, fn: () => void, n?: number) {
    return (
      <div className="side-heading">
        <I size={16} />
        <b>{uiText(title)}</b>
        {n != null && <small>{n}</small>}
        <span className="grow" />
        <Icon label={buttonLabel} icon={Plus} size={17} onClick={fn} />
      </div>
    )
  }
  return (
    <div
      className={
        'app' + (focus ? ' focused' : '') + (style.grid ? ' ruled' : '') + (split ? ' split-open' : '')
      }
      style={css}
    >
      {!focus && (
        <header className="top">
          <button
            className="brand"
            aria-label="我的书架"
            title="我的书架"
            onClick={(event) => {
              const button = event.currentTarget
              button.toggleAttribute('data-pointer-return', event.detail > 0)
              open('shelf')
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') event.currentTarget.removeAttribute('data-pointer-return')
            }}
            onBlur={(event) => {
              if (!document.querySelector('dialog[open]'))
                event.currentTarget.removeAttribute('data-pointer-return')
            }}
          >
            <Brand dark={style.dark} />
          </button>
          <nav>
            <RailIndicator selected={mode} />
            {nav.map(([key, title, I]) => (
              <button
                key={key}
                aria-label={uiText(title)}
                aria-current={key === mode ? 'page' : undefined}
                className={key === mode ? 'chosen' : ''}
                onClick={() => switchTab(key, key === 'world' && mode === 'world' ? tab : 'map')}
              >
                <I size={18} />
                <span>{uiText(title)}</span>
              </button>
            ))}
          </nav>
          <div className="utilities">
            <Recovery onOpen={(project, chapter) => go(project, chapter.bookId, chapter.id)} />
            <SyncStatus onOpen={() => open('sync')} />
            <Saving error={db.error} saving={db.saving} secret={p.private} />
            <i className="divide" />
            {!document.documentElement.dataset.native && (
              <a
                className="icon app-download-link"
                href="/download/"
                target="_blank"
                rel="noopener"
                aria-label="下载应用"
                title="下载应用"
              >
                <MonitorDown size={18} />
              </a>
            )}
            <AccountEntry active={mode === 'account'} open={() => switchTab('account')} />
            <Icon icon={Waves} label="动效与输入" onClick={() => open('motion')} />
            <Icon label="导入与备份" icon={Download} onClick={() => open('files')} />
            <Icon
              label={style.dark ? '浅色模式' : '深色模式'}
              icon={style.dark ? Sun : Moon}
              onClick={() => design({ ...style, dark: !style.dark })}
            />
            <Icon className="book-switch" label="打开书架" icon={LibraryBig} onClick={() => open('shelf')} />
          </div>
        </header>
      )}
      {(mode === 'world' || mode === 'account') && (
        <Suspense fallback={<div className="stack">Ocera…</div>}>
          <Studio
            key={p.id + mode}
            p={p}
            at={ready ? at : undefined}
            go={go}
            jump={jump}
            range={excerptRange.current}
            edit={action}
            tab={tab}
            navigate={(next, spot) => switchTab(mode, next, spot)}
            locate={locate}
            library={() => open('shelf')}
            settings={open}
          />
        </Suspense>
      )}
      {mode === 'shelf' && (
        <Shelf
          p={p}
          at={at}
          mode="shelf"
          bookId={bookId}
          go={go}
          open={open}
          close={() => switchTab('write')}
        />
      )}
      {mode === 'write' && (
        <main className="desk">
          {drawer && <button className="scrim" aria-label="关闭侧栏" onClick={() => slide('')} />}
          <Drawer shown={showLeft} side="left" close={() => slide('')}>
            <div className="cover-wrap">
              <button
                className={p.cover ? 'book-art' : 'book-art typeset'}
                onClick={() => open('shelf')}
                title="切换作品或新建世界"
              >
                {p.cover && <img src={p.cover} alt="" />}
                {p.cover && <span className="art-shade" />}
                <span className="book-caption">
                  <span>{p.branch ? 'IF · ' + p.branch.name : p.name}</span>
                  <strong>{book?.title || '我的书架'}</strong>
                </span>
                <ChevronDown size={18} />
              </button>
            </div>
            <div className="rail-tabs">
              <RailIndicator selected={String(outline)} />
              <button className={!outline ? 'current' : ''} onClick={() => showOutline(false)}>
                目录
              </button>
              <button className={outline ? 'current' : ''} onClick={() => showOutline(true)}>
                大纲
              </button>
              <span className="grow" />
              <Icon label="搜索全书" icon={Search} size={17} onClick={() => open('searchBook')} />
              <Icon icon={Plus} label="新建章节" onClick={() => open(book ? 'new' : 'newbook')} />
            </div>
            <div className="chapter-list">
              {groups.map((g, i) => {
                const collapsed = fold.includes(g.items[0].id)
                return (
                  <div key={g.items[0].id} className="volume">
                    <button
                      className="volume-title"
                      aria-expanded={!collapsed}
                      onClick={() =>
                        foldVolume(
                          collapsed ? fold.filter((t) => t !== g.items[0].id) : [...fold, g.items[0].id],
                        )
                      }
                    >
                      {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      <b className="truncate">{volumeTitle(g.name, i)}</b>
                      <span className="grow" />
                      <small>{g.items.length}</small>
                    </button>
                    {!collapsed &&
                      g.items.map((c) => {
                        const active = c.id === at?.id
                        return (
                          <div
                            key={c.id}
                            className={
                              'chapter-row' + (active ? ' active' : '') + (dragTo === c.id ? ' drop' : '')
                            }
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', c.id)
                              drag(c.id)
                            }}
                            onDragOver={(e) => {
                              if (dragging) {
                                e.preventDefault()
                                target(c.id)
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault()
                              move(c.id)
                            }}
                            onDragEnd={() => {
                              drag('')
                              target('')
                            }}
                          >
                            <button className="entry" ref={active ? selected : undefined} onClick={() => to(c)}>
                              {c.bookmark ? <Bookmark size={15} fill="currentColor" /> : <FileText size={15} />}
                              <span className="truncate">{display(c, list.indexOf(c))}</span>
                            </button>
                            {active && (
                              <Icon
                                className="chapter-more"
                                icon={Ellipsis}
                                label="章节设置"
                                size={16}
                                onClick={() => open('chapter')}
                              />
                            )}
                            {outline && (
                              <button
                                className="outline-entry"
                                onClick={() => {
                                  to(c)
                                  open('chapter')
                                }}
                              >
                                {c.outline || '添加大纲…'}
                              </button>
                            )}
                          </div>
                        )
                      })}
                  </div>
                )
              })}
              <button className="add-chapter" onClick={() => open(book ? 'new' : 'newbook')}>
                <Plus size={16} />
                {book ? '新建章节' : '新建作品'}
              </button>
            </div>
            <div className="rail-bottom">
              <button onClick={() => open('shelf')}>
                <LibraryBig size={17} />
                我的书架
              </button>
              <span className="grow" />
              <Icon
                icon={GitBranch}
                size={16}
                label="分支"
                active={!!p.branch}
                onClick={() => open('branches')}
              />
              <Icon icon={Trash2} size={16} label="回收站" onClick={() => open('trash')} />
            </div>
            <div className="resize left" onPointerDown={(e) => resize(e, 'left')} />
          </Drawer>
          <section className="writer primary-writer">
            <SelectionBar action={action} boards={() => run('boards')} />
            <div className="toolbar">
              {!focus && (
                <>
                  <Icon label="章节目录" icon={PanelLeft} onClick={() => toggle('left')} />
                  <i className="divide" />
                </>
              )}
              <Icon
                label="撤销"
                icon={Undo2}
                onClick={() => {
                  editor.current?.undo()
                  commitDraft()
                }}
              />
              <Icon
                label="重做"
                icon={Redo2}
                onClick={() => {
                  editor.current?.redo()
                  commitDraft()
                }}
              />
              <i className="divide" />
              <button className="type-button" aria-label="排版" title="排版" onClick={() => open('settings')}>
                Aa
                <ChevronDown size={12} />
              </button>
              <Icon
                icon={LayoutGrid}
                label="全部工具"
                title="全部工具与快捷键"
                className="tools-trigger"
                onClick={() => open('tools')}
              />
              <Favorites config={config} run={run} active={activeTools} />
              <span className="grow" />
              {selection && (
                <button className="quick" onClick={() => action('event')}>
                  <PenLine size={15} />
                  <span>选句记事</span>
                </button>
              )}
              <Icon label="查找和替换" icon={Search} onClick={() => finding(!find)} active={find} />
              <Icon label="章节历史" icon={History} disabled={!at || !ready} onClick={() => open('history')} />
              <Icon
                label="书签"
                className="mark-btn"
                icon={Bookmark}
                active={!!at?.bookmark}
                disabled={!at}
                onClick={() => at && edit(at, { bookmark: !at.bookmark })}
              />
              <i className="divide" />
              <Icon
                label={focus ? '退出专注' : '专注模式'}
                icon={focus ? Minimize : Maximize}
                onClick={toggleFocus}
              />
              {!focus && <Icon label="本章资料" icon={PanelRight} onClick={() => toggle('right')} />}
            </div>
            {!focus && at && <ChapterTabs desk={desk} list={list} at={at} to={to} add={() => open('new')} />}
            {find && at && (
              <div className="find">
                <div className="line">
                  <input
                    placeholder="查找本章"
                    aria-label="查找本章"
                    ref={search}
                    value={q}
                    onChange={(e) => query(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        editor.current?.find(q, e.shiftKey)
                      }
                    }}
                  />
                  <small>{q ? at.text.toLowerCase().split(q.toLowerCase()).length - 1 : 0} 处</small>
                  <Icon label="上一处" icon={ChevronUp} onClick={() => editor.current?.find(q, true)} />
                  <Icon label="下一处" icon={ChevronDown} onClick={() => editor.current?.find(q)} />
                  <Icon label="关闭查找" icon={X} onClick={() => finding(false)} />
                </div>
                <div className="line">
                  <input
                    placeholder="替换为"
                    aria-label="替换为"
                    value={sub}
                    onChange={(e) => replace(e.target.value)}
                  />
                  <button className="flat" onClick={() => editor.current?.replace(q, sub, false)}>
                    替换
                  </button>
                  <button
                    className="flat"
                    onClick={() => {
                      if (!q || !at || !ready) return
                      commitDraft()
                      if (editor.current?.read().toLowerCase().includes(q.toLowerCase()))
                        put(current(p.id), at.id)
                      editor.current?.replace(q, sub, true)
                      commitDraft()
                    }}
                  >
                    全部替换
                  </button>
                  <button className="flat" onClick={() => open('searchBook')}>
                    全书
                  </button>
                </div>
                {!!q && at.text.toLowerCase().includes(q.toLowerCase()) && (
                  <small className="replace-preview">
                    替换预览　<del>{q}</del>　→　<b>{sub || '删除'}</b>
                  </small>
                )}
              </div>
            )}
            {!ready ? (
              <div className="no-chapter" role="status">
                {loadError ? (
                  <>
                    <p>{loadError}</p>
                    <button className="secondary" onClick={() => attempt((n) => n + 1)}>
                      重新载入
                    </button>
                  </>
                ) : (
                  <span className="loading-line" aria-label="正在读取章节" />
                )}
              </div>
            ) : at ? (
              <>
                <div className="paper-scroll">
                  <article className="page">
                    <button
                      className="chapter-label"
                      onClick={() => open('chapter')}
                      title="编辑卷章与故事时间"
                    >
                      {p.branch ? p.branch.name + '  /  ' : ''}
                      {currentVolume.replace('　', ' · ')}
                    </button>
                    <h1 className="page-title">
                      {!/^第.{1,8}[章回节]|^序$/.test(at.title) && (
                        <button onClick={() => open('chapter')}>{display({ ...at, title: '' }, index)}</button>
                      )}
                      <input
                        aria-label="章节标题"
                        value={at.title}
                        placeholder="输入章节名"
                        onChange={(e) => edit(at, { title: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault()
                            editor.current?.focus()
                          }
                        }}
                      />
                    </h1>
                    <Manuscript
                      memory={editorMemory}
                      key={p.id + at.id}
                      projectId={p.id}
                      chapter={at}
                      onChange={(text, delta, change) => stage(p.id, at.id, text, delta, change)}
                      entries={entries}
                      onSelection={setSelection}
                      onReady={(api) => (editor.current = api)}
                      search={find ? q : ''}
                      highlights={highlights}
                    />
                  </article>
                </div>
                <KeyboardBar editor={editor} settings={() => open('shortcuts')} />
                <footer className="writer-bottom">
                  <WordStatus
                    key={p.id + at.id}
                    words={words}
                    id={at.id}
                    total={list.reduce((n, t) => n + count(t), 0)}
                    goal={style.goal}
                    selection={selection}
                    open={() => open('goal')}
                  />
                  <Pace open={() => open('stats')} />
                  <i className="divide" />
                  <Icon
                    label="上一章"
                    icon={ChevronLeft}
                    size={16}
                    disabled={index <= 0}
                    onClick={() => to(list[index - 1])}
                  />
                  <button title="章节设置" onClick={() => open('chapter')}>
                    {index + 1} / {list.length}
                  </button>
                  <Icon
                    label="下一章"
                    icon={ChevronRight}
                    size={16}
                    disabled={!list[index + 1]}
                    onClick={() => to(list[index + 1])}
                  />
                </footer>
              </>
            ) : (
              <div className="no-chapter">
                <Feather size={40} />
                <h2>{book ? '写下第一章' : '开始第一部作品'}</h2>
                <button className="primary" onClick={() => open(book ? 'new' : 'newbook')}>
                  <Plus size={16} />
                  {book ? '新建章节' : '添加作品'}
                </button>
                <button className="flat" onClick={() => open('files')}>
                  导入旧稿
                </button>
              </div>
            )}
          </section>
          {at && book && !focus && (
            <ExtraWindows
              key={p.id + book.id}
              main={editor}
              entries={entries}
              matchTool={config.match}
              openBank={(insert) => {
                bankTarget.current = insert
                word('')
                open('bank')
              }}
              desk={desk}
              pid={p.id}
              book={book}
              list={list}
              at={at}
              to={to}
              highlights={highlights}
              shortcuts={() => open('shortcuts')}
            />
          )}
          {style.names && (
            <TermPreview
              entries={entries}
              go={(t) => {
                if (t.profile) action(t.profile, t.id)
                else {
                  bankTarget.current = null
                  word(t.name)
                  open('bank')
                }
              }}
            />
          )}
          <Drawer shown={showRight} side="right" close={() => slide('')}>
            <div className="rail-tabs right-tabs">
              <RailIndicator selected={panelTab} />
              <button className={panelTab === 'current' ? 'current' : ''} onClick={() => panel('current')}>
                本章资料
              </button>
              <button className={panelTab === 'outline' ? 'current' : ''} onClick={() => panel('outline')}>
                剧情笔记
              </button>
              <button className={panelTab === 'viewpoint' ? 'current' : ''} onClick={() => panel('viewpoint')}>
                视角
              </button>
              <span className="grow" />
              {narrow ? (
                <Icon label="关闭资料" icon={X} onClick={() => slide('')} />
              ) : (
                <Icon
                  icon={Settings2}
                  size={17}
                  label="本章设置"
                  onClick={() => open(at ? 'chapter' : 'newbook')}
                />
              )}
            </div>
            {at ? (
              <div className="context-scroll">
                {issues.length > 0 && panelTab !== 'viewpoint' && (
                  <button className="impact-btn" onClick={() => open('impact')}>
                    <ShieldAlert size={15} />
                    {issues.length} 条出处待核对
                    <ChevronRight size={15} />
                  </button>
                )}
                {panelTab === 'viewpoint' ? (
                  <ChapterView p={p} at={at} jump={jump} />
                ) : panelTab === 'current' ? (
                  <>
                    <section>
                      {sideHeading('出场人物', UsersRound, '关联人物', () => open('cast'), cast.length)}
                      {cast.map((h) => {
                        const info = facts(p, at, h.id)
                        const state = Array.from(info.result.values()).at(-1)
                        return (
                          <button className="person-row" key={h.id} onClick={() => action('person', h.id)}>
                            {h.avatar ? (
                              <img src={h.avatar} alt="" />
                            ) : (
                              <Initial className="monogram" name={h.name} />
                            )}
                            <span className="person-text">
                              <span className="person-head">
                                <b className="truncate">{h.name}</b>
                                {h.role && <small className="pill">{h.role}</small>}
                              </span>
                              <small className="truncate">
                                {state
                                  ? state.field +
                                    ' · ' +
                                    (info.uncertain.has(state.field) ? '待确认' : state.value)
                                  : info.uncertain.size
                                    ? [...info.uncertain][0] + ' · 待确认'
                                    : h.bio || '查看人物卡'}
                              </small>
                            </span>
                            <ChevronRight size={15} />
                          </button>
                        )
                      })}
                      {!cast.length && (
                        <button className="empty-link" onClick={() => open('cast')}>
                          添加出场人物
                        </button>
                      )}
                    </section>
                    <section>
                      {sideHeading('所在地点', MapPin, '关联地点', () => open('location'))}
                      {place ? (
                        <button
                          className={place.image ? 'location' : 'location text-location'}
                          onClick={() => action('place', place.id)}
                        >
                          {place.image && <img src={place.image} alt="" />}
                          <span>
                            {!place.image && <MapPin size={17} aria-hidden="true" />}
                            <b>{place.name}</b>
                            <ChevronRight size={16} />
                          </span>
                        </button>
                      ) : (
                        <button className="empty-link" onClick={() => open('location')}>
                          添加故事地点
                        </button>
                      )}
                    </section>
                    <section>
                      {sideHeading('未收伏笔', Lightbulb, '新建伏笔', () => action('clue'), clues.length)}
                      {clues.map((item) => {
                        const source = p.chapters.find((c) => c.id === item.chapterId)
                        return (
                          <button className="clue" key={item.id} onClick={() => action('clue', item.id)}>
                            <span className="clue-dot" />
                            <span className="truncate">{item.title}</span>
                            <span className="grow" />
                            <small>
                              {source && list.includes(source)
                                ? source === at
                                  ? '本章'
                                  : uiText('第 % 章').replace('%', String(list.indexOf(source) + 1))
                                : source?.title}
                            </small>
                          </button>
                        )
                      })}
                      {!clues.length && (
                        <button className="empty-link" onClick={() => action('clue')}>
                          埋下第一条伏笔
                        </button>
                      )}
                    </section>
                    <section>
                      {sideHeading('本章事件', Route, '新建事件', () => action('event'), events.length)}
                      {events.map((item) => (
                        <button className="clue" key={item.id} onClick={() => action('event', item.id)}>
                          <span className="event-dot" />
                          {item.title}
                          <span className="grow" />
                          <ChevronRight size={15} />
                        </button>
                      ))}
                      {!events.length && (
                        <button className="empty-link" onClick={() => action('event')}>
                          记录剧情变化
                        </button>
                      )}
                    </section>
                    {!!p.episodes?.length && ready && (
                      <BoardLinks
                        key={p.id + at.id}
                        episodes={p.episodes}
                        at={at}
                        open={(target) => open('boards', target)}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <div className="stack notes">
                      {book && (
                        <>
                          <label>
                            作品总纲
                            <textarea
                              aria-label="作品总纲"
                              rows={4}
                              placeholder="故事的起点、主线与结局…"
                              value={book.synopsis || ''}
                              onChange={(e) => patchBook(p.id, book.id, { synopsis: e.target.value })}
                            />
                          </label>
                          <label>
                            本卷大纲
                            <textarea
                              aria-label="本卷大纲"
                              rows={3}
                              placeholder={currentVolume}
                              value={
                                Object.hasOwn(book.volumeNotes || {}, at.volume)
                                  ? book.volumeNotes![at.volume]
                                  : ''
                              }
                              onChange={(e) =>
                                patchBook(p.id, book.id, {
                                  volumeNotes: { ...book.volumeNotes, [at.volume]: e.target.value },
                                })
                              }
                            />
                          </label>
                        </>
                      )}
                      <label>
                        本章大纲
                        <textarea
                          rows={5}
                          placeholder="写下剧情走向…"
                          value={at.outline}
                          onChange={(e) => edit(at, { outline: e.target.value })}
                        />
                      </label>
                      <label>
                        故事时间
                        <input
                          value={at.time}
                          placeholder="例如，冬季第一场雪"
                          onChange={(e) => edit(at, { time: e.target.value })}
                        />
                      </label>
                      <button className="secondary" onClick={() => open('chapter')}>
                        编辑时间序号与章节
                      </button>
                      <hr />
                      <h3>出场人物关系</h3>
                      {p.relations
                        .filter(
                          (r) =>
                            at.people.includes(r.a) &&
                            at.people.includes(r.b) &&
                            (!r.chapterId || ordered(p, at, r.chapterId)),
                        )
                        .map((r) => (
                          <button className="flat" key={r.id} onClick={() => action('relation', r.id)}>
                            {cast.find((h) => h.id === r.a)?.name} · {r.label} ·{' '}
                            {cast.find((h) => h.id === r.b)?.name}
                          </button>
                        ))}
                      <button className="flat" onClick={() => action('relation')}>
                        <Plus size={15} />
                        添加关系
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="hint notes">新建章节后，可在这里关联人物与地点。</p>
            )}
            {at && (
              <div className="right-foot">
                <button onClick={() => action('event')}>
                  <PenLine size={16} />
                  {selection ? '记录所选原文' : '记录剧情变化'}
                </button>
              </div>
            )}
            <div className="resize right" onPointerDown={(e) => resize(e, 'right')} />
          </Drawer>
        </main>
      )}
      {(dialog === 'tools' || dialog === 'customize') && (
        <AllTools
          custom={dialog === 'customize'}
          run={run}
          active={activeTools}
          config={config}
          close={close}
        />
      )}
      {mode === 'stats' && <StudioStats close={() => switchTab('write')} />}
      {mode === 'boards' && at && book && (
        <main className="oc-boards">
          <div className="dialog-head">
            <h2>漫画分镜</h2>
            <Icon icon={X} label="关闭" onClick={() => switchTab('write')} />
          </div>
          <div className="dialog-body">
            <Suspense fallback={<p role="status">正在打开分镜…</p>}>
              <Storyboard
                target={boardTarget}
                p={p}
                at={at}
                range={excerptRange.current}
                list={list}
                jump={(chapter: Chapter, range: Range) => {
                  jumpResult.current = { project: p.id, chapter, ...range }
                  to(chapter)
                }}
              />
            </Suspense>
          </div>
        </main>
      )}
      {dialog === 'sync' && <Sync p={p} close={close} />}
      {dialog === 'bank' && book && (
        <WordBank
          p={p}
          book={book}
          entries={entries}
          edit={action}
          close={close}
          initial={initialWord}
          insert={(text) => {
            const api = editor.current
            const other = bankTarget.current
            bankTarget.current = null
            close()
            requestAnimationFrame(() => {
              if (other) other(text)
              else if (api === editor.current) api?.insert(text)
            })
          }}
        />
      )}
      {dialog === 'read' && at && <Reader list={list} at={at} pid={p.id} close={close} to={to} />}
      {(dialog === 'proof' || dialog === 'format') && at && (
        <Polish
          pid={p.id}
          checking={dialog === 'proof'}
          chapter={at}
          api={editor.current}
          close={close}
          done={tell}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}
      {dialog in shelfTitles && (
        <Shelf
          key={dialog}
          p={p}
          at={at}
          mode={dialog as ShelfMode}
          range={excerptRange.current}
          bookId={bookId}
          go={go}
          open={open}
          close={close}
        />
      )}
      {dialog === 'record' && (
        <Dialog
          title={(record.id ? '编辑' : '新建') + recordNames[record.kind]}
          close={close}
          width={record.kind === 'person' || record.kind === 'event' ? 560 : 490}
        >
          <RecordForm {...record} p={p} at={at} save={put} close={close} jump={jump} />
        </Dialog>
      )}
      {(dialog === 'new' || dialog === 'chapter') && <ChapterForm {...pane} create={dialog === 'new'} />}
      {dialog === 'history' && at && <Versions {...pane} at={at} />}
      {dialog === 'trash' && <Trash {...pane} />}
      {dialog === 'searchBook' && (
        <BookSearch
          {...pane}
          jumpMatch={(chapter, from, end) => {
            jumpResult.current = { project: p.id, chapter, from, to: end }
            to(chapter)
          }}
        />
      )}
      {dialog === 'impact' && <Review p={p} issues={issues} edit={action} close={close} jump={jump} />}
      {at && (dialog === 'cast' || dialog === 'location') && (
        <Dialog title={dialog === 'cast' ? '出场人物' : '所在地点'} close={close}>
          <div className="stack">
            {(dialog === 'cast' ? p.people : p.places).map((item) => {
              const person = 'role' in item
              const active = person ? at.people.includes(item.id) : at.placeId === item.id
              return (
                <button
                  className={'action-row' + (active ? ' selected' : '')}
                  key={item.id}
                  onClick={() => {
                    if (person)
                      edit(at, {
                        people: active ? at.people.filter((id) => id !== item.id) : [...at.people, item.id],
                      })
                    else {
                      edit(at, { placeId: active ? '' : item.id })
                      close()
                    }
                  }}
                >
                  {person ? <UsersRound /> : <MapPin />}
                  <span>
                    <b>{item.name}</b>
                  </span>
                  {active ? <Check /> : <Plus />}
                </button>
              )
            })}
            <div className="actions">
              <button className="secondary" onClick={() => action(dialog === 'cast' ? 'person' : 'place')}>
                <Plus size={16} />
                {dialog === 'cast' ? '新建人物' : '新建地点'}
              </button>
              <button className="primary" onClick={close}>
                完成
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {(dialog === 'motion' || dialog === 'shortcuts') && (
        <MotionSettings mobile={dialog === 'shortcuts'} close={close} />
      )}
      {dialog === 'settings' && (
        <Dialog title="写作排版" className="type-options" close={close} width={456}>
          <div className="stack">
            <div className="seg">
              {[
                ['serif', '宋体'],
                ['sans', '黑体'],
                ['mono', '等宽'],
                ['custom', '自定义'],
              ].map(([key, name]) => (
                <button
                  key={key}
                  className={style.font === key ? 'on' : ''}
                  onClick={() => design({ ...style, font: key })}
                >
                  {uiText(name)}
                </button>
              ))}
            </div>
            {style.font === 'custom' && (
              <label>
                本机字体名称
                <input
                  placeholder="如 霞鹜文楷"
                  value={style.custom}
                  onChange={(e) => design({ ...style, custom: e.target.value })}
                />
              </label>
            )}
            {(
              [
                ['tracking', '字距', -0.02, 0.16, 0.001],
                ['size', '字号', 14, 30, 1],
                ['leading', '行距', 1.35, 2.65, 0.01],
                ['space', '段距', 0, 1.6, 0.01],
                ['width', '行宽', 460, 940, 10],
              ] as const
            ).map(([key, name, min, max, step]) => (
              <label className="slider" key={key}>
                {uiText(name)}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={style[key]}
                  onChange={(e) => design({ ...style, [key]: +e.target.value })}
                />
                <span>{key === 'tracking' ? Math.round(style[key] * 1000) / 10 + '%' : style[key]}</span>
              </label>
            ))}
            <label className="check">
              <input
                type="checkbox"
                checked={style.indent}
                onChange={(e) => design({ ...style, indent: e.target.checked })}
              />
              显示首行两格留白（不写入正文）
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={style.names}
                onChange={(e) => design({ ...style, names: e.target.checked })}
              />
              标出人物、别名、地点与设定
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={style.grid}
                onChange={(e) => design({ ...style, grid: e.target.checked })}
              />
              写作网格
            </label>
            <div className="actions type-actions">
              <button className="flat" onClick={() => open('motion')}>
                <Waves size={16} />
                动效与输入
              </button>
              <button className="flat" onClick={() => open('customize')}>
                快捷键
              </button>

              <button className="secondary" onClick={() => design(initialStyle)}>
                恢复默认
              </button>
              <button className="primary" onClick={close}>
                完成
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {dialog === 'goal' && (
        <Dialog title="章节字数目标" close={close} width={390}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              design({ ...style, goal: Number(new FormData(e.currentTarget).get('goal')) })
              close()
            }}
          >
            <label>
              每章目标字数
              <input required name="goal" type="number" defaultValue={style.goal} min="1" max="9999999" />
            </label>
            <p className="hint">按非空白字符统计，包含标点。当前已写 {words.toLocaleString()} 字。</p>
            <button className="primary">保存目标</button>
          </form>
        </Dialog>
      )}
      {db.error && (
        <Dialog title={db.error}>
          <div className="stack">
            <p>更改暂留在此窗口，尚未写入本机。请保持窗口打开。</p>
            {db.error.includes('窗口') ? (
              <button
                className="primary"
                onClick={async () => {
                  try {
                    setError('')
                    const cp = await resolveConflict((message) => window.confirm(message))
                    if (cp) go(cp, bookId, at?.id)
                  } catch (e) {
                    setError(errorText(e))
                  }
                }}
              >
                保留两个版本，打开冲突副本
              </button>
            ) : (
              <>
                <button className="primary" onClick={retry}>
                  重试保存
                </button>
                {pendingProjects().map((draft) =>
                  draft.private ? (
                    <small key={draft.id}>《{draft.name}》是私密项目，只能在本机重试保存。</small>
                  ) : (
                    <button
                      key={draft.id}
                      className="secondary"
                      onClick={async () => {
                        try {
                          setError('')
                          const source = await emergencyBackup(draft.id)
                          download(draft.name + '.ocera', source, 'application/json')
                        } catch (e) {
                          setError(errorText(e))
                        }
                      }}
                    >
                      下载《{draft.name}》应急备份
                    </button>
                  ),
                )}
              </>
            )}
            {error && <small>{error}</small>}
          </div>
        </Dialog>
      )}
    </div>
  )
}
