import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  Pause,
  Play,
  Plus,
  Search,
  Square,
  Volume2,
  Trash2,
} from 'lucide-react'
import type { Book, Chapter, Project } from './types'
import { current, put, ensureChapter, isLoaded } from './library'
import { display } from './ChapterTools'
import { Dialog, Icon, errorText } from './ui'
import { commitDraft } from './draft'
import { formatProse, proof, revise, type FormatOptions, type Term } from './prose'
import type { EditorAPI } from './Manuscript'
import { strength } from './motion'

export function patchBook(projectId: string, id: string, patch: Partial<Book>) {
  commitDraft()
  const p = current(projectId)
  put({ ...p, books: p.books.map((b) => (b.id === id ? { ...b, ...patch } : b)) })
}

type Entry = (type: 'person' | 'place', id?: string) => void
export function WordBank({
  p,
  book,
  entries,
  edit,
  insert,
  close,
  initial,
}: {
  p: Project
  book: Book
  entries: Term[]
  edit: Entry
  insert: (value: string) => void
  close: () => void
  initial: string
}) {
  const [query, setQuery] = useState(initial),
    [n, select] = useState(0)
  const [form, show] = useState<Term>()
  const [error, warn] = useState('')
  const [filter, choose] = useState('全部')
  const [confirm, ask] = useState(false)
  const results = entries.filter(
    (t) =>
      (filter === '全部' || filter === t.kind) &&
      [t.name, t.kind, t.description].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  )
  const update = (t: Term, remove = false) => {
    const items = [...(book.terms || [])]
    const name = t.name.trim()
    if (!remove && (!name || items.some((x, i) => x.name === name && i !== t.index)))
      return warn('名称不能为空或与已有词条相同')
    if (remove && t.index != null) items.splice(t.index, 1)
    else items[t.index ?? items.length] = { kind: t.kind, name, description: t.description.trim() }
    patchBook(p.id, book.id, { terms: items })
    show(undefined)
    ask(false)
    setQuery(remove ? '' : name)
    choose('全部')
    select(0)
  }
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    list.current?.querySelector('.is-picked')?.scrollIntoView({ block: 'nearest' })
  }, [n, filter, query])
  return (
    <Dialog title={form ? '编辑词条' : '快捷词库'} width={550} close={close}>
      {form ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            update(form)
          }}
        >
          <div className="duo">
            <label>
              词条名称
              <input
                required
                autoFocus
                maxLength={80}
                value={form.name}
                onChange={(e) => show({ ...form, name: e.target.value })}
              />
            </label>
            <label>
              类型
              <select value={form.kind} onChange={(e) => show({ ...form, kind: e.target.value })}>
                {['技能', '专有名词', '物品', '组织', '常用短语'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            设定说明
            <textarea
              maxLength={2000}
              rows={4}
              value={form.description}
              onChange={(e) => show({ ...form, description: e.target.value })}
            />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            {form.index != null && (
              <button
                className="danger"
                type="button"
                onClick={() => (confirm ? update(form, true) : ask(true))}
              >
                <Trash2 size={14} />
                {confirm ? '确认移除' : '移除'}
              </button>
            )}
            <span className="grow" />
            <button
              className="secondary"
              type="button"
              onClick={() => {
                show(undefined)
                ask(false)
              }}
            >
              返回
            </button>
            <button className="primary">保存词条</button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <div className="line">
            <div className="tool-search">
              <Search size={16} />
              <input
                autoFocus
                value={query}
                placeholder="搜索人物、地点、技能或专有名词"
                aria-label="搜索快捷词"
                onChange={(e) => {
                  setQuery(e.target.value)
                  select(0)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault()
                    select((n + (e.key === 'ArrowUp' ? -1 : 1) + results.length) % Math.max(1, results.length))
                  }
                  if (e.key === 'Enter' && results[n]) {
                    e.preventDefault()
                    insert(results[n].name)
                  }
                }}
              />
            </div>
            <button
              className="secondary"
              onClick={() => {
                warn('')
                show({ name: query, kind: '专有名词', description: '' })
              }}
            >
              <Plus size={15} />
              新建词条
            </button>
          </div>
          <div className="term-types">
            {['全部', ...new Set(entries.map((t) => t.kind))].map((k) => (
              <button
                className={filter === k ? 'picked' : ''}
                key={k}
                onClick={() => {
                  choose(k)
                  select(0)
                }}
              >
                {k}
              </button>
            ))}
          </div>
          <div className="tool-results terms" ref={list}>
            {!results.length && <p className="hint">没有找到对应词条。人物和地点会从世界观自动加入。</p>}
            {results.slice(0, Math.max(100, n + 1)).map((t, i) => (
              <div
                key={t.name + i}
                className={'term-row ' + (i === n ? 'is-picked' : '')}
                onMouseMove={() => {
                  if (n !== i) select(i)
                }}
              >
                <button className="command-row" onClick={() => insert(t.name)}>
                  <small className="kind-tag">{t.kind}</small>
                  <span>
                    <b>{t.name}</b>
                    {t.description && <small className="truncate">{t.description}</small>}
                  </span>
                  <CornerDownLeft size={15} />
                </button>
                <Icon
                  label={'查看设定 ' + t.name}
                  icon={ArrowUpRight}
                  onClick={() => (t.profile ? edit(t.profile, t.id) : (warn(''), show(t)))}
                />
              </div>
            ))}
          </div>
          <div className="hint">按 ↑ ↓ 选择，按 Enter 插入。箭头可打开设定。</div>
        </div>
      )}
    </Dialog>
  )
}
export function TermPreview({ entries, go }: { entries: Term[]; go: (t: Term) => void }) {
  const [hint, set] = useState<{ term: Term; x: number; y: number; above: boolean }>()
  const outer = useRef<HTMLDivElement>(null)
  const data = useRef(entries)
  data.current = entries
  useEffect(() => {
    let timer = 0,
      hide = 0
    function clear() {
      window.clearTimeout(hide)
      window.clearTimeout(timer)
      set(undefined)
    }
    function enter(ev: MouseEvent) {
      const el = ev.target instanceof Element ? ev.target.closest('.oc-name') : null
      if (!el || el.contains(ev.relatedTarget as Node | null)) return
      window.clearTimeout(timer)
      window.clearTimeout(hide)
      timer = window.setTimeout(() => {
        const term = data.current.find((t) => t.name === el.textContent)
        if (term && el.isConnected) {
          const box = el.getBoundingClientRect()
          const above = box.bottom + 168 > innerHeight
          set({
            term,
            x: Math.max(10, Math.min(innerWidth - 278, box.left - 14)),
            y: above ? box.top - 6 : box.bottom + 6,
            above,
          })
        }
      }, 260)
    }
    function leave(e: MouseEvent) {
      if ((e.target as Element)?.closest?.('.oc-name')) {
        clearTimeout(timer)
        hide = window.setTimeout(clear, 160)
      }
    }
    const cancelHide = () => clearTimeout(hide)
    const node = outer.current!
    node.addEventListener('mouseenter', cancelHide)
    document.addEventListener('mouseover', enter)
    document.addEventListener('mouseout', leave)
    document.addEventListener('scroll', clear, true)
    window.addEventListener('keydown', clear)
    return () => {
      clearTimeout(timer)
      clearTimeout(hide)
      node.removeEventListener('mouseenter', cancelHide)
      document.removeEventListener('mouseover', enter)
      document.removeEventListener('mouseout', leave)
      document.removeEventListener('scroll', clear, true)
      window.removeEventListener('keydown', clear)
    }
  }, [])
  return (
    <div
      ref={outer}
      className="term-preview"
      hidden={!hint}
      onMouseLeave={() => set(undefined)}
      style={{ left: hint?.x, top: hint?.y, transform: hint?.above ? 'translateY(-100%)' : '' }}
    >
      {hint && (
        <button
          onClick={() => {
            go(hint.term)
            set(undefined)
          }}
        >
          <span className="line">
            <b>{hint.term.name}</b>
            <small>{hint.term.kind}</small>
            <span className="grow" />
            <ArrowUpRight size={16} />
          </span>
          <span>{hint.term.description || '打开设定'}</span>
        </button>
      )}
    </div>
  )
}

