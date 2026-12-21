import { useState, useRef, type ReactNode } from 'react'
import {
  Plus,
  BookOpen,
  Globe,
  ArrowRight,
  ChevronRight,
  FileUp,
  HardDriveDownload,
  FileText,
  LockKeyhole,
  ShieldCheck,
  Settings2,
  Send,
  Check,
  GitBranch,
  CloudOff,
  Trash2,
  BookPlus,
} from 'lucide-react'
import { uid, type Project, type Chapter } from './types'
import { display } from './ChapterTools'
import { chapter, project, parseText, fork, label } from './story'
import { insert, remove, flush, useLibrary, put, ensureBook } from './library'
import { pack, unpack, image, materialize } from './storage'
import { Dialog, Icon, download, errorText } from './ui'
import Transfer from './Transfer'
import { BranchPoint, BranchCompare } from './BranchPoint'
import type { Cut } from './forkModel'
import type { Range } from './storyboard'

export const shelfTitles = {
  shelf: '我的书架',
  create: '开始创作',
  newbook: '添加作品',
  manage: '管理世界与作品',
  delete: '删除本机项目',
  files: '导入与备份',
  transfer: '设备直连迁移',
  branches: '故事分支',
}
export type ShelfMode = keyof typeof shelfTitles
export type Go = (p: Project, b?: string, c?: string, mode?: 'world' | 'write') => void
type Props = {
  range?: Range
  p: Project
  at?: Chapter
  bookId: string
  go: Go
  mode: ShelfMode
  open: (m: ShelfMode) => void
  close: () => void
}
export default function Shelf({ p, bookId, at, go, mode, open, close, range }: Props) {
  const { projects } = useLibrary()
  const book = p.books.find((b) => b.id === bookId)
  const [name, setName] = useState(mode === 'manage' ? p.name : '')
  const [title, setTitle] = useState(mode === 'manage' ? book?.title || '' : '')
  const [secret, setSecret] = useState(mode === 'manage' ? !!p.private : false)
  const [cover, setCover] = useState(p.cover)
  const [writing, setWriting] = useState(true)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [received, setReceived] = useState<Project>()
  const [branch, setBranch] = useState('')
  const [cut, setCut] = useState<Cut>()
  const picker = useRef<HTMLInputElement>(null)
  async function handle(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await fn()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function fileIn(file: File) {
    const data = await file.text()
    if (/\.(ocera|json)$/i.test(file.name)) {
      const q = await unpack(data)
      const copy = { ...q, id: uid(), modified: Date.now(), name: q.name + ' · 恢复副本' }
      await insert(copy)
      go(copy)
    } else {
      if (
        !/\.(txt|md|markdown)$/i.test(file.name) ||
        !data.trim() ||
        data.includes('\u0000') ||
        data.includes('\ufffd')
      )
        throw Error('请使用非空的 UTF-8 文本或 Ocera 备份。')
      const title = file.name.replace(/\.[^.]+$/, '')
      const next = project(title + '的世界', title)
      next.chapters = parseText(data, next.books[0].id)
      next.private = secret
      await insert(next)
      go(next)
    }
  }
  async function exportText(md: boolean) {
    if (p.private || !book) return
    const chapters = (await ensureBook(p.id, bookId)).chapters.filter((c) => c.bookId === bookId && !c.deleted)
    const body = chapters
      .map(
        (c, i) =>
          (md ? '## ' + label(c, i) : display(c, i)) +
          '\n' +
          c.text +
          (i + 1 < chapters.length && c.text && !c.text.endsWith('\n') ? '\n' : ''),
      )
      .join('')
    download(book.title + (md ? '.md' : '.txt'), body)
  }
  const secretCheck = (
    <>
      <label className="check">
        <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
        <LockKeyhole size={15} />
        本地私密
      </label>
      <p className="hint">
        私密范围覆盖此世界及其所有作品，关闭普通导出和备份，只可直连迁移。现有独立副本和已下载的文件不受影响。
      </p>
    </>
  )
  const shelfItem = (item: Project) => {
    const current = item.id === p.id
    return (
      <section key={item.id} className={'shelf-item' + (current ? ' current' : '')}>
        {item.cover && <img className="shelf-cover" src={item.cover} alt="" />}
        <div className="line">
          <button className="world-name" onClick={() => go(item, undefined, undefined, 'world')}>
            <Globe size={17} />
            <b>{item.name}</b>
            {item.private && <LockKeyhole size={14} />}
          </button>
          {item.branch && <span className="pill">{item.branch.name}</span>}
          <span className="grow" />
          {current && <Icon label="管理世界与作品" icon={Settings2} onClick={() => open('manage')} />}
        </div>
        {item.books.map((b) => (
          <button className="shelf-book" key={b.id} onClick={() => go(item, b.id)}>
            <BookOpen size={16} />
            <span className="truncate">{b.title}</span>
            <span className="grow" />
            <small>{item.chapters.filter((c) => c.bookId === b.id && !c.deleted).length} 章</small>
            {current && b.id === bookId ? <Check size={16} /> : <ChevronRight size={16} />}
          </button>
        ))}
        {current && (
          <button className="flat" onClick={() => open('newbook')}>
            <Plus size={15} />
            添加同世界作品
          </button>
        )}
      </section>
    )
  }
  let body: ReactNode
  switch (mode) {
    case 'shelf':
      body = (
        <div className="stack">
          {at && book && (
            <section className="last-read">
              {p.cover && <img src={p.cover} alt="" />}
              <div>
                <small>最近写作</small>
                <h2>{book.title}</h2>
                <p>
                  {at.volume}　{at.title}
                </p>
                <div className="line">
                  <button className="primary" onClick={() => go(p, book.id, at.id)}>
                    继续写作
                    <ArrowRight size={16} />
                  </button>
                  <button className="secondary" onClick={() => go(p, book.id, at.id, 'world')}>
                    <Globe size={15} />
                    世界观
                  </button>
                </div>
              </div>
            </section>
          )}
          <div className="line">
            <button className="primary" onClick={() => open('create')}>
              <Plus size={16} />
              新建世界或作品
            </button>
            <button className="secondary" onClick={() => open('files')}>
              <FileUp size={16} />
              导入与备份
            </button>
          </div>
          {[p, ...projects.filter((q) => q.id !== p.id)].map(shelfItem)}
          <p className="hint">
            <CloudOff size={14} /> 当前为本机版，资料保存在此浏览器中。清理网站数据前请先备份或迁移。
          </p>
        </div>
      )
      break
    case 'newbook':
    case 'create':
    case 'manage': {
      const edit = mode === 'manage',
        same = mode === 'newbook',
        needBook = same || (edit ? !!book : writing)
      body = (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void handle(async () => {
              if (needBook && !title.trim()) throw Error('请输入作品名')
              if (!same && !name.trim() && (!writing || edit)) throw Error('请输入世界名')
              if (edit) {
                put({
                  ...p,
                  name: name.trim(),
                  private: secret,
                  cover,
                  books: p.books.map((b) => (b.id === bookId ? { ...b, title: title.trim() } : b)),
                })
                close()
              } else if (same) {
                const b = { id: uid(), title: title.trim() },
                  c = chapter(b.id)
                const updated = { ...p, books: [...p.books, b], chapters: [...p.chapters, c] }
                put(updated)
                go(updated, b.id, c.id)
              } else {
                const item = project(name.trim() || title.trim() + '的世界', writing ? title.trim() : undefined)
                item.private = secret
                await insert(item)
                go(item)
              }
            })
          }}
        >
          {mode === 'create' && (
            <div className="seg">
              <button type="button" className={writing ? 'on' : ''} onClick={() => setWriting(true)}>
                <BookPlus size={17} />
                直接开写
              </button>
              <button type="button" className={!writing ? 'on' : ''} onClick={() => setWriting(false)}>
                <Globe size={17} />
                先建世界
              </button>
            </div>
          )}
          {same && <p className="hint">在「{p.name}」中创建，共用人物、地点和世界时间线。</p>}
          {needBook && (
            <label>
              作品名
              <input
                autoFocus
                required
                placeholder="为故事取一个名字"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          )}
          {!same && (
            <label>
              世界名
              <input
                autoFocus={!needBook}
                placeholder={writing ? '留空将按作品名创建' : '请输入世界名'}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {edit && (
            <label>
              世界封面图
              <input
                type="file"
                accept="image/png,image/webp,image/jpeg,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  void handle(async () => {
                    const raw = await new Promise<string>((res, rej) => {
                      const r = new FileReader()
                      r.onload = () => res(String(r.result))
                      r.onerror = () => rej(Error('无法读取图片'))
                      r.readAsDataURL(file)
                    })
                    if (!image(raw)) throw Error('图片无效')
                    setCover(raw)
                  })
                }}
              />
              {cover && <img alt="" src={cover} className="cover-preview" />}
            </label>
          )}
          {!same && secretCheck}
          <div className="actions">
            {edit && (
              <button type="button" className="danger" onClick={() => open('delete')}>
                删除项目
              </button>
            )}
            <span className="grow" />
            <button type="button" className="secondary" onClick={() => open('shelf')}>
              返回
            </button>
            <button disabled={busy} className="primary">
              {edit ? '保存更改' : needBook ? '开始写作' : '创建世界'}
            </button>
          </div>
        </form>
      )
      break
    }
    case 'delete':
      body = (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void handle(async () => {
              if (name !== p.name) throw Error('世界名不一致')
              let other = projects.find((t) => t.id !== p.id)
              if (!other) {
                other = project('未命名世界')
                await insert(other)
              }
              await remove(p)
              go(other)
            })
          }}
        >
          <p>
            这会永久删除本机的「{p.name}」、其下 {p.books.length}{' '}
            部作品、全部资料和历史。独立分支及其他设备上的副本不受影响。
          </p>
          <label>
            输入世界名「{p.name}」确认
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
          </label>
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              取消
            </button>
            <button className="danger" disabled={name !== p.name || busy}>
              <Trash2 size={15} />
              永久删除本机项目
            </button>
          </div>
        </form>
      )
      break
    case 'files':
      body = (
        <div className="stack">
          <h3>「{p.name}」</h3>
          {p.private ? (
            <p className="hint">
              <LockKeyhole size={15} /> 本地私密项目仅允许设备直连迁移。
            </p>
          ) : (
            <>
              <button
                className="action-row"
                disabled={busy}
                onClick={() =>
                  handle(async () => {
                    await flush()
                    download(p.name + '.ocera', await pack(p), 'application/json')
                  })
                }
              >
                <HardDriveDownload />
                <span>
                  <b>下载项目备份</b>
                  <small>全部作品、回收站、设定、分镜与原图，不含历史快照和独立分支</small>
                </span>
                <ChevronRight />
              </button>
              {book && (
                <div className="line">
                  <button className="secondary" onClick={() => handle(() => exportText(false))}>
                    <FileText size={16} />
                    导出 TXT
                  </button>
                  <button className="secondary" onClick={() => handle(() => exportText(true))}>
                    导出 Markdown
                  </button>
                  <small className="truncate">仅《{book.title}》</small>
                </div>
              )}
            </>
          )}
          <button className="action-row" onClick={() => open('transfer')}>
            <Send />
            <span>
              <b>设备直连迁移</b>
              <small>两台设备同时打开 Ocera，发送或接收项目</small>
            </span>
            <ChevronRight />
          </button>
          <hr />
          <h3>导入到新项目</h3>
          <p className="hint">
            支持 UTF-8 编码的 TXT、Markdown 和带校验的 .ocera 备份。文本按章节标题自动拆分，恢复时保留原项目。
          </p>
          <label className="check">
            <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
            将导入的 TXT 或 Markdown 设为私密
          </label>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".md,.markdown,.txt,.ocera,.json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void handle(() => fileIn(f))
            }}
          />
          <button className="primary" disabled={busy} onClick={() => picker.current?.click()}>
            <FileUp size={16} />
            {busy ? '正在处理…' : '选择文件'}
          </button>
        </div>
      )
      break
    case 'transfer':
      body = (
        <div className="stack">
          <Transfer
            project={p}
            onReceive={async (q) => {
              await insert(q)
              setReceived(q)
            }}
          />
          {received && (
            <button className="primary" onClick={() => go(received)}>
              打开接收的项目
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      )
      break
    case 'branches': {
      const parent = projects.find((t) => t.id === p.branch?.originId)
      const root = (q: Project): string => {
        const seen = new Set<string>()
        while (q.branch && !seen.has(q.id)) {
          seen.add(q.id)
          const parent = projects.find((t) => t.id === q.branch?.originId)
          if (!parent) return q.branch.originId
          q = parent
        }
        return q.id
      }
      body = (
        <div className="stack">
          <p className="hint">
            <ShieldCheck size={15} />{' '}
            分支保留当前作品至分叉章的内容，复制同世界其他作品和基础资料。此后独立保存，不会改动原稿。
          </p>
          {projects
            .filter((t) => root(t) === root(p))
            .map((item) => (
              <button key={item.id} className="action-row" onClick={() => go(item, bookId, at?.id)}>
                <GitBranch />
                <span>
                  <b>{item.branch?.name || '正史'}</b>
                  <small>
                    {item.name} · {item.chapters.filter((c) => !c.deleted).length} 章
                    {item.branch?.point ? ' · ' + item.branch.point : ''}
                  </small>
                </span>
                {item.id === p.id ? <Check /> : <ChevronRight />}
              </button>
            ))}
          {at && parent && parent.chapters.some((c) => c.id === at.id && !c.deleted) && (
            <BranchCompare parent={parent} at={at} />
          )}
          {at ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                void handle(async () => {
                  if (!branch.trim()) throw Error('请输入分支名')
                  const kept = new Set(p.chapters.slice(0, p.chapters.indexOf(at) + 1))
                  const full = await materialize(
                    p,
                    (ch) => !ch.deleted && (ch.bookId !== at.bookId || kept.has(ch)),
                  )
                  const copy = fork(full, at, branch.trim(), cut)
                  await insert(copy)
                  go(copy, at.bookId, at.id)
                })
              }}
            >
              <label>
                从「{at.title || '当前章'}」创建 IF 分支
                <input
                  value={branch}
                  required
                  placeholder="例如，灯塔没有熄灭"
                  onChange={(e) => setBranch(e.target.value)}
                />
              </label>
              <BranchPoint p={p} at={at} range={range} cut={cut} onCut={setCut} />
              <button className="primary" disabled={busy}>
                <GitBranch size={16} />
                创建并进入分支
              </button>
            </form>
          ) : (
            <p className="hint">请先选择一章作为分叉点。</p>
          )}
        </div>
      )
      break
    }
  }
  if (mode === 'shelf')
    return (
      <main className="library-page">
        <div>
          <header>
            <h1>我的书架</h1>
            <button className="secondary" onClick={close}>
              返回写作
            </button>
          </header>
          {body}
        </div>
      </main>
    )
  return (
    <Dialog title={shelfTitles[mode]} close={close} width={mode === 'transfer' ? 530 : 490}>
      {body}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
    </Dialog>
  )
}
