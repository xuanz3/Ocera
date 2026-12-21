import { useMemo, useState } from 'react'
import { ArrowRight, GitCompare, ChevronDown } from 'lucide-react'
import { branchContent, branchPoints, type Cut } from './forkModel'
import type { Chapter, Project } from './types'
import { differences, type Hunk } from './historyDiff'
import { ensureChapter } from './library'
import { panelList, type Range } from './storyboard'
import { errorText } from './ui'
import './branchPoint.css'

export function BranchPoint({
  p,
  at,
  range,
  cut,
  onCut,
}: {
  p: Project
  at: Chapter
  range?: Range
  cut?: Cut
  onCut: (cut?: Cut) => void
}) {
  const { scenes, rows } = useMemo(() => branchPoints(at.text), [at.text])
  const [type, choose] = useState('all')
  const partial = cut != null && cut.end < at.text.length
  const next = useMemo(() => branchContent(p, at, cut), [p, at, cut])
  const count = next.chapters.filter((c) => c.bookId === at.bookId).length
  const current = rows.findIndex((r) => r.to >= (range?.to || 0))
  const max = rows.length - 2
  const [number, setNumber] = useState(Math.max(0, Math.min(current, max)))
  const select = (v: string, i: number) => {
    choose(v)
    setNumber(i)
    onCut(
      v === 'row'
        ? { end: rows[i].to, label: '第 ' + (i + 1) + ' 段后' }
        : v === 'scene'
          ? scenes[i]
          : v === 'marked' && range
            ? { end: range.to, label: '所选原文后' }
            : undefined,
    )
  }
  const delta = (a: number, b: number) => (a === b ? String(a) : a + ' → ' + b)
  const panels = (project: Project) => project.episodes?.flatMap(panelList).length ?? 0
  return (
    <div className="oc-cut">
      <div className="cut-row">
        <label>
          分叉位置
          <select
            aria-label="分叉位置"
            value={type}
            onChange={(e) =>
              select(e.target.value, e.target.value === 'row' ? Math.max(0, Math.min(current, max)) : 0)
            }
          >
            <option value="all">本章末尾</option>
            {range && range.from < range.to && range.to < at.text.length && (
              <option value="marked">所选原文之后</option>
            )}
            {!!scenes.length && <option value="scene">场景结束处</option>}
            {max >= 0 && <option value="row">指定段落之后</option>}
          </select>
        </label>
        {type === 'row' && (
          <label>
            保留至第几段
            <input
              type="number"
              min={1}
              max={max + 1}
              required
              defaultValue={number + 1}
              onChange={(e) => {
                if (e.target.validity.valid && e.target.value) select('row', e.target.valueAsNumber - 1)
              }}
            />
          </label>
        )}
        {type === 'scene' && (
          <label>
            场景
            <select
              aria-label="分叉场景"
              value={number}
              onChange={(e) => select('scene', Number(e.target.value))}
            >
              {scenes.map((s, i) => (
                <option key={s.end} value={i}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {partial && (
        <blockquote>
          {cut.end > 90 ? '…' : ''}
          {at.text
            .slice(Math.max(0, cut.end - 90), cut.end)
            .replace(/^[\uDC00-\uDFFF]/, '')
            .trimEnd()}
          <b>分叉点</b>
        </blockquote>
      )}
      <details>
        <summary>
          <ChevronDown size={14} />
          本书保留 {count} 章 <span>查看保留范围</span>
        </summary>
        <div className="cut-details">
          <p>整个项目中各项数量的变化</p>
          <div>
            事件 {delta(p.events.length, next.events.length)}　伏笔 {delta(p.clues.length, next.clues.length)}
            　关系 {delta(p.relations.length, next.relations.length)}　画格 {delta(panels(p), panels(next))}
          </div>
          <p>保留人物档案、出场名单、地点、作品和卷大纲、便签及其他作品。回收站和本书后续章节不复制。</p>
          {partial && <p>本章章纲、仅定位到本章的关系、回收标记和其他章节事件在此章的获知记录不复制。</p>}
        </div>
      </details>
      {partial && (
        <p className="cut-warning">本章只带入能定位到分叉点前的事件、伏笔和画格。原稿保留全部记录。</p>
      )}
    </div>
  )
}

export function BranchCompare({ parent, at }: { parent: Project; at: Chapter }) {
  const [state, show] = useState<{ title: string; changes: Hunk[] }>()
  const [pending, setPending] = useState(false)
  const [problem, fail] = useState('')
  async function compare() {
    if (state) {
      show(undefined)
      return
    }
    fail('')
    setPending(true)
    try {
      const original = (await ensureChapter(parent.id, at.id)).chapters.find(
        (c) => c.id === at.id && !c.deleted,
      )
      if (!original || original.deferred) throw Error('原项目没有可用的同一章。')
      show({ title: original.title, changes: differences(original.text, at.text) })
    } catch (e) {
      fail(errorText(e))
    } finally {
      setPending(false)
    }
  }
  const [page, turn] = useState(0)
  return (
    <div className="oc-cut">
      <button
        type="button"
        className="cut-compare"
        disabled={pending}
        aria-expanded={!!state}
        onClick={() => {
          turn(0)
          void compare()
        }}
      >
        <GitCompare size={16} />
        {pending ? '读取原稿…' : state ? '收起对照' : '对照来源项目的同一章'}
      </button>
      {problem && <p role="alert">{problem}</p>}
      {state && (
        <div className="cut-comparison">
          <p>
            {parent.branch?.name || '正史'} · {state.title || '未命名章'} <ArrowRight size={14} /> 当前分支 ·{' '}
            {at.title || '未命名章'}
          </p>
          <small>
            {state.changes.length ? '正文有 ' + state.changes.length + ' 处差异' : '两份正文相同'} ·
            按当前版本比较
          </small>
          {state.changes.slice(page * 8, page * 8 + 8).map((change, i) => (
            <div className="cut-diff" key={i}>
              <div>
                <b>来源</b>
                <span>{change.before || '（空）'}</span>
              </div>
              <div>
                <b>分支</b>
                <span>{change.after || '（空）'}</span>
              </div>
            </div>
          ))}
          {state.changes.length > 8 && (
            <div className="actions">
              <button type="button" className="flat" disabled={!page} onClick={() => turn(page - 1)}>
                上一组
              </button>
              <span>
                {page + 1} / {Math.ceil(state.changes.length / 8)}
              </span>
              <button
                type="button"
                className="flat"
                disabled={(page + 1) * 8 >= state.changes.length}
                onClick={() => turn(page + 1)}
              >
                下一组
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
