import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ImagePlus, Link2, Link2Off, Search, TriangleAlert, X } from 'lucide-react'
import { shots, type Chapter, type Panel, type Project } from './types'
import { excerpt, locate, paragraphs, type Range } from './storyboard'
import { readPicture } from './RecordForm'
import { errorText, Icon } from './ui'

type Props = {
  review?: boolean
  p: Project
  chapter: Chapter
  panel: Panel
  image?: string
  selection?: Range
  update: (part: Partial<Panel>) => void
  setImage: (id: string, src?: string) => void
  jump: (ch: Chapter, r: Range) => void
}

function SourcePicker({
  chapter,
  select,
  close,
}: {
  chapter: Chapter
  select: (r: Range) => void
  close: () => void
}) {
  const [query, search] = useState('')
  const [page, turn] = useState(0)
  const all = useMemo(() => paragraphs(chapter.text), [chapter.text])
  const list = useMemo(
    () =>
      all
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => !query || chapter.text.slice(r.from, r.to).includes(query)),
    [all, chapter.text, query],
  )
  return (
    <div className="sb-picker">
      <div className="sb-row">
        <Search size={16} />
        <input
          type="search"
          aria-label="搜索原文段落"
          placeholder="搜索原文段落"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            turn(0)
          }}
        />
        <Icon icon={X} label="取消重选" onClick={close} />
      </div>
      <small>仅更换出处，保留改编内容。</small>
      {list.slice(page * 5, page * 5 + 5).map(({ r, i }) => (
        <button key={r.from} className="sb-hit" onClick={() => select(r)}>
          <b>第 {i + 1} 段</b>
          {chapter.text.slice(r.from, r.to)}
        </button>
      ))}
      {!list.length && <p>没有匹配的段落</p>}
      {list.length > 5 && (
        <div className="sb-row">
          <button className="flat" disabled={!page} onClick={() => turn(page - 1)}>
            上一组
          </button>
          {page + 1} / {Math.ceil(list.length / 5)}
          <button className="flat" disabled={5 * (page + 1) >= list.length} onClick={() => turn(page + 1)}>
            下一组
          </button>
        </div>
      )}
    </div>
  )
}

