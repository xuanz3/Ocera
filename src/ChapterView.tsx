import { useMemo, useState } from 'react'
import { BookOpen, ChevronRight, Eye, ListFilter } from 'lucide-react'
import { replayBook, replayFrame } from './replayModel'
import { serial } from './story'
import type { Chapter, Project } from './types'
import './chapterView.css'

type Props = { p: Project; at: Chapter; jump: (chapterId: string, quote?: string) => void }
export function ChapterView({ p, at, jump }: Props) {
  const [person, pick] = useState('')
  const [prior, showPrior] = useState(false)
  const [size, more] = useState(16)
  const book = useMemo(() => replayBook(p, at.bookId, at), [p, at])
  const cast = useMemo(() => {
    const ids = new Set<string>()
    for (let i = 0; i <= book.cutoff; i++) for (const id of book.chapters[i].people) ids.add(id)
    // A character only mentioned in an author's secret must not appear
    // in the picker before their debut or an explicit knowledge record.
    for (const e of book.entries) {
      if ((book.order.get(e.chapterId) ?? Infinity) > book.cutoff) continue
      for (const r of e.reveals ?? [])
        if (r.personId && (book.order.get(r.chapterId) ?? Infinity) <= book.cutoff) ids.add(r.personId)
    }
    return p.people.filter((h) => ids.has(h.id))
  }, [p.people, book])
  const known = cast.some((c) => c.id === person)
  const frame = useMemo(
    () => replayFrame(book, book.cutoff, person ? { personId: person } : 'reader', prior),
    [book, person, prior],
  )
  const rows = useMemo(() => frame.events.slice().sort((a, b) => b.source - a.source), [frame])
  const fields = prior ? frame.facts : frame.facts.filter((r) => r.changed)
  return (
    <div className="chapter-view">
      <section>
        <label>
          <Eye size={15} />
          截至第{serial(book.cutoff + 1)}章
        </label>
        <select
          value={person}
          aria-label="核对视角"
          onChange={(e) => {
            pick(e.target.value)
            more(16)
          }}
        >
          <option value="">读者视角</option>
          {person && !known && (
            <option value={person} disabled>
              所选人物
            </option>
          )}
          {cast.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="cv-modes" role="group" aria-label="获知时间">
          <button
            aria-pressed={!prior}
            onClick={() => {
              showPrior(false)
              more(16)
            }}
          >
            本章新知
          </button>
          <button
            aria-pressed={prior}
            onClick={() => {
              showPrior(true)
              more(16)
            }}
          >
            全部已知
          </button>
        </div>
      </section>
      {!!fields.length && (
        <section>
          <h3>
            <ListFilter size={15} />
            {prior ? '人物状态' : '状态变化'}
          </h3>
          {fields.slice(0, size).map((f) => (
            <div key={f.id} className="cv-fact">
              <small>
                {f.person} · {f.field}
              </small>
              <div>
                {!prior && f.before && (
                  <>
                    <span>{f.before}</span>
                    <ChevronRight size={12} />
                  </>
                )}
                <strong>{f.after}</strong>
              </div>
            </div>
          ))}
        </section>
      )}
      <section>
        <h3>
          <BookOpen size={15} />
          已知事件 <small>{rows.length}</small>
        </h3>
        {rows.slice(0, size).map((r) => (
          <button
            className="cv-event"
            key={r.id}
            title="回到事件出处"
            onClick={() => jump(r.chapterId, p.events.find((e) => e.id === r.id)?.quote || undefined)}
          >
            <span>{r.title}</span>
            <small>第{serial(r.source + 1)}章</small>
            <ChevronRight size={13} />
          </button>
        ))}
        {!rows.length && (
          <p>
            {prior ? '还没有已知事件。' : '本章没有新获知的事件。'}
            {person
              ? '在「记录剧情变化」中展开知情范围，指定人物和获知章节。'
              : '未单独设置时，读者从事件关联章起获知。'}
          </p>
        )}
        {Math.max(fields.length, rows.length) > size && (
          <button className="cv-more" onClick={() => more((n) => n + 16)}>
            加载更多
          </button>
        )}
      </section>
    </div>
  )
}
