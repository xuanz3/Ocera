import { useEffect, useMemo, useState } from 'react'
import { Trash2, Undo2, History } from 'lucide-react'
import type { Chapter, Project } from './types'
import { chapter, serial, size } from './story'
import { flush, put, chapterWords } from './library'
import { differences, restoreHunk } from './historyDiff'
import { BookSearchPanel, type JumpMatch } from './BookSearch'
import './history.css'
import { getHistory } from './storage'
import { Dialog, errorText, shortDate } from './ui'

export function display(c: Chapter, i: number) {
  return /^(第[^ ]{1,8}[章回节]|序$)/u.test(c.title)
    ? c.title
    : '第' + serial(i + 1) + '章' + (c.title ? '　' + c.title : '')
}
export function volumeTitle(v: string, i: number) {
  return /^第.{1,6}卷/.test(v) ? v : '第' + serial(i + 1) + '卷　' + v
}
type Props = {
  p: Project
  bookId: string
  list: Chapter[]
  at?: Chapter
  go: (c: Chapter | undefined) => void
  close: () => void
}
export function ChapterForm({ p, bookId, list, at, go, close, create }: { create: boolean } & Props) {
  const c = create ? undefined : at
  const [name, setName] = useState(c?.title || '')
  const [volume, setVolume] = useState(at?.volume || list.at(-1)?.volume || '第一卷')
  const [outline, setOutline] = useState(c?.outline || '')
  const [time, setTime] = useState(c?.time || '')
  const [day, setDay] = useState(c?.day?.toString() || '')
  const [remove, setRemove] = useState(false)
  const [position, setPosition] = useState(c ? list.indexOf(c) : at ? list.indexOf(at) + 1 : list.length)
  const volumes = [...new Set(list.map((ch) => ch.volume))]
  const others = list.filter((ch) => ch !== c)
  function submit() {
    const item = {
      ...(c || chapter(bookId)),
      title: name.trim(),
      time,
      day: day === '' ? undefined : Number(day),
      outline,
      volume: volume.trim() || '第一卷',
      modified: Date.now(),
    }
    const next = [...others]
    next.splice(position, 0, item)
    const chapters = [...p.chapters.filter((ch) => ch.bookId !== bookId || ch.deleted), ...next]
    put({ ...p, chapters })
    go(item)
  }
  const sources = c
    ? p.events.filter((t) => t.chapterId === c.id || t.reveals?.some((r) => r.chapterId === c.id)).length +
      p.clues.filter((t) => t.chapterId === c.id || t.resolvedId === c.id).length +
      (p.episodes?.filter((ep) => ep.chapterId === c.id).length ?? 0) +
      p.relations.filter((t) => t.chapterId === c.id).length
    : 0
  return (
    <Dialog title={remove ? '移至回收站' : create ? '新建章节' : '章节设置'} close={close}>
      {remove && c ? (
        <div className="stack">
          <p>
            将「{display(c, list.indexOf(c))}」移至回收站，保留正文和 {sources} 条关联记录。可从回收站恢复。
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setRemove(false)}>
              取消
            </button>
            <button
              className="danger"
              onClick={() => {
                put(
                  { ...p, chapters: p.chapters.map((a) => (a === c ? { ...c, deleted: Date.now() } : a)) },
                  c.id,
                )
                go(others[position] || others.at(-1))
              }}
            >
              确认移入
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label>
            章节名
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="章节序号自动生成"
            />
          </label>
          <div className="duo">
            <label>
              分卷
              <input
                list="volumes"
                value={volume}
                placeholder="输入新卷名或选择已有卷"
                onChange={(e) => setVolume(e.target.value)}
              />
              <datalist id="volumes">
                {volumes.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </label>
            <label>
              章节位置
              <select value={position} onChange={(e) => setPosition(+e.target.value)}>
                <option value={0}>全书开头</option>
                {others.map((t, i) => (
                  <option key={t.id} value={i + 1}>
                    {display(t, list.indexOf(t))} 之后
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="duo">
            <label>
              故事时间
              <input placeholder="雪停后的清晨" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label>
              世界时间序号
              <input
                type="number"
                step="any"
                placeholder="例如 12.5"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
          </div>
          <p className="hint">
            同一世界按序号从小到大推演。未填序号时，按本书章节顺序显示，跨作品的先后暂不推断。
          </p>
          <label>
            章节大纲
            <textarea
              rows={4}
              value={outline}
              onChange={(e) => setOutline(e.target.value)}
              placeholder="记下这一章的情节、冲突或转折…"
            />
          </label>
          <div className="actions">
            {c && (
              <button type="button" onClick={() => setRemove(true)} className="danger">
                <Trash2 size={15} />
                移至回收站
              </button>
            )}
            <span className="grow" />
            <button className="primary">{c ? '保存更改' : '创建章节'}</button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
export function Trash({ p, go, close }: Props) {
  const list = p.chapters.filter((c) => c.deleted)
  return (
    <Dialog title="章节回收站" close={close}>
      <div className="stack">
        {list.length ? (
          list.map((c) => (
            <button
              key={c.id}
              className="action-row"
              onClick={() => {
                put({ ...p, chapters: p.chapters.map((t) => (t === c ? { ...c, deleted: undefined } : t)) })
                go(c)
              }}
            >
              <Undo2 />
              <span>
                <b>恢复「{c.title || '未命名章节'}」</b>
                <small>
                  {p.books.find((b) => b.id === c.bookId)?.title} · {shortDate(c.deleted!)} · {chapterWords(c)}{' '}
                  字
                </small>
              </span>
            </button>
          ))
        ) : (
          <p className="hint">这里还没有删除的章节。</p>
        )}
      </div>
    </Dialog>
  )
}
export function Versions({ p, at: c, close }: Props & { at: Chapter }) {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getHistory>>>([])
  const [error, setError] = useState('')
  const [active, select] = useState(0)
  useEffect(() => {
    flush()
      .then(() => getHistory(p.id, c.id))
      .then(setHistory)
      .catch((e) => setError(errorText(e)))
  }, [])
  const rev = history[active]
  const [part, selectPart] = useState(0)
  const changes = useMemo(() => (rev ? differences(rev.text, c.text) : []), [rev, c.text])
  const hunk = changes[part]
  const [full, showFull] = useState(false)
  function restore(text: string, title: string) {
    put(
      {
        ...p,
        chapters: p.chapters.map((t) => (t.id === c.id ? { ...t, text, title, modified: Date.now() } : t)),
      },
      c.id,
    )
    close()
  }
  return (
    <Dialog title="章节历史" close={close} width={650}>
      <div className="stack">
        <p className="hint">
          保留最近 30 版。约每分钟或累计改动 500 字留稿，删除百字、清空、批量替换和恢复前也会留稿。
        </p>
        {error && <p role="alert">{error}</p>}
        {rev && (
          <>
            <select
              aria-label="历史快照"
              value={active}
              onChange={(e) => {
                select(+e.target.value)
                selectPart(0)
              }}
            >
              {history.map((t, i) => (
                <option key={i} value={i}>
                  {shortDate(t.date)}　{t.title || '未命名'} · {size(t.text)} 字
                </option>
              ))}
            </select>
            <div className="oc-history-tools">
              <strong>
                {changes.length} 处正文差异{rev.title !== c.title ? ' · 标题有变' : ''}
              </strong>
              <button className="flat" onClick={() => showFull(!full)}>
                {full ? '查看差异' : '查看全文'}
              </button>
              {hunk && !full && (
                <>
                  <button className="secondary" disabled={!part} onClick={() => selectPart(part - 1)}>
                    上一处
                  </button>
                  <span>
                    {part + 1} / {changes.length}
                  </span>
                  <button
                    className="secondary"
                    disabled={part === changes.length - 1}
                    onClick={() => selectPart(part + 1)}
                  >
                    下一处
                  </button>
                </>
              )}
            </div>
            <div className="duo oc-history" key={active + '-' + part + '-' + full}>
              {[rev, c].map((item, i) => (
                <div key={i}>
                  <h3>
                    {i ? '当前稿' : '快照'} · {size(item.text)} 字
                  </h3>
                  <div className="revision">
                    <b>{item.title || '未命名'}</b>
                    {'\n'}
                    {full || !hunk ? (
                      item.text
                    ) : (
                      <>
                        {hunk.start > 80 ? '…' : ''}
                        {c.text.slice(Math.max(0, hunk.start - 80), hunk.start)}
                        <mark>{(i ? hunk.after : hunk.before) || '〔空〕'}</mark>
                        {c.text.slice(hunk.start + hunk.after.length, hunk.start + hunk.after.length + 80)}
                        {hunk.start + hunk.after.length + 80 < c.text.length ? '…' : ''}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="oc-history-tools">
              <button
                className="secondary"
                onClick={() => {
                  put(p, c.id)
                  close()
                }}
              >
                <History size={16} />
                保存当前快照
              </button>
              {rev.title !== c.title && (
                <button className="secondary" onClick={() => restore(c.text, rev.title)}>
                  仅恢复标题
                </button>
              )}
              {hunk && !full && (
                <button className="secondary" onClick={() => restore(restoreHunk(c.text, hunk), c.title)}>
                  仅恢复此处
                </button>
              )}
              <button
                className="primary"
                disabled={c.title === rev.title && c.text === rev.text}
                onClick={() => restore(rev.text, rev.title)}
              >
                恢复此版本
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
export function BookSearch(props: Props & { jumpMatch?: JumpMatch }) {
  return <BookSearchPanel key={props.p.id + '/' + props.bookId} {...props} titleFor={display} />
}