export default function Inspector({
  p,
  chapter,
  panel: x,
  image,
  selection,
  update,
  setImage,
  jump,
  review,
}: Props) {
  const [tab, view] = useState(review ? '改编' : '镜头')
  const [binding, bind] = useState('')
  const [busy, loading] = useState(false)
  const [issue, fail] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const source = x.source
  const match = useMemo(() => source && locate(chapter.text, source), [source, chapter.text])
  const who = p.people.find((person) => person.id === x.speakerId)
  const location = p.places.find((place) => place.id === x.placeId)
  const toggle = (id: string) =>
    x.cast.includes(id)
      ? update({ cast: x.cast.filter((t) => t !== id), speakerId: x.speakerId === id ? '' : x.speakerId })
      : update({ cast: [...x.cast, id] })
  function associate(r: Range) {
    update({ source: excerpt(chapter.text, r) })
    bind('')
  }
  async function upload(file: File) {
    loading(true)
    fail('')
    try {
      const data = await readPicture(file)
      if (picker.current?.isConnected) setImage(x.id, data)
    } catch (e) {
      fail(errorText(e))
    } finally {
      loading(false)
    }
  }
  return (
    <aside className="sb-inspector" aria-label="画格设置">
      <div className="sb-switch">
        {['镜头', '人物', '改编'].map((name) => (
          <button key={name} onClick={() => view(name)} aria-pressed={name === tab}>
            {name}
            {name === '改编' && source && !match && <TriangleAlert aria-label="出处待核对" size={14} />}
          </button>
        ))}
      </div>
      <div className="sb-fields" key={x.id + tab}>
        {tab === '镜头' ? (
          <>
            <div className="sb-pair">
              <label>
                景别
                <select
                  aria-label="景别"
                  value={x.shot}
                  onChange={(e) => update({ shot: e.target.value as Panel['shot'] })}
                >
                  {shots.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                地点
                <select
                  aria-label="地点"
                  value={x.placeId}
                  onChange={(e) => update({ placeId: e.target.value })}
                >
                  <option value="">未指定</option>
                  {p.places.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              画面与动作
              <textarea
                aria-label="画面与动作"
                rows={4}
                value={x.action}
                onChange={(e) => update({ action: e.target.value })}
                placeholder="镜头里发生了什么？"
              />
            </label>
            <label>
              说话人
              <select
                aria-label="说话人"
                value={x.speakerId}
                onChange={(e) => {
                  const id = e.target.value
                  update({ speakerId: id, cast: id && !x.cast.includes(id) ? [...x.cast, id] : x.cast })
                }}
              >
                <option value="">旁白或未指定</option>
                {p.people.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              对白与旁白
              <textarea
                aria-label="对白与旁白"
                value={x.dialogue}
                rows={3}
                onChange={(e) => update({ dialogue: e.target.value })}
                placeholder={who?.name || '输入对白或旁白'}
              />
            </label>
            <div className="sb-image-options">
              <div className="sb-row">
                <button className="flat" onClick={() => picker.current?.click()} disabled={busy}>
                  <ImagePlus size={16} />
                  {busy ? '读取中…' : image ? '更换参考图' : '添加参考图'}
                </button>
                {image && (
                  <button className="flat" onClick={() => setImage(x.id)} disabled={busy}>
                    移除参考图
                  </button>
                )}
              </div>
              <input
                type="file"
                hidden
                aria-label="本格参考图"
                ref={picker}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void upload(file)
                }}
              />
              {issue && <p role="alert">{issue}</p>}
              {image ? (
                <img alt="本格参考图" src={image} />
              ) : (
                <small>未指定参考图时，可预览关联人物或地点的已有图片。</small>
              )}
            </div>
          </>
        ) : tab === '人物' ? (
          <>
            <div className="sb-persons">
              <b>出场人物</b>
              {p.people.length === 0 && <p>在「世界观」中添加角色后即可关联。</p>}
              {p.people.map((person) => (
                <button
                  key={person.id}
                  aria-pressed={x.cast.includes(person.id)}
                  onClick={() => toggle(person.id)}
                >
                  {person.avatar && <img src={person.avatar} alt="" />}
                  <span>{person.name}</span>
                  {x.cast.includes(person.id) && <Check size={14} />}
                </button>
              ))}
            </div>
            {(['blocking', 'expression', 'costume'] as const).map((key, i) => (
              <label key={key}>
                {['站位与走位', '表情与视线', '服装与道具'][i]}
                <textarea rows={2} value={x[key]} onChange={(e) => update({ [key]: e.target.value })} />
              </label>
            ))}
            {(location || x.cast.length > 0) && (
              <div className="sb-world">
                <b>世界资料</b>
                {p.people
                  .filter((t) => x.cast.includes(t.id))
                  .map((person) => (
                    <details key={person.id}>
                      <summary>
                        {person.name} · {person.role || '角色'}
                      </summary>
                      <p>{person.bio || '暂无简介'}</p>
                      {person.profile?.map((field) => (
                        <p key={JSON.stringify([field.group, field.label])}>
                          {field.label}　{field.value}
                        </p>
                      ))}
                    </details>
                  ))}
                {location && (
                  <details>
                    <summary>{location.name} · 地点</summary>
                    <p>{location.bio || '暂无简介'}</p>
                  </details>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="sb-origin">
              <div className="sb-row">
                <b>原文出处</b>
                {match && (
                  <button className="flat" onClick={() => jump(chapter, match)}>
                    定位原文
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
              {source && !match && (
                <p role="status">
                  <TriangleAlert size={14} /> 出处待核对，原句已更改或有多处匹配。
                </p>
              )}
              {source ? <blockquote>{source.quote}</blockquote> : <small>尚未关联原文。</small>}
              <div className="sb-link-actions">
                {selection && (
                  <button className="flat" onClick={() => associate(selection)}>
                    关联当前选段
                  </button>
                )}
                <button className="flat" onClick={() => bind(binding === x.id ? '' : x.id)}>
                  <Link2 size={14} />
                  {source ? '重选原文' : '选择原文'}
                </button>
                {source && (
                  <button className="flat" onClick={() => update({ source: undefined })}>
                    <Link2Off size={14} />
                    解除关联
                  </button>
                )}
              </div>
            </div>
            {binding === x.id && <SourcePicker chapter={chapter} select={associate} close={() => bind('')} />}
            <label>
              改编备注
              <textarea
                value={x.notes}
                rows={5}
                onChange={(e) => update({ notes: e.target.value })}
                placeholder="记录与小说不同的安排"
              />
            </label>
            <small>漫画对白、画面与改编备注单独保存，小说原文和人物档案保持原样。</small>
          </>
        )}
      </div>
    </aside>
  )
}
