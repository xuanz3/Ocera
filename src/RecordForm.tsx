import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowUpRight, Check, ImagePlus, TriangleAlert, Trash2 } from 'lucide-react'
import { facts, quoteState, serial } from './story'
import { image } from './storage'
import { uid, type Chapter, type Project } from './types'
import { current as liveProject, ensureProject } from './library'
import { renamed } from './prose'
import { ProfileFields } from './ProfileFields'
import { KnowledgeFields } from './KnowledgeFields'
import './record.css'

type Props = {
  kind: 'person' | 'place' | 'event' | 'clue' | 'relation'
  id?: string
  p: Project
  at?: Chapter
  quote: string
  save: (p: Project, checkpoint?: string) => void
  close: () => void
  jump: (chapterId: string, quote?: string) => void
}

const titles = { person: '人物', place: '地点', event: '剧情事件', clue: '伏笔', relation: '关系' }
function put<T extends { id: string }>(rows: T[], item: T) {
  return rows.some((r) => r.id === item.id) ? rows.map((r) => (r.id === item.id ? item : r)) : [...rows, item]
}

function renamePreview(project: Project, from: string, to: string) {
  if (!from || !to || from === to) throw Error('请先填写不同的新姓名。')
  type Hit = { id: string; title: string; count: number; fields: string; example: string }
  const groups = new Map<string, Hit[]>()
  const quotes = new Map<string, [string, string][]>()
  for (const [label, items] of [
    ['伏笔引句', project.clues],
    ['事件引句', project.events],
  ] as const) {
    for (const row of items) {
      if (!row.chapterId || !row.quote) continue
      if (!quotes.has(row.chapterId)) quotes.set(row.chapterId, [])
      quotes.get(row.chapterId)!.push([label, row.quote])
    }
  }
  const ids = new Set<string>()
  const numbers = new Map<string, number>()
  for (const ch of project.chapters) {
    if (ch.deleted) continue
    if (ch.deferred) throw Error('章节尚未全部载入，请重新预览。')
    const n = (numbers.get(ch.bookId) ?? 0) + 1
    numbers.set(ch.bookId, n)
    const fields = new Map<string, number>()
    let example = '',
      count = 0
    for (const [field, text] of [
      ['正文', ch.text],
      ['标题', ch.title],
      ['章纲', ch.outline],
      ...(quotes.get(ch.id) ?? []),
    ]) {
      let pos = text.indexOf(from)
      if (pos < 0) continue
      if (!example)
        example =
          field +
          ' · ' +
          (pos > 14 ? '…' : '') +
          text.slice(Math.max(0, pos - 14), pos + from.length + 18) +
          (pos + from.length + 18 < text.length ? '…' : '')
      while (pos !== -1) {
        fields.set(field, (fields.get(field) ?? 0) + 1)
        count++
        pos = text.indexOf(from, pos + from.length)
      }
    }
    if (!count) continue
    ids.add(ch.id)
    if (!groups.has(ch.bookId)) groups.set(ch.bookId, [])
    groups.get(ch.bookId)!.push({
      id: ch.id,
      title: '第' + serial(n) + '章 ' + ch.title,
      count,
      example,
      fields: [...fields].map(([k, v]) => k + ' ' + v).join(' · '),
    })
  }
  const books = [...groups].map(([id, rows]) => ({
    id,
    title: project.books.find((b) => b.id === id)?.title || '未命名作品',
    rows,
    total: rows.reduce((total, row) => total + row.count, 0),
  }))
  return { project, from, to, books, ids, confirmed: false }
}

export async function readPicture(file: File) {
  if (file.size >= 48 * 1024 * 1024) throw new Error('图片编码后将超过直连迁移上限，请选择小于 48 MiB 的图片。')
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reader.onabort = () => reject(new Error('图片未能读取，请重新选择。'))
    reader.readAsDataURL(file)
  })
  if (!image(data)) throw new Error('请选择有效的 PNG、JPEG、WebP 或 GIF 图片。')
  const preview = new Image()
  preview.src = data
  try {
    await preview.decode()
  } catch {
    throw new Error('设备无法打开这张图片，请检查文件是否完整。')
  }
  return data
}

