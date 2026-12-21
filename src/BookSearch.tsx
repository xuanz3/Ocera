import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Minus, Replace, Search } from 'lucide-react'
import { current, flush, peerState, put } from './library'
import { readRevision } from './storage'
import { Dialog, errorText } from './ui'
import type { Chapter, Project } from './types'
import { bookSearchClient } from './bookSearchClient'
import {
  allHits,
  chapterChanges,
  hitCount,
  selected,
  selectedCount,
  staleMessage,
  toggleChoice,
  type Matches,
  type SearchOptions,
  type Selection,
} from './bookSearchModel'
import './bookSearch.css'

export type JumpMatch = (chapter: Chapter, from: number, to: number) => void
type Props = {
  p: Project
  bookId: string
  close: () => void
  go: (chapter: Chapter) => void
  jumpMatch?: JumpMatch
  titleFor: (chapter: Chapter, index: number) => string
}
type Result = { ticket: number; hits: Matches[] }
const pageSize = 32
const optionsDefault = { query: '', caseSensitive: true, wholeWord: false }

function Choice({
  label,
  value,
  toggle,
  disabled,
}: {
  label: string
  value: boolean | 'mixed'
  toggle: () => void
  disabled: boolean
}) {
  return (
    <button
      type="button"
      className="bs-check"
      aria-label={label}
      aria-checked={value}
      role="checkbox"
      onClick={toggle}
      disabled={disabled}
    >
      <span>{value === 'mixed' ? <Minus size={13} /> : value ? <Check size={13} /> : null}</span>
    </button>
  )
}
function checked(amount: number, total: number) {
  return amount === 0 ? false : amount === total ? true : 'mixed'
}
function snippet(text: string, from: number, to: number) {
  let start = Math.max(0, from - 22),
    end = Math.min(text.length, to + 28)
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end++
  return {
    before: (start ? '…' : '') + text.slice(start, from),
    after: text.slice(to, end) + (end < text.length ? '…' : ''),
  }
}

