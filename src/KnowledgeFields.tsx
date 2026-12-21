import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Eye, Plus, X } from 'lucide-react'
import { serial } from './story'
import type { EventRecord, Project } from './types'
import './knowledge.css'

type Props = {
  p: Project
  chapterId: string
  value: EventRecord['reveals']
  onChange: (v: EventRecord['reveals']) => void
}
type Rule = NonNullable<EventRecord['reveals']>[number]
const modes = [
  ['default', '默认'],
  ['private', '仅作者'],
  ['custom', '按对象'],
] as const

export function KnowledgeFields({ p, chapterId, value, onChange }: Props) {
  const [editing, setEditing] = useState(false)
  // Keep a temporary copy only until this form closes, so that switching
  // modes while editing doesn't erase a carefully configured list.
  const previous = useRef<Rule[]>([])
  const rules = value ?? []
  const mode = value === undefined ? 'default' : rules.length || editing ? 'custom' : 'private'
  const chapters = useMemo(() => {
    const counters = new Map<string, number>()
    const books = new Map(p.books.map((book) => [book.id, book.title]))
    return p.chapters
      .filter((c) => !c.deleted)
      .map((ch) => {
        const i = (counters.get(ch.bookId) ?? 0) + 1
        counters.set(ch.bookId, i)
        const title = /^第.{1,8}[章回节]/u.test(ch.title) ? ch.title : '第' + serial(i) + '章 ' + ch.title
        return { id: ch.id, title: [books.get(ch.bookId), title.trim()].filter(Boolean).join(' · ') }
      })
  }, [p.chapters, p.books])
  const targets = useMemo(
    () => [{ id: '', name: '读者' }, ...p.people.map((x) => ({ id: x.id, name: x.name }))],
    [p.people],
  )
  const source = chapters.find((ch) => ch.id === chapterId)
  const conflicts = (key: Rule, except = -1) =>
    rules.some((r, i) => i !== except && r.personId === key.personId && r.chapterId === key.chapterId)
  function choose(next: (typeof modes)[number][0]) {
    if (next === mode) return
    if (rules.length) previous.current = rules
    setEditing(next === 'custom')
    if (next === 'custom') {
      const saved = previous.current
      onChange(saved.length ? saved : source ? [{ personId: '', chapterId: source.id }] : [])
    } else onChange(next === 'default' ? undefined : [])
  }
  function update(index: number, change: Partial<Rule>) {
    const next = { ...rules[index], ...change }
    if (!conflicts(next, index)) onChange(rules.map((r, i) => (i === index ? next : r)))
  }
  function nextRule() {
    const start = source ? [source, ...chapters.filter((c) => c !== source)] : chapters
    for (const ch of start)
      for (const t of targets) {
        const rule = { personId: t.id, chapterId: ch.id }
        if (!conflicts(rule)) return rule
      }
  }
  const addition = mode === 'custom' && rules.length ? nextRule() : undefined
  const summary =
    mode === 'default'
      ? source
        ? '读者从关联章获知'
        : '尚未关联章节'
      : rules.length
        ? rules.length + ' 条获知记录'
        : '仅作者'
  return (
    <details className="oc-knowledge">
      <summary>
        <Eye size={16} aria-hidden="true" />
        <strong>知情范围</strong>
        <span>{summary}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="ok-content">
        <div className="ok-modes" role="group" aria-label="知情方式">
          {modes.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              disabled={id === 'custom' && !chapters.length && !rules.length}
              onClick={() => choose(id)}
            >
              {name}
            </button>
          ))}
        </div>
        {mode === 'default' ? (
          <p>
            {source
              ? '读者从关联章节开始知晓。更换关联章时，获知时间随之调整。人物需单独指定。'
              : '事件尚未关联可阅读的章节，目前仅作者可见。'}
          </p>
        ) : mode === 'private' ? (
          <p>这条事件只在作者视角显示，不影响读者和人物已知的状态。</p>
        ) : (
          <>
            <p>只向下列对象揭示。读者按本书章序，人物按故事时间判断。同一对象可在不同作品中分别获知。</p>
            {rules.map((rule, i) => {
              const missingChapter = !chapters.some((ch) => ch.id === rule.chapterId)
              const missingPerson = !targets.some((t) => t.id === rule.personId)
              return (
                <div className="ok-rule" key={i}>
                  <label>
                    知情者
                    <select
                      aria-label={'知情者 ' + (i + 1)}
                      value={rule.personId}
                      onChange={(e) => update(i, { personId: e.target.value })}
                    >
                      {missingPerson && (
                        <option value={rule.personId} disabled>
                          原人物已移除
                        </option>
                      )}
                      {targets.map((t) => (
                        <option key={t.id} value={t.id} disabled={conflicts({ ...rule, personId: t.id }, i)}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    获知章节
                    <select
                      aria-label={'获知章节 ' + (i + 1)}
                      value={rule.chapterId}
                      onChange={(e) => update(i, { chapterId: e.target.value })}
                    >
                      {missingChapter && (
                        <option value={rule.chapterId} disabled>
                          原章节不可用
                        </option>
                      )}
                      {chapters.map((ch) => (
                        <option
                          key={ch.id}
                          value={ch.id}
                          disabled={conflicts({ ...rule, chapterId: ch.id }, i)}
                        >
                          {ch.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ok-remove"
                    aria-label={'移除获知记录 ' + (i + 1)}
                    onClick={() => {
                      const next = rules.filter((_, index) => index !== i)
                      if (!next.length) {
                        previous.current = []
                        setEditing(false)
                      }
                      onChange(next)
                    }}
                  >
                    <X size={16} />
                  </button>
                  {(missingChapter || missingPerson) && (
                    <span className="ok-missing" role="status">
                      原记录暂不生效。请重新选择或移除。
                    </span>
                  )}
                </div>
              )
            })}
            {!rules.length && (
              <label>
                首次获知章节
                <select value="" onChange={(e) => onChange([{ personId: '', chapterId: e.target.value }])}>
                  <option value="" disabled>
                    先选择章节，再设置知情者
                  </option>
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {addition && (
              <button type="button" className="ok-add" onClick={() => onChange([...rules, addition])}>
                <Plus size={15} />
                添加知情者
              </button>
            )}
          </>
        )}
        {!chapters.length && <p>创建章节后即可指定谁在何时获知。</p>}
      </div>
    </details>
  )
}