export default function RecordForm(props: Props) {
  return <RecordEditor key={[props.p.id, props.kind, props.id].join('/')} {...props} />
}

function RecordEditor({ kind, id, p, at, quote, save, close, jump }: Props) {
  const person = kind === 'person' ? p.people.find((x) => x.id === id) : undefined
  const place = kind === 'place' ? p.places.find((x) => x.id === id) : undefined
  const event = kind === 'event' ? p.events.find((x) => x.id === id) : undefined
  const clue = kind === 'clue' ? p.clues.find((x) => x.id === id) : undefined
  const relation = kind === 'relation' ? p.relations.find((x) => x.id === id) : undefined
  const current = at && p.chapters.find((c) => c.id === at.id && !c.deleted)
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [removing, setRemoving] = useState(false)
  const [leaving, setLeaving] = useState('')
  const [initial] = useState(() => ({
    title: person?.name ?? place?.name ?? event?.title ?? clue?.title ?? relation?.label ?? '',
    picture: person?.avatar ?? place?.image ?? '',
    role: person?.role ?? '',
    aliases: person?.aliases ?? '',
    profile: person?.profile ?? [],
    reveals: event?.reveals,
    detail: person?.bio ?? place?.bio ?? clue?.note ?? '',
    x: String(place?.x ?? 15 + ((35 + 37 * p.places.length) % 71)),
    y: String(place?.y ?? 15 + ((35 + 23 * p.places.length) % 71)),
    linked: !id || !!(kind === 'person' ? current?.people.includes(id) : current?.placeId === id),
    chapterId: id ? (event?.chapterId ?? clue?.chapterId ?? relation?.chapterId ?? '') : (current?.id ?? ''),
    excerpt: id ? (event?.quote ?? clue?.quote ?? '') : current ? quote : '',
    resolvedId: clue?.resolvedId ?? '',
    personId: event?.personId ?? '',
    field: event?.field ?? '',
    value: event?.value ?? '',
    time: String(event?.time ?? ''),
    a: relation?.a ?? '',
    b: relation?.b ?? '',
  }))
  const [d, setDraft] = useState(initial)
  const initialPerson = useRef(person)
  const request = useRef(0)
  const [preview, setPreview] = useState<ReturnType<typeof renamePreview>>()
  const [loading, setLoading] = useState(false)
  const changingName = !!(person && initial.title && d.title.trim() && d.title.trim() !== initial.title)
  const stale = !!preview && preview.project !== p
  const replacing = !!preview?.ids.size
  async function previewRename() {
    if (!changingName || busy || loading) return
    const token = ++request.current
    setLoading(true)
    setProblem('')
    setPreview(undefined)
    try {
      const project = await ensureProject(p.id)
      if (token !== request.current) return
      if (project.people.find((x) => x.id === id) !== initialPerson.current)
        throw Error('人物资料已更新，请重新打开后再改名。')
      setPreview(renamePreview(project, initial.title, d.title.trim()))
    } catch (err) {
      if (token === request.current)
        setProblem(err instanceof Error ? err.message : '未能载入全部作品，请重试。')
    } finally {
      setLoading(false)
    }
  }
  const chosenCount =
    preview?.books.reduce(
      (total, book) =>
        total + book.rows.reduce((sum, row) => sum + (preview.ids.has(row.id) ? row.count : 0), 0),
      0,
    ) ?? 0

  function patch(change: Partial<typeof initial>) {
    if (change.title !== undefined) {
      request.current++
      setPreview(undefined)
    }
    setDraft((old) => ({ ...old, ...change }))
    setProblem('')
  }
  function bind(key: Exclude<keyof typeof initial, 'linked' | 'profile' | 'reveals'>) {
    return {
      value: d[key],
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        patch({ [key]: e.target.value }),
    }
  }
  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (!file) return
    setBusy(true)
    setProblem('')
    try {
      patch({ picture: await readPicture(file) })
    } catch (err) {
      setProblem(err instanceof Error ? err.message : '图片未能读取。')
    } finally {
      setBusy(false)
    }
  }

  const isProfile = kind === 'person' || kind === 'place'
  const source = p.chapters.find((c) => c.id === d.chapterId)
  const replacement = current && p.places.find((x) => x.id === current.placeId && x.id !== id)
  const chapterNames = useMemo(() => {
    const names = new Map<string, string>()
    const books = new Map(p.books.map((book) => [book.id, book.title]))
    const counts = new Map<string, number>()
    for (const c of p.chapters) {
      if (c.deleted) continue
      const i = (counts.get(c.bookId) ?? 0) + 1
      counts.set(c.bookId, i)
      names.set(
        c.id,
        [books.get(c.bookId), '第' + serial(i) + '章 ' + c.title].filter(Boolean).join(' · ').trim(),
      )
    }
    return names
  }, [p.chapters, p.books])
  const related =
    id && isProfile
      ? p.chapters.filter((c) => (kind === 'person' ? c.people.includes(id) : c.placeId === id))
      : []
  const events = person ? p.events.filter((e) => e.personId === person.id) : []
  const knowledge = person ? p.events.filter((e) => e.reveals?.some((r) => r.personId === person.id)) : []
  const ties = person ? p.relations.filter((r) => r.a === person.id || r.b === person.id) : []
  const panels =
    (id &&
      isProfile &&
      p.episodes
        ?.flatMap((ep) => ep.pages)
        .flatMap((pg) => pg.panels)
        .filter((x) => (kind === 'person' ? x.cast.includes(id) : x.placeId === id))) ||
    []
  const references = [
    panels.length && panels.length + ' 格分镜',
    related.length && related.length + ' 个章节',
    events.length && events.length + ' 条剧情事件',
    knowledge.length && knowledge.length + ' 条知情记录',
    ties.length && ties.length + ' 条关系',
  ]
    .filter(Boolean)
    .join('、')
  const state = useMemo(() => person && facts(p, current, person.id), [p, current, person])
  const missed = d.excerpt && (!d.chapterId || quoteState(p, d.chapterId, d.excerpt))
  const blocked =
    kind === 'relation' && p.people.length < 2
      ? '请先在世界中添加至少两位人物，再建立关系。'
      : kind === 'clue' && !chapterNames.size && !clue
        ? '伏笔需要关联原文，请先在作品中创建章节。'
        : ''

  function finish(change: Partial<Project>) {
    save({ ...p, ...change, modified: Date.now() })
    close()
  }
  function remove() {
    if (!id || references || !removing) return
    const field = (
      { person: 'people', place: 'places', relation: 'relations', event: 'events', clue: 'clues' } as const
    )[kind]
    finish({ [field]: p[field].filter((row) => row.id !== id) })
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || loading || blocked || removing || leaving) return
    const title = d.title.trim()
    if (!title) return setProblem('请填写' + (isProfile ? '名称。' : kind === 'relation' ? '关系。' : '标题。'))
    const key = id || uid()
    const chapterId = d.chapterId
    if (chapterId && !source) return setProblem('关联章节不存在，请重新选择。')
    if (kind === 'event') {
      if (
        d.reveals?.some(
          (rule) =>
            !p.chapters.some((c) => c.id === rule.chapterId) ||
            (rule.personId && !p.people.some((a) => a.id === rule.personId)),
        )
      )
        return setProblem('知情记录引用的角色或章节已不存在，请重新选择。')
      const field = d.field.trim()
      const value = d.value.trim()
      if ((field || value) && (!field || !value || !d.personId))
        return setProblem('记录状态变化时，请同时填写人物、属性和变化后的状态。')
      if (d.personId && !p.people.some((x) => x.id === d.personId)) return setProblem('请重新选择关联人物。')
      const time = d.time.trim() ? Number(d.time) : undefined
      if (time !== undefined && !Number.isFinite(time)) return setProblem('请填写有效的时间序号。')
      finish({
        events: put(p.events, {
          id: key,
          title,
          chapterId,
          personId: d.personId,
          field,
          value,
          time,
          reveals: d.reveals,
          quote: d.excerpt,
        }),
      })
    } else if (kind === 'clue') {
      if (!chapterId) return setProblem('请选择埋下伏笔的章节。')
      if (d.resolvedId && !p.chapters.some((c) => c.id === d.resolvedId))
        return setProblem('请重新选择回收章节。')
      finish({
        clues: put(p.clues, {
          id: key,
          title,
          note: d.detail,
          chapterId,
          resolvedId: d.resolvedId || undefined,
          quote: d.excerpt,
        }),
      })
    } else if (kind === 'relation') {
      if (d.a === d.b || ![d.a, d.b].every((v) => p.people.some((x) => x.id === v)))
        return setProblem('请选择两位不同的人物。')
      finish({
        relations: put(p.relations, {
          id: key,
          a: d.a,
          b: d.b,
          label: title,
          chapterId: chapterId || undefined,
        }),
      })
    } else {
      const updated = p.chapters.map((c) => {
        if (c.id !== current?.id) return c
        if (kind === 'person') {
          if (c.people.includes(key) === d.linked) return c
          const people = d.linked ? [...c.people, key] : c.people.filter((x) => x !== key)
          return { ...c, people, modified: Date.now() }
        }
        const placeId = d.linked ? key : c.placeId === key ? '' : c.placeId
        return placeId === c.placeId ? c : { ...c, placeId, modified: Date.now() }
      })
      if (kind === 'person') {
        if (id) {
          try {
            if (person !== initialPerson.current || liveProject(p.id) !== p)
              return setProblem('人物或作品已更新，请重新打开后再保存。')
          } catch {
            return setProblem('项目已移除，无法保存本次修改。')
          }
        }
        if (preview && (stale || preview.to !== title || preview.from !== person?.name))
          return setProblem('作品或姓名已更新，请重新预览。')
        if (replacing && !preview?.confirmed) return setProblem('请确认替换范围，或选择只改人物档案。')
        const next = {
          ...p,
          modified: Date.now(),
          chapters: updated,
          people: put(p.people, {
            id: key,
            name: title,
            role: d.role.trim(),
            bio: d.detail,
            aliases: d.aliases.trim() || undefined,
            profile: d.profile.length ? d.profile : undefined,
            avatar: d.picture || undefined,
          }),
        }
        if (preview && replacing) save(renamed(next, preview.from, title, preview.ids), '*')
        else save(next)
        close()
      } else {
        if (![d.x, d.y].every((v) => v.trim() && Number(v) >= 0 && Number(v) <= 100))
          return setProblem('地图坐标请填写 0 到 100 之间的数值。')
        finish({
          chapters: updated,
          places: put(p.places, {
            ...place,
            id: key,
            name: title,
            bio: d.detail,
            x: Number(d.x),
            y: Number(d.y),
            image: d.picture || undefined,
          }),
        })
      }
    }
  }
  function openChapter(target: string, snippet?: string) {
    close()
    jump(target, snippet)
  }
  function link(target: string, text: string, snippet?: string) {
    if (!target) return null
    if (!chapterNames.has(target)) return <span className="rf-warning">章节已移入回收站，出处待核对</span>
    return (
      <button
        className="rf-link"
        type="button"
        disabled={busy}
        onClick={() => (d === initial ? openChapter(target, snippet) : setLeaving(target))}
      >
        {text}
        <ArrowUpRight size={14} />
      </button>
    )
  }
  function pickChapter(key: 'chapterId' | 'resolvedId', text: string) {
    const value = d[key]
    return (
      <div className="rf-field">
        <div className="rf-between">
          <label htmlFor={'rf-' + key}>{text}</label>
          {link(value, '查看原文', key === 'chapterId' ? d.excerpt : undefined)}
        </div>
        <select {...bind(key)} id={'rf-' + key} required={kind === 'clue' && key === 'chapterId'}>
          <option value="">
            {key === 'resolvedId' ? '尚未回收' : kind === 'clue' ? '选择章节' : '独立设定，不关联章节'}
          </option>
          {value && !chapterNames.has(value) && (
            <option value={value} disabled>
              回收站中的章节
            </option>
          )}
          {[...chapterNames].map(([k, title]) => (
            <option key={k} value={k}>
              {title}
            </option>
          ))}
        </select>
      </div>
    )
  }
  function pickPerson(key: 'a' | 'b' | 'personId', text: string) {
    return (
      <label>
        {text}
        <select required={key !== 'personId'} {...bind(key)}>
          <option value="">{key === 'personId' ? '不关联人物' : '选择人物'}</option>
          {p.people.map((x) => (
            <option
              key={x.id}
              value={x.id}
              disabled={(key === 'a' && d.b === x.id) || (key === 'b' && d.a === x.id)}
            >
              {x.name}
              {x.role ? ' · ' + x.role : ''}
            </option>
          ))}
        </select>
      </label>
    )
  }

  if (id && !(person || place || relation || event || clue))
    return <p role="alert">这条记录已不存在，请关闭窗口后重试。</p>
  if (removing || leaving)
    return (
      <div className="rf-editor">
        {leaving ? (
          <p>跳转到「{chapterNames.get(leaving)}」将放弃未保存的修改。确定跳转吗？</p>
        ) : references ? (
          <>
            <p>
              「{initial.title}」仍关联{references}。请先解除关联，再删除这条资料。
            </p>
            {related.some((c) => c.deleted) && (
              <p className="rf-note">回收站内也有引用，请先恢复对应章节再调整。</p>
            )}
            <div className="rf-references">
              {panels.length > 0 &&
                p.episodes
                  ?.filter((ep) => ep.pages.some((pg) => pg.panels.some((x) => panels.includes(x))))
                  .map((ep) => (
                    <span key={'episode/' + ep.id}>
                      {ep.title || '未命名分镜'} · {chapterNames.get(ep.chapterId) ?? '回收站'}
                    </span>
                  ))}
              {related.map((c) => (
                <span key={c.id}>{chapterNames.get(c.id) ?? c.title + '（回收站）'}</span>
              ))}
              {events.map((e) => (
                <span key={e.id}>{e.title}</span>
              ))}
              {ties.map((r) => (
                <span key={r.id}>{r.label}</span>
              ))}
            </div>
          </>
        ) : (
          <p>
            确定删除{titles[kind]}「{initial.title}」吗？删除后无法直接恢复，章节正文会保留。
          </p>
        )}
        <div className="rf-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setRemoving(false)
              setLeaving('')
            }}
          >
            返回编辑
          </button>
          {leaving ? (
            <button type="button" className="danger" onClick={() => openChapter(leaving)}>
              放弃修改并跳转
            </button>
          ) : (
            !references && (
              <button type="button" className="danger" onClick={remove}>
                确认删除
              </button>
            )
          )}
        </div>
      </div>
    )
  if (blocked)
    return (
      <div className="rf-editor">
        <p>{blocked}</p>
        <div className="rf-actions">
          <button type="button" className="secondary" onClick={close}>
            关闭
          </button>
        </div>
      </div>
    )

  const nameField = (
    <label>
      {{ person: '姓名', place: '地点名称', event: '剧情事件标题', clue: '伏笔标题', relation: '关系' }[kind]}
      <input
        autoFocus
        required
        {...bind('title')}
        placeholder={
          {
            person: '人物姓名',
            place: '地点名称',
            event: '发生了什么？',
            clue: '留给读者的线索',
            relation: '如儿时挚友',
          }[kind]
        }
      />
    </label>
  )

  return (
    <form className="rf-editor" onSubmit={submit}>
      {isProfile ? (
        <>
          <div className="rf-profile">
            <button
              className={'rf-photo rf-' + kind}
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              aria-label={d.picture ? '更换图片' : '添加图片'}
            >
              {d.picture ? <img alt="" src={d.picture} /> : <ImagePlus size={23} />}
            </button>
            <div className="rf-field">
              {nameField}
              <div className="rf-photo-actions">
                <input
                  type="file"
                  hidden
                  ref={fileInput}
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={chooseFile}
                />
                <button
                  type="button"
                  className="rf-link"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {busy ? '正在读取…' : d.picture ? '更换本机图片' : '从本机添加图片'}
                </button>
                {d.picture && (
                  <button
                    type="button"
                    className="rf-subtle"
                    disabled={busy}
                    onClick={() => patch({ picture: '' })}
                  >
                    移除
                  </button>
                )}
              </div>
            </div>
          </div>
          {changingName && (
            <section className="rf-state rf-rename" aria-label="人物改名">
              <div className="rf-between">
                <strong>
                  {initial.title} → {d.title.trim()}
                </strong>
                {preview && !stale ? (
                  <button
                    type="button"
                    className="rf-link"
                    onClick={() => {
                      setPreview(undefined)
                      setProblem('')
                    }}
                  >
                    只改人物档案
                  </button>
                ) : (
                  <button className="rf-link" type="button" disabled={busy || loading} onClick={previewRename}>
                    {loading ? '正在载入全部作品…' : stale ? '重新预览' : '预览全作品改名'}
                  </button>
                )}
              </div>
              {!preview ? (
                <span className="rf-note">
                  默认只改人物档案。可预览本世界所有作品中的旧名，再选择替换范围。
                </span>
              ) : stale ? (
                <span className="rf-warning" role="alert">
                  作品已更新，请重新预览。
                </span>
              ) : !preview.books.length ? (
                <span className="rf-note">所有作品中均未找到旧名，保存只会更改人物档案。</span>
              ) : (
                <>
                  <span className="rf-note">
                    按原字匹配，可能包含同名人物和较长的名字。取消勾选可保留整章原文。回收站和其他分支不变。
                  </span>
                  <div className="rf-rename-list">
                    {preview.books.map((book) => (
                      <section key={book.id}>
                        <strong>
                          《{book.title}》 · {book.rows.length} 章 · {book.total} 处
                        </strong>
                        {book.rows.map((row) => (
                          <label className="rf-check" key={row.id}>
                            <input
                              type="checkbox"
                              checked={preview.ids.has(row.id)}
                              onChange={(e) => {
                                const ids = new Set(preview.ids)
                                if (e.target.checked) ids.add(row.id)
                                else ids.delete(row.id)
                                setPreview({ ...preview, ids, confirmed: false })
                                setProblem('')
                              }}
                            />
                            <span>
                              <b>
                                {row.title} · {row.count} 处
                              </b>
                              <small>{row.fields}</small>
                              <small>{row.example}</small>
                            </span>
                          </label>
                        ))}
                      </section>
                    ))}
                  </div>
                  {replacing ? (
                    <label className="rf-check rf-confirm">
                      <input
                        type="checkbox"
                        checked={preview.confirmed}
                        onChange={(e) => {
                          setPreview({ ...preview, confirmed: e.target.checked })
                          setProblem('')
                        }}
                      />
                      确认替换已选 {preview.ids.size} 章的 {chosenCount} 处旧名
                    </label>
                  ) : (
                    <span className="rf-note">未选择章节，保存只会更改人物档案。</span>
                  )}
                </>
              )}
            </section>
          )}
          <div className="rf-pair">
            {kind === 'person' ? (
              <>
                <label>
                  身份
                  <input {...bind('role')} placeholder="如守塔人" />
                </label>
                <label>
                  别名
                  <input {...bind('aliases')} placeholder="昵称、化名" />
                </label>
              </>
            ) : (
              <>
                <label>
                  地图横坐标（%）
                  <input required type="number" min="0" max="100" step="any" {...bind('x')} />
                </label>
                <label>
                  地图纵坐标（%）
                  <input required type="number" min="0" max="100" step="any" {...bind('y')} />
                </label>
              </>
            )}
          </div>
          <label>
            {titles[kind]}简介
            <textarea
              rows={4}
              {...bind('detail')}
              placeholder={kind === 'person' ? '经历、性格、动机…' : '环境、历史、独特之处…'}
            />
          </label>
          {kind === 'person' && <ProfileFields value={d.profile} onChange={(profile) => patch({ profile })} />}
          {current && (
            <div className="rf-field">
              <label className="rf-check">
                <input
                  type="checkbox"
                  checked={d.linked}
                  onChange={(e) => patch({ linked: e.target.checked })}
                />
                {kind === 'person' ? '在当前章节出场' : '设为当前章节的地点'}
              </label>
              {kind === 'place' && replacement && d.linked && (
                <span className="rf-note">将替换本章地点「{replacement.name}」，原地点资料仍会保留。</span>
              )}
            </div>
          )}
          {state && (state.result.size > 0 || state.uncertain.size > 0) && (
            <section className="rf-state">
              <strong>{current ? '截至本章的状态' : '当前状态'}</strong>
              {[...state.result].map(([key, e]) => (
                <div className="rf-between" key={key}>
                  <span>
                    <span className="rf-note">{key}</span>　{e.value}
                  </span>
                  {link(e.chapterId, quoteState(p, e.chapterId, e.quote) || '查看原文', e.quote)}
                </div>
              ))}
              {state.uncertain.size > 0 && (
                <span className="rf-warning">先后待核对　{[...state.uncertain].join('、')}</span>
              )}
            </section>
          )}
        </>
      ) : (
        <>
          {kind === 'relation' && (
            <div className="rf-pair">
              {pickPerson('a', '人物一')}
              {pickPerson('b', '人物二')}
            </div>
          )}
          {nameField}
          {kind === 'event' && event && d.chapterId && (
            <button
              className="rf-link"
              type="button"
              onClick={() =>
                patch({ time: d.time || source?.day?.toString() || '', excerpt: '', chapterId: '' })
              }
            >
              解除原文关联，保留独立设定
            </button>
          )}
          {pickChapter('chapterId', kind === 'clue' ? '埋下章节' : '关联章节')}
          {kind === 'event' && (
            <>
              <div className="rf-pair">
                {pickPerson('personId', '关联人物')}
                <label>
                  世界时间序号
                  <input
                    type="number"
                    step="any"
                    {...bind('time')}
                    placeholder={source?.day != null ? '沿用本章 · ' + source.day : '可留空'}
                  />
                </label>
              </div>
              {(d.personId || d.field || d.value) && (
                <div className="rf-field">
                  <div className="rf-pair">
                    <label>
                      状态属性
                      <input {...bind('field')} list="rf-fields" placeholder="如持有物" />
                    </label>
                    <label>
                      变化后的状态
                      <input {...bind('value')} placeholder="如黄铜钥匙" />
                    </label>
                  </div>
                  <datalist id="rf-fields">
                    {[
                      ...new Set(
                        p.events.filter((e) => e.personId === d.personId && e.field).map((e) => e.field),
                      ),
                    ].map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                  <span className="rf-note">两项都留空时，仅记录事件。</span>
                </div>
              )}
              <KnowledgeFields
                p={p}
                chapterId={d.chapterId}
                value={d.reveals}
                onChange={(reveals) => patch({ reveals })}
              />
            </>
          )}
          {kind === 'clue' && (
            <>
              {pickChapter('resolvedId', '回收章节')}
              <label>
                备注
                <textarea {...bind('detail')} rows={3} placeholder="打算怎样回收这条伏笔？" />
              </label>
            </>
          )}
          {kind !== 'relation' && (d.chapterId || d.excerpt || (current && quote)) && (
            <div className="rf-field">
              <div className="rf-between">
                <label htmlFor="rf-quote">原文摘录</label>
                {current && quote && (d.excerpt !== quote || d.chapterId !== current.id) && (
                  <button
                    type="button"
                    className="rf-link"
                    onClick={() => patch({ excerpt: quote, chapterId: current.id })}
                  >
                    关联当前选文
                  </button>
                )}
              </div>
              <textarea
                id="rf-quote"
                {...bind('excerpt')}
                rows={3}
                placeholder="可粘贴一段原文，方便日后核对"
              />
              {missed && (
                <span className="rf-warning" role="status">
                  <TriangleAlert size={15} />
                  出处待核对。未找到一致的原文，摘录和设定仍会保留。
                </span>
              )}
            </div>
          )}
        </>
      )}
      {problem && (
        <p role="alert" className="rf-warning">
          {problem}
        </p>
      )}
      <div className="rf-actions">
        {id && (
          <button className="rf-delete" type="button" disabled={busy} onClick={() => setRemoving(true)}>
            <Trash2 size={15} />
            删除
          </button>
        )}
        <button className="secondary" type="button" onClick={close}>
          取消
        </button>
        <button
          className="primary"
          type="submit"
          disabled={busy || loading || stale || (replacing && !preview?.confirmed)}
        >
          <Check size={16} />
          {replacing ? '保存并替换' : '保存'}
        </button>
      </div>
    </form>
  )
}
