import { useMemo, useState } from 'react'
import { ArrowRight, Clapperboard, Plus, Rows3, TextQuote } from 'lucide-react'
import { makeSheets, paragraphs, type Range } from './storyboard'
import { uid, type Chapter, type Project, type Episode, type Sheet } from './types'

type Props = {
  p: Project
  chapter: Chapter
  selection?: Range
  existing?: Episode
  add: (episode: Episode, panel: string) => void
  cancel: () => void
}

export function LayoutSwitch({
  layout,
  select,
}: {
  layout: Episode['layout']
  select: (layout: Episode['layout']) => void
}) {
  return (
    <div className="sb-switch" role="group" aria-label="漫画形式">
      <button type="button" aria-pressed={layout === 'pages'} onClick={() => select('pages')}>
        <Clapperboard size={14} />
        页漫
      </button>
      <button type="button" aria-pressed={layout === 'strip'} onClick={() => select('strip')}>
        <Rows3 size={14} />
        条漫
      </button>
    </div>
  )
}

export function BoardCreate({ p, chapter, selection, existing, add, cancel }: Props) {
  const [basis, choose] = useState(selection ? 'selection' : chapter.text.trim() ? 'all' : 'blank')
  const [layout, select] = useState<Episode['layout']>(existing?.layout ?? 'pages')
  const [title, rename] = useState(chapter.title)
  const [perPage, divide] = useState(3)
  const [startInput, from] = useState('1')
  const [countInput, take] = useState<string>()
  const rows = useMemo(
    () => (basis === 'blank' ? [] : paragraphs(chapter.text, basis === 'selection' ? selection : undefined)),
    [chapter.text, basis, selection],
  )
  const start = Number(startInput) - 1
  const limit = Math.min(120, Math.max(0, rows.length - start))
  const count = Number(countInput ?? limit)
  const validRange =
    Number.isInteger(start) && start >= 0 && Number.isInteger(count) && count >= 1 && count <= limit
  const chosen = validRange ? rows.slice(start, start + count) : []
  const valid = basis === 'blank' || !!chosen.length
  const { people, places } = p
  const place = places.find((x) => x.id === chapter.placeId)
  const cast = people.filter((x) => chapter.people.includes(x.id))
  function submit(append: boolean) {
    if (!valid) return
    const pages: Sheet[] = makeSheets(p, chapter, chosen, perPage)
    const ep =
      append && existing
        ? { ...existing, pages: [...existing.pages, ...pages] }
        : {
            id: uid(),
            title: title.trim() || chapter.title || '未命名分镜',
            chapterId: chapter.id,
            layout,
            pages,
          }
    add(ep, pages[0].panels[0].id)
  }
  return (
    <div className="sb-setup">
      <section className="sb-form">
        <div className="sb-heading">
          <h3>新建一话</h3>
          {existing && (
            <button className="flat" onClick={cancel}>
              取消
            </button>
          )}
        </div>
        <p>一段拆为一格。改编稿单独保存，随时可以回到原文。</p>
        <label>
          本话标题
          <input
            aria-label="本话标题"
            value={title}
            placeholder="未命名分镜"
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <div className="sb-row">
          <span>漫画形式</span>
          <LayoutSwitch layout={layout} select={select} />
        </div>
        <label>
          取材范围
          <select
            aria-label="取材范围"
            value={basis}
            onChange={(e) => {
              choose(e.target.value)
              from('1')
              take(undefined)
            }}
          >
            {selection && <option value="selection">当前选段</option>}
            <option value="all">本章正文</option>
            <option value="blank">空白分镜</option>
          </select>
        </label>
        {basis !== 'blank' && (
          <>
            {rows.length > 1 && (
              <div className="sb-pair">
                <label>
                  起始段落
                  <input
                    type="number"
                    min={1}
                    max={rows.length}
                    value={startInput}
                    onChange={(e) => {
                      from(e.target.value)
                      take(undefined)
                    }}
                  />
                </label>
                <label>
                  段落数
                  <input
                    type="number"
                    min={1}
                    max={limit}
                    value={countInput ?? limit}
                    onChange={(e) => take(e.target.value)}
                  />
                </label>
              </div>
            )}
            {rows.length > 120 && <small>每次最多拆 120 段，剩余段落可分批追加到同一话。</small>}
            {!validRange && rows.length > 0 && (
              <small role="alert">起始段落可选 1 至 {rows.length}，段落数不能超过余下的段落。</small>
            )}
            <label>
              每页格数
              <select aria-label="每页格数" value={perPage} onChange={(e) => divide(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((k) => (
                  <option value={k} key={k}>
                    {k} 格
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <div className="sb-create-actions">
          <button className="primary" disabled={!valid} onClick={() => submit(false)}>
            <Plus size={16} />
            创建分镜
          </button>
          {existing && (
            <button className="secondary" disabled={!valid} onClick={() => submit(true)}>
              追加到当前话
              <ArrowRight size={15} />
            </button>
          )}
        </div>
        {existing && <small>追加时沿用「{existing.title || '未命名分镜'}」的标题与形式。</small>}
      </section>
      <section className="sb-extract">
        <div className="sb-row">
          <h3>
            <TextQuote size={18} />
            拆分预览
          </h3>
          <span>
            {basis === 'blank'
              ? '1 页 · 1 格'
              : Math.ceil(chosen.length / perPage) + ' 页 · ' + chosen.length + ' 格'}
          </span>
        </div>
        <div className="sb-source-preview">
          {(place?.image || p.cover) && <img alt="" src={place?.image || p.cover} />}
          {(cast.length > 0 || place) && (
            <div className="sb-people">
              {cast.map((x) => (
                <span key={x.id}>
                  {x.avatar && <img src={x.avatar} alt="" />}
                  {x.name}
                </span>
              ))}
              <span>{place?.name}</span>
            </div>
          )}
          {chosen.map((row, i) => (
            <div key={row.from} className="sb-excerpt">
              <small>{!(i % perPage) ? '第 ' + (i / perPage + 1) + ' 页' : ''}</small>
              <p>{chapter.text.slice(row.from, row.to)}</p>
            </div>
          ))}
          {!chosen.length && (
            <p className="sb-empty">
              {basis === 'blank'
                ? '先创建一格空白画面，再添加对白或参考图。'
                : '没有可拆分的正文，请调整范围或选择空白分镜。'}
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
