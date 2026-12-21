import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileClock, ShieldAlert } from 'lucide-react'
import { activeOwners } from './RecoveryPresence'
import { insert, useLibrary } from './library'
import { discardRecovery, listRecovery } from './storage'
import { markJournal, type Rescue } from './storageJournal'
import { uid, type Chapter, type Project } from './types'
import { Dialog, errorText, shortDate } from './ui'
import { changedSpan } from './historyDiff'
import './Recovery.css'

const key = (r: Rescue) => JSON.stringify([r.project, r.chapter, r.owner, r.batch])
export function Recovery({ onOpen }: { onOpen?: (project: Project, chapter: Chapter) => void }) {
  const db = useLibrary()
  const [items, setItems] = useState<Rescue[]>([])
  const [open, show] = useState(false)
  const [choice, select] = useState('')
  const [warning, warn] = useState(false)
  const [full, expand] = useState(false)
  const [discard, confirmDiscard] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const ticket = ++seq.current
    try {
      const records = await listRecovery(await activeOwners())
      if (ticket === seq.current) setItems(records)
    } catch {
      warn(true)
    }
  }, [])
  useEffect(() => {
    void reload()
    const visit = () => {
      if (!document.hidden) void reload()
    }
    const failed = () => warn(true)
    window.addEventListener('ocera-recovery-unavailable', failed)
    document.addEventListener('visibilitychange', visit)
    return () => {
      seq.current++
      window.removeEventListener('ocera-recovery-unavailable', failed)
      document.removeEventListener('visibilitychange', visit)
    }
  }, [reload])
  const pending = items.length > 0
  useEffect(() => {
    if (!pending) return
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel('ocera:revision')
      channel.onmessage = () => void reload()
    } catch {}
    return () => channel?.close()
  }, [pending, reload])
  useEffect(() => {
    if (
      pending &&
      !db.saving &&
      (open ||
        items.some(
          (r) =>
            !db.projects
              .find((p) => p.id === r.project)
              ?.chapters.some((ch) => ch.id === r.chapter && !ch.deleted),
        ))
    )
      void reload()
  }, [db.saving, open, pending, reload])
  const item = open && choice ? items.find((r) => key(r) === choice) : items[0]
  useEffect(() => {
    if (open && choice && !item) show(false)
  }, [open, choice, item])
  if (!pending && !warning) return null
  const title = pending ? '检查暂存稿（' + items.length + '）' : '暂存保护不可用'
  const close = () => {
    if (!busy) {
      show(false)
      confirmDiscard(false)
      report('')
      expand(false)
    }
  }
  async function recover() {
    if (!item || busy) return
    setBusy(true)
    report('')
    try {
      const fresh = (await listRecovery(await activeOwners())).find((r) => key(r) === key(item))
      if (!fresh || fresh.text !== item.text || fresh.saved !== item.saved)
        throw Error('原稿已变化，请重新预览。')
      const bookId = uid()
      const chapter: Chapter = {
        id: uid(),
        bookId,
        title: fresh.title,
        text: fresh.text,
        volume: '第一卷',
        outline: '',
        time: '',
        people: [],
        placeId: '',
        modified: Date.now(),
      }
      const p: Project = {
        id: uid(),
        name: fresh.name + ' · 暂存救援副本',
        private: true,
        modified: Date.now(),
        books: [{ id: bookId, title: fresh.bookTitle }],
        chapters: [chapter],
        people: [],
        events: [],
        clues: [],
        relations: [],
        places: [],
      }
      const { project, chapter: source, owner, batch } = fresh
      markJournal(p, { project, chapter: source, owner, batch, recover: true })
      await insert(p)
      show(false)
      onOpen?.(p, chapter)
    } catch (e) {
      report(errorText(e))
    } finally {
      setBusy(false)
      void reload()
    }
  }
  async function forget() {
    if (!item || busy) return
    setBusy(true)
    try {
      if ((await activeOwners()).has(item.owner)) throw Error('原窗口仍在使用这份暂存稿。')
      await discardRecovery(item)
      show(false)
      confirmDiscard(false)
      report('')
      await reload()
    } catch (e) {
      report(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const span = open && item ? changedSpan(item.saved, item.text) : undefined
  return (
    <>
      <button
        className="oc-recovery-trigger"
        title={title}
        aria-label={title}
        onClick={() => {
          void reload()
          select(items.length ? key(items[0]) : '')
          show(true)
          confirmDiscard(false)
          report('')
        }}
      >
        {item ? <FileClock size={16} /> : <ShieldAlert size={16} />}
        <span>{item ? '暂存 ' + items.length : '暂存异常'}</span>
      </button>
      {open &&
        createPortal(
          <Dialog title="本机暂存稿" close={close} width={640}>
            <div className="stack oc-recovery">
              {warning && (
                <p role="alert">
                  本机暂存保护暂不可用。请检查存储空间或权限，并确认正文已保存到本机再关闭页面。
                </p>
              )}
              {item && span && (
                <>
                  <p>
                    发现上次未完成保存的正文。请核对后决定是否保留。恢复只会为这一章新建私密副本，原稿保持不变。
                  </p>
                  <select
                    disabled={busy}
                    aria-label="选择暂存稿"
                    value={key(item)}
                    onChange={(e) => {
                      select(e.target.value)
                      confirmDiscard(false)
                      report('')
                    }}
                  >
                    {items.map((r) => (
                      <option key={key(r)} value={key(r)}>
                        {shortDate(r.date)} · {r.name} / {r.title || '未命名章节'}
                      </option>
                    ))}
                  </select>
                  <div className="oc-recovery-pair" key={key(item) + full}>
                    {[item.saved, item.text].map((text, index) => {
                      const changed = index ? span.after : span.before
                      return (
                        <section key={index}>
                          <strong>{index ? '暂存稿' : '已保存的原稿'}</strong>
                          <div>
                            {full ? (
                              text || '（空白）'
                            ) : (
                              <>
                                {span.start > 75 ? '…' : ''}
                                {text.slice(Math.max(0, span.start - 75), span.start)}
                                <mark>{changed || '〔空〕'}</mark>
                                {text.slice(span.start + changed.length, span.start + changed.length + 75)}
                                {span.start + changed.length + 75 < text.length ? '…' : ''}
                              </>
                            )}
                          </div>
                        </section>
                      )
                    })}
                  </div>
                  {discard ? <p>确定清除此窗口对该章节的暂存记录？此操作无法撤销，不会删除原章节。</p> : null}
                  <div className="actions">
                    {discard ? (
                      <>
                        <button className="secondary" onClick={() => confirmDiscard(false)}>
                          取消
                        </button>
                        <button disabled={busy} className="danger" onClick={forget}>
                          确认清除暂存稿
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="flat" disabled={busy} onClick={() => confirmDiscard(true)}>
                          清除暂存
                        </button>
                        <span className="grow" />
                        <button className="secondary" onClick={() => expand(!full)}>
                          {full ? '查看差异' : '预览全文'}
                        </button>
                        <button
                          className="primary"
                          disabled={busy || db.saving || !!db.error}
                          onClick={recover}
                        >
                          另存为私密副本
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
              {error && <small role="alert">{error}</small>}
            </div>
          </Dialog>,
          document.body,
        )}
    </>
  )
}