export function BookSearchPanel({ p, bookId, close, go, jumpMatch, titleFor }: Props) {
  const [base, setBase] = useState(p)
  const chapters = useMemo(
    () => base.chapters.filter((ch) => ch.bookId === bookId && !ch.deleted),
    [base, bookId],
  )
  const byId = useMemo(
    () => new Map(chapters.map((chapter, index) => [chapter.id, { chapter, index }])),
    [chapters],
  )
  const [options, setOptions] = useState<SearchOptions>(optionsDefault)
  const [target, setTarget] = useState('')
  const [result, setResult] = useState<Result>()
  const [choice, choose] = useState<Selection>(() => allHits())
  const [preview, setPreview] = useState<Map<string, string>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const client = useRef<ReturnType<typeof bookSearchClient> | null>(null)
  const generation = useRef(0)
  const previewRevision = useRef(-1)
  const latestRevision = useRef(-1)
  const listening = useRef(false)
  const stale = base !== p
  const loading = !!options.query && !result && !error && !stale

  useEffect(() => {
    if (chapters.some((c) => c.deferred)) {
      setError('部分章节尚未载入，请关闭窗口后重新搜索。')
      return
    }
    let updates: BroadcastChannel | undefined
    latestRevision.current = -1
    try {
      updates = new BroadcastChannel('ocera:revision')
      updates.onmessage = ({ data }) => {
        if (Number.isSafeInteger(data)) latestRevision.current = Math.max(latestRevision.current, data)
      }
      listening.current = true
    } catch {
      listening.current = false
    }
    const session = bookSearchClient(chapters.map(({ id, text }) => ({ id, text })))
    client.current = session
    return () => {
      generation.current++
      client.current = null
      session.close()
      updates?.close()
    }
  }, [chapters])

  useEffect(() => {
    const ticket = ++generation.current
    if (!options.query || stale) return
    const timer = window.setTimeout(async () => {
      const reply = await client.current?.run({ kind: 'search', ticket, options })
      if (!reply || ticket !== generation.current) return
      if (reply.kind === 'results') setResult(reply)
      else if (reply.kind === 'error') setError(reply.message)
    }, 100)
    return () => clearTimeout(timer)
  }, [options, chapters, stale])

  function search(next: SearchOptions) {
    generation.current++
    setResult(undefined)
    setPreview(undefined)
    choose(allHits())
    setPage(0)
    setError(client.current ? '' : '部分章节尚未载入，请关闭窗口后重新搜索。')
    setOptions(next)
  }
  function select(next: Selection) {
    choose(next)
    setPreview(undefined)
    setError('')
  }
  function jump(chapter: Chapter, from: number, to: number) {
    try {
      if (current(base.id) !== base) throw Error(staleMessage)
      if (jumpMatch) jumpMatch(chapter, from, to)
      else go(chapter)
    } catch (e) {
      setError(errorText(e))
    }
  }
  async function prepare() {
    if (!result || busy || stale || !client.current) return
    const { ticket } = result
    setBusy(true)
    setError('')
    try {
      const reply = await client.current.run({ kind: 'replace', ticket, selection: choice, target })
      if (!reply || ticket !== generation.current) return
      if (reply.kind === 'error') throw Error(reply.message)
      if (reply.kind !== 'changes') throw Error(staleMessage)
      if (!reply.changes.size) throw Error('选中的文字与替换内容相同，正文没有变化。')
      await flush()
      const original = peerState()
      if (original.error || original.pending) throw Error('正在保存本机更改，请稍后重新预览。')
      if (original.revision !== (await readRevision()))
        throw Error('本机版本已改变，未替换正文。请重新打开应用后再试。')
      if (ticket !== generation.current || !client.current) return
      if (current(base.id) !== base) throw Error(staleMessage)
      previewRevision.current = original.revision
      setPreview(reply.changes)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (!result || !preview || stale || busy) return
    const { ticket } = result
    setBusy(true)
    setError('')
    try {
      // Without a notification channel, recheck storage here as well.
      const latest = listening.current ? latestRevision.current : await readRevision()
      const state = peerState()
      if (latest > previewRevision.current || state.revision !== previewRevision.current)
        throw Error('本机版本已改变，未替换正文。请重新打开应用后再试。')
      if (state.pending || state.error) throw Error('本机仍有未保存的更改，请保存后重新预览。')
      if (ticket !== generation.current || !client.current) return
      const next = chapterChanges(base, current(base.id), bookId, preview)
      // The writer protects all changed chapters in the same transaction as
      // their new bodies, with a final revision check across other tabs.
      put(next, '*')
      close()
    } catch (e) {
      setError(errorText(e))
      setPreview(undefined)
      setBusy(false)
    }
  }

  const rows = result?.hits ?? []
  const total = rows.reduce((n, row) => n + hitCount(row), 0)
  const amount = rows.reduce((n, row) => n + selectedCount(choice, row), 0)
  const first = page * pageSize
  let cursor = 0
  const groups = rows.flatMap((row) => {
    const start = cursor
    cursor += hitCount(row)
    if (start >= first + pageSize || cursor <= first) return []
    const { chapter, index } = byId.get(row.id)!
    const a = Math.max(0, first - start),
      b = Math.min(first + pageSize, cursor) - start
    return [
      {
        chapter,
        row,
        title: titleFor(chapter, index),
        indexes: Array.from({ length: b - a }, (_, i) => a + i),
      },
    ]
  })

  return (
    <Dialog title="搜索全书正文" close={close} width={640}>
      <div className="bs-panel">
        <div className="bs-bar">
          <div className="bs-input">
            <Search size={17} />
            <input
              autoFocus
              aria-label="查找文本"
              placeholder={options.caseSensitive ? '查找文本，区分大小写' : '查找文本'}
              value={options.query}
              disabled={busy}
              onChange={(e) => search({ ...options, query: e.target.value })}
            />
          </div>
          <div className="bs-options">
            <button
              className="bs-filter"
              aria-pressed={options.caseSensitive}
              disabled={busy}
              onClick={() => search({ ...options, caseSensitive: !options.caseSensitive })}
            >
              区分大小写
            </button>
            <button
              className="bs-filter"
              aria-pressed={options.wholeWord}
              disabled={busy}
              onClick={() => search({ ...options, wholeWord: !options.wholeWord })}
            >
              整词匹配
            </button>
          </div>
        </div>
        <div className="bs-bar bs-replace">
          <div className="bs-input">
            <Replace size={17} />
            <input
              aria-label="替换为"
              placeholder="替换为，留空即删除"
              value={target}
              disabled={busy}
              onChange={(e) => {
                setTarget(e.target.value)
                setPreview(undefined)
                if (result) setError('')
              }}
            />
          </div>
          {preview ? (
            <button className="secondary" disabled={busy} onClick={() => setPreview(undefined)}>
              取消替换
            </button>
          ) : (
            <button className="secondary" disabled={!amount || busy || stale} onClick={prepare}>
              {busy ? '正在准备…' : '预览替换'}
            </button>
          )}
        </div>
        {stale ? (
          <div className="bs-summary" role="alert">
            <span>{staleMessage}</span>
            <button
              className="secondary"
              onClick={() => {
                setBase(p)
                setBusy(false)
                search({ ...options })
              }}
            >
              重新搜索
            </button>
          </div>
        ) : (
          <>
            {error && (
              <p className="bs-error" role="alert">
                {error}
              </p>
            )}
            {!options.query ? (
              <p className="hint">搜索本书 {chapters.length} 章正文。可按章或逐处选择，点击上下文回到原文。</p>
            ) : loading ? (
              <p className="hint" role="status">
                正在搜索全书…
              </p>
            ) : result && !total ? (
              <p className="hint" role="status">
                未找到匹配的正文。
              </p>
            ) : null}
            {!!total && (
              <>
                <div className="bs-summary">
                  <div>
                    <Choice
                      label="全选匹配"
                      disabled={busy}
                      value={checked(amount, total)}
                      toggle={() => select(allHits(amount !== total))}
                    />
                    <span role="status">
                      {rows.length} 章 · {total} 处匹配
                    </span>
                  </div>
                  <span>已选 {amount} 处</span>
                </div>
                {preview && (
                  <div className="bs-confirm">
                    <span>仅修改正文。替换前会保存 {preview.size} 章的快照。</span>
                    <button className="primary" disabled={busy} onClick={save}>
                      {busy
                        ? '正在核对…'
                        : '确认替换' + (amount === total ? '全部' : '已选') + ' ' + amount + ' 处'}
                    </button>
                  </div>
                )}
                <div key={result!.ticket + '-' + page} className="bs-results">
                  {groups.map(({ chapter, row, title, indexes }) => (
                    <section key={row.id}>
                      <div className="bs-chapter">
                        <Choice
                          label={'选择整章 ' + title}
                          disabled={busy}
                          value={checked(selectedCount(choice, row), hitCount(row))}
                          toggle={() => select(toggleChoice(choice, row))}
                        />
                        <strong>{title}</strong>
                        <small>{hitCount(row)} 处</small>
                      </div>
                      {indexes.map((i) => {
                        const from = row.ranges[i * 2],
                          to = row.ranges[i * 2 + 1]
                        const { before, after } = snippet(chapter.text, from, to)
                        const original = chapter.text.slice(from, to)
                        const on = selected(choice, row.id, i)
                        return (
                          <div key={from} className="bs-row">
                            <Choice
                              label={title + ' 第 ' + (i + 1) + ' 处'}
                              disabled={busy}
                              value={on}
                              toggle={() => select(toggleChoice(choice, row, i))}
                            />
                            <button
                              className="bs-context"
                              disabled={busy}
                              onClick={() => jump(chapter, from, to)}
                              title={'定位到' + title + '第 ' + (i + 1) + ' 处'}
                            >
                              <span>
                                {before}
                                <mark>{original}</mark>
                                {preview && on && original !== target && (
                                  <>
                                    {' '}
                                    → <ins>{target || '（删除）'}</ins>
                                  </>
                                )}
                                {after}
                              </span>
                              <ArrowUpRight aria-hidden="true" size={15} />
                            </button>
                          </div>
                        )
                      })}
                    </section>
                  ))}
                </div>
                {total > pageSize && (
                  <div className="bs-pager">
                    <button disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>
                      <ChevronLeft size={15} />
                      上一页
                    </button>
                    <span>
                      {first + 1}–{Math.min(first + pageSize, total)} / {total}
                    </span>
                    <button disabled={first + pageSize >= total || busy} onClick={() => setPage(page + 1)}>
                      下一页
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
