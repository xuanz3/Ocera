import type { EventRecord, Clue, Project, Chapter } from './types'
import { facts, ordered } from './story'
import { Dialog } from './ui'
import { ChevronRight } from 'lucide-react'
import { display } from './ChapterTools'

type Props = {
  p: Project
  issues: (EventRecord | Clue)[]
  close: () => void
  edit: (kind: 'event' | 'clue', id: string) => void
  jump: (id: string) => void
}

export function Review({ p, issues, close, edit, jump }: Props) {
  function describe(ch: Chapter) {
    const book = p.books.find((b) => b.id === ch.bookId)
    const index = p.chapters.filter((c) => c.bookId === ch.bookId && !c.deleted).indexOf(ch)
    return (
      (book?.title || '未命名作品') +
      ' · ' +
      (ch.deleted ? (ch.title || '章节') + '（回收站）' : display(ch, index))
    )
  }
  return (
    <Dialog title="原文出处待核对" close={close} width={550}>
      <div className="stack">
        <p className="hint">
          设定仍然保留。点击记录可更改出处，选中修订后的正文再打开此处，即可关联新原文。建议核对的范围仅依据已建立的关联。
        </p>
        {issues.map((t) => {
          const isEvent = 'personId' in t
          const source = p.chapters.find((c) => c.id === t.chapterId)
          const person = isEvent ? p.people.find((h) => h.id === t.personId) : undefined
          const affected = p.chapters.filter((c) => {
            if (c.deleted || c === source) return false
            if (!isEvent) return c.id === t.resolvedId
            if (!person || !c.people.includes(person.id)) return false
            if (ordered(p, c, t.chapterId, t.time) === false) return false
            if (!t.field) return true
            const state = facts(p, c, person.id)
            return state.result.get(t.field)?.id === t.id || state.uncertain.has(t.field)
          })
          return (
            <section className="shelf-item" key={t.id}>
              <button className="action-row" onClick={() => edit(isEvent ? 'event' : 'clue', t.id)}>
                <span>
                  <b>{t.title}</b>
                  {person && isEvent && (
                    <small>{[person.name, t.field, t.value].filter(Boolean).join(' · ')}</small>
                  )}
                  {t.quote && <small>「{t.quote}」</small>}
                </span>
                <ChevronRight />
              </button>
              {source && (
                <button className="review-link" onClick={() => jump(source.id)}>
                  直接引用　{describe(source)}
                </button>
              )}
              {affected.length > 0 && (
                <details className="review-more">
                  <summary>建议核对 {affected.length} 章</summary>
                  {affected.map((c) => (
                    <button className="review-link" key={c.id} onClick={() => jump(c.id)}>
                      {describe(c)}
                    </button>
                  ))}
                </details>
              )}
            </section>
          )
        })}
      </div>
    </Dialog>
  )
}