type EditProps = {
  pid: string
  chapter: Chapter
  api: EditorAPI | null
  close: () => void
  done: (message: string) => void
}
export function Polish({ pid, chapter, api, close, done, checking }: { checking: boolean } & EditProps) {
  const [opts, set] = useState<FormatOptions>({ spaces: true, blank: true, marks: true, indent: false })
  const [picks, pick] = useState<Set<number>>(new Set())
  const text = chapter.text
  const issues = useMemo(() => (checking ? proof(text) : []), [text, checking])
  const next = useMemo(
    () =>
      checking
        ? revise(
            text,
            issues.filter((_, i) => picks.has(i)),
          )
        : formatProse(text, opts),
    [text, opts, checking, picks, issues],
  )
  const [error, warn] = useState('')
  const changed = next !== text
  let pos = 0
  if (changed) while (text[pos] === next[pos]) pos++
  const at = Math.max(0, pos - 80)
  const render = (str: string) => str.slice(at, at + 480).replace(/\u3000/g, '﹏')
  function apply() {
    if (!api || api.read() !== text) return warn('正文有变化，请重新预览。')
    commitDraft()
    const saved = current(pid)
    if (!saved) return warn('无法确定当前项目，请返回编辑器重试。')
    put(saved, chapter.id)
    api.rewrite(next)
    if (api.read() !== next) return warn('请先完成组词，再尝试应用修改。')
    commitDraft()
    close()
    done(checking ? '已应用校对，可撤销' : '已完成排版，可撤销')
  }
  const checks = [
    ['spaces', '去掉行尾空格和汉字间多余空格'],
    ['blank', '连续空行保留一行'],
    ['marks', '中文语境标点全角化'],
    ['indent', '中文段首统一缩进两格'],
  ] as const
  return (
    <Dialog title={checking ? '本章校对' : '一键排版'} close={close} width={640}>
      <div className="stack">
        {checking ? (
          <>
            <p className="hint">
              {issues.length
                ? '发现 ' + issues.length + ' 条待核对项。逐条勾选后才会改稿。'
                : '未发现常见错词、重复字词或符号配对问题。'}{' '}
              本地规则检查，最多展示 100 项。
            </p>
            <div className="tool-results">
              {issues.map((r, i) => (
                <div className="proof-row" key={i}>
                  <input
                    type="checkbox"
                    aria-label={'采纳建议 ' + (i + 1)}
                    disabled={r.suggestion === undefined}
                    checked={picks.has(i)}
                    onChange={() => {
                      const s = new Set(picks)
                      if (s.has(i)) s.delete(i)
                      else s.add(i)
                      pick(s)
                    }}
                  />
                  <button
                    onClick={() => {
                      close()
                      requestAnimationFrame(() => {
                        api?.selectRange(r.at, r.at + r.source.length)
                        api?.focus()
                      })
                    }}
                  >
                    <small>
                      {r.reason} {r.suggestion !== undefined && ' · 建议改为「' + r.suggestion + '」'}
                    </small>
                    <p>
                      {text.slice(Math.max(0, r.at - 20), r.at)}
                      <mark>{r.source}</mark>
                      {text.slice(r.at + r.source.length, r.at + r.source.length + 18)}
                    </p>
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="duo">
              {checks.map(([key, name]) => (
                <label key={key} className="check">
                  <input
                    type="checkbox"
                    checked={opts[key]}
                    onChange={(e) => set({ ...opts, [key]: e.target.checked })}
                  />
                  {name}
                </label>
              ))}
            </div>
            {changed ? (
              <>
                <small>从首处变动预览，波浪线表示全角空格。仅作用于当前章。</small>
                <div className="compare-prose duo">
                  <section>
                    <b>原稿</b>
                    <p>{render(text)}</p>
                  </section>
                  <section>
                    <b>排版后</b>
                    <p>{render(next)}</p>
                  </section>
                </div>
              </>
            ) : (
              <p className="hint">这章已符合所选规则。</p>
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="secondary" onClick={close}>
            取消
          </button>
          <button disabled={!changed} className="primary" onClick={apply}>
            <Check size={16} />
            {checking ? '应用所选修改' : '应用排版'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export function Reader({
  list,
  at,
  pid,
  close,
  to,
}: {
  list: Chapter[]
  at: Chapter
  pid: string
  close: () => void
  to: (c: Chapter) => void
}) {
  const [index, choose] = useState(() => list.findIndex((c) => c.id === at.id))
  const [read, set] = useState(false)
  const [paused, pause] = useState(false)
  const [rate, speed] = useState(1)
  const [notice, say] = useState('')
  const [voices, load] = useState<SpeechSynthesisVoice[]>([])
  const [selected, pick] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const c = list[index],
    loaded = !!c && isLoaded(c)
  const lang = typeof navigator === 'undefined' ? 'zh' : navigator.language
  const voice =
    voices.find((v) => v.voiceURI === selected) ||
    voices.find((v) =>
      v.lang.startsWith(/\p{Script=Han}/u.test(c?.text.slice(0, 200) || '') ? 'zh' : lang.split('-')[0]),
    ) ||
    voices[0]
  useEffect(() => {
    const synth = window.speechSynthesis
    if (!synth) return
    const update = () => load(synth.getVoices().filter((v) => v.localService))
    update()
    synth.addEventListener('voiceschanged', update)
    return () => synth.removeEventListener('voiceschanged', update)
  }, [])
  useLayoutEffect(() => {
    if (root.current) root.current.scrollTop = 0
  }, [c?.id])
  useEffect(() => {
    if (c && !loaded)
      void ensureChapter(pid, c.id).catch((err) => {
        say(errorText(err))
        set(false)
      })
  }, [c?.id, loaded, pid])
  useEffect(() => {
    if (!read || !voice || !loaded) return
    let abort = false
    const synth = window.speechSynthesis
    const chapters = [display(c, index), ...c.text.split('\n').filter((s) => s.trim())]
    let i = 0,
      offset = 0
    const go = () => {
      if (abort) return
      if (i >= chapters.length) {
        if (index + 1 < list.length) choose(index + 1)
        else set(false)
        return
      }
      const paragraph = chapters[i]
      let end = offset + 150
      if (end < paragraph.length && /[\uD800-\uDBFF]/.test(paragraph[end - 1])) end--
      const u = new SpeechSynthesisUtterance(paragraph.slice(offset, end))
      u.voice = voice
      u.lang = voice.lang
      u.rate = rate
      if (!offset) {
        const el = root.current?.children[i] as HTMLElement | undefined
        if (el && root.current && el.offsetTop - root.current.scrollTop > root.current.clientHeight * 0.72)
          root.current.scrollTo({ top: el.offsetTop - 32, behavior: !strength() ? 'auto' : 'smooth' })
      }
      offset = end
      if (offset >= paragraph.length) {
        i++
        offset = 0
      }
      u.onend = go
      u.onerror = () => {
        if (!abort) {
          set(false)
          say('本机没有可用的对应语音，请切换音色。')
        }
      }
      synth.speak(u)
    }
    go()
    return () => {
      abort = true
      synth.cancel()
    }
  }, [index, voice, loaded, rate, read])
  if (!c)
    return (
      <Dialog title="阅读预览" close={close}>
        <p>请重新选择章节。</p>
      </Dialog>
    )
  return (
    <Dialog title="阅读预览" close={close} width={800}>
      <div className="stack">
        <div className="reader-nav line">
          <Icon
            label="读上一章"
            icon={ChevronLeft}
            disabled={!index}
            onClick={() => {
              choose(index - 1)
              pause(false)
            }}
          />
          <select
            aria-label="阅读章节"
            value={index}
            onChange={(e) => {
              choose(+e.target.value)
              pause(false)
            }}
          >
            {list.map((x, i) => (
              <option value={i} key={x.id}>
                {display(x, i)}
              </option>
            ))}
          </select>
          <Icon
            label="读下一章"
            icon={ChevronRight}
            disabled={index >= list.length - 1}
            onClick={() => {
              choose(index + 1)
              pause(false)
            }}
          />
          <span className="grow" />
          <button className="flat" onClick={() => to(c)}>
            <ArrowLeft size={15} />
            回到编辑
          </button>
        </div>
        <div ref={root} className="reader-text" tabIndex={0}>
          <h2>{display(c, index)}</h2>
          {loaded ? (
            c.text
              .split('\n')
              .filter((s) => s.trim())
              .map((s, i) => <p key={i}>{s}</p>)
          ) : (
            <small>正在读取…</small>
          )}
          <button
            className="secondary"
            onClick={() => {
              if (list[index + 1]) {
                choose(index + 1)
                pause(false)
              } else close()
            }}
          >
            <BookOpen size={16} />
            {list[index + 1] ? '继续阅读下一章' : '读完了'}
          </button>
        </div>
        <div className="reader-controls line">
          <button
            className="primary"
            disabled={!voice || !loaded}
            onClick={() => {
              say('')
              if (!read) {
                pause(false)
                set(true)
              } else {
                if (paused) window.speechSynthesis.resume()
                else window.speechSynthesis.pause()
                pause(!paused)
              }
            }}
          >
            {!read ? <Volume2 size={16} /> : paused ? <Play size={16} /> : <Pause size={16} />}
            {!read ? '朗读' : paused ? '继续' : '暂停'}
          </button>
          {read && (
            <Icon
              icon={Square}
              label="停止朗读"
              onClick={() => {
                set(false)
                pause(false)
              }}
            />
          )}
          {voice ? (
            <>
              <select
                disabled={read}
                aria-label="朗读音色"
                value={voice.voiceURI}
                onChange={(e) => pick(e.target.value)}
              >
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} · {v.lang}
                  </option>
                ))}
              </select>
              <select
                disabled={read}
                aria-label="朗读速度"
                value={rate}
                onChange={(e) => speed(+e.target.value)}
              >
                {[0.75, 1, 1.25, 1.5, 2].map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </>
          ) : (
            <small>未检测到本机朗读音色。仅使用设备本地语音。</small>
          )}
        </div>
        {notice && <p className="hint">{notice}</p>}
      </div>
    </Dialog>
  )
}
