import { useState } from 'react'
import { Cloud, Lock } from 'lucide-react'
import { t as uiText } from './i18n'
import type { Surface } from './Studio'
import { markers, useCloud, enabled, enableSync, stopSync, synchronize, restrict } from './cloud'
import { allProjects, put, current, insert, flush } from './library'
import { uid } from './types'
import { atlasOf, isolateBook } from './studioModel'
import { materialize, validateProject } from './storage'
import { shortDate } from './ui'

const msg = (e: unknown) => (e instanceof Error ? e.message : '请检查连接')
export function CloudPanel({ p, at, go, notify }: Surface) {
  const state = useCloud(),
    list = markers(),
    projects = allProjects()
  const [checked, check] = useState(() => projects.filter((q) => !q.private).map((q) => q.id))
  const [target, set] = useState(''),
    [selected, include] = useState<string[]>([])
  const [risk, problem] = useState(''),
    [waiting, busy] = useState(false)
  async function run(fn: () => Promise<void>) {
    busy(true)
    problem('')
    try {
      await fn()
    } catch (e) {
      problem(msg(e))
    } finally {
      busy(false)
    }
  }
  async function separate() {
    if (
      !at ||
      !confirm('将本书移入独立私密项目？全书和分镜将先保存在本机，再从原项目移出。基础设定两边各保留一份。')
    )
      return
    await flush()
    const full = await materialize(p)
    const isolated = validateProject(isolateBook(full, at.bookId, true))
    const rest = validateProject(isolateBook(full, at.bookId, false))
    if (current(p.id) !== p) throw Error('项目已变化')
    await insert(isolated)
    if (current(p.id) !== p) throw Error('私密副本已保存，原项目发生变化，未移除作品')
    put(rest)
    await flush()
    if (enabled()) await synchronize(true)
    go(isolated, at.bookId, at.id)
  }
  const dest = projects.find((q) => q.id === target && !q.private)
  const active = enabled()
  return (
    <section className="sync-settings">
      <div className="sp-head">
        <h3>
          <Cloud size={16} /> 自动同步
        </h3>
        <small className={active ? 'sync-on' : ''}>
          {state.running ? '正在同步' : active ? '已启用' : '未启用'}
        </small>
      </div>
      <p className="hint">开启后，勾选的普通项目会同步到当前站点。服务端可读取内容，离线时继续保存在本机。</p>
      <div className="sync-choices">
        {projects.map((q) => {
          const m = list.find((e) => e.id === q.id)
          return (
            <label className="check" key={q.id}>
              <input
                type="checkbox"
                disabled={!!m || !!q.private}
                checked={!q.private && (!m ? checked.includes(q.id) : !m.gone)}
                onChange={(e) =>
                  check(e.target.checked ? [...checked, q.id] : checked.filter((x) => x !== q.id))
                }
              />
              <span>{q.name}</span>
              <small>
                {q.private
                  ? '本地私密'
                  : m?.gone
                    ? '已撤回'
                    : m?.rev
                      ? 'v' + m.rev + (m.preview ? ' · 预览图' : '')
                      : ''}
              </small>
            </label>
          )
        })}
      </div>
      <div className="sp-wrap">
        <button disabled={waiting || state.running} className="primary" onClick={() => enableSync(checked)}>
          {active ? '更新同步范围' : '开启自动同步'}
        </button>
        {active && (
          <>
            <button disabled={state.running} onClick={() => void synchronize(true)}>
              立即同步
            </button>
            <button disabled={state.running} onClick={() => stopSync()}>
              暂停
            </button>
          </>
        )}
      </div>
      <small role="status">
        {uiText(state.message)} {state.time ? shortDate(state.time) : ''}
      </small>
      {risk && (
        <p role="alert" className="error">
          {uiText(risk)}
        </p>
      )}
      <hr />
      <h3>
        <Lock size={15} /> {p.name}
      </h3>
      {!p.private ? (
        <>
          <p className="hint">
            撤回会清除账号库中的项目。其他设备联网同步时清除旧副本，未同步的新稿另存本机。已下载的文件需单独管理。
          </p>
          <button
            className="danger"
            disabled={state.running || waiting}
            onClick={() => {
              if (confirm('将当前世界设为本地私密并撤回已同步的副本？')) void run(() => restrict(p))
            }}
          >
            设为私密并撤回
          </button>
          {at && p.books.length > 1 && (
            <button
              className="secondary"
              disabled={waiting || state.running}
              onClick={() => void run(separate)}
            >
              仅将当前作品移入私密项目
            </button>
          )}
        </>
      ) : (
        <>
          <small>私密作品仅可直连迁移。可单独确认以下设定，不含章节、人物标识与原文摘录。</small>
          {list.some((q) => q.id === p.id && !q.gone) && (
            <button className="secondary" onClick={() => void run(() => restrict(p))}>
              重试撤回
            </button>
          )}
          <label>
            接收设定的普通项目
            <select value={target} onChange={(e) => set(e.target.value)}>
              <option value="">未选</option>
              {projects
                .filter((q) => !q.private)
                .map((q) => (
                  <option key={q.id} value={q.id}>
                    <span>{q.name}</span>
                  </option>
                ))}
            </select>
          </label>
          {p.events.map((x) => (
            <label className="check" key={x.id}>
              <input
                type="checkbox"
                checked={selected.includes(x.id)}
                onChange={(e) =>
                  include(e.target.checked ? [...selected, x.id] : selected.filter((id) => id !== x.id))
                }
              />
              {x.title}　{x.field} {x.value}
            </label>
          ))}
          <button
            className="secondary"
            disabled={!dest || !selected.length}
            onClick={() => {
              if (dest && confirm('所选标题、状态与值将写入普通项目的设定集，可能随该项目同步。确认？')) {
                const atlas = atlasOf(dest)
                put({
                  ...dest,
                  atlas: {
                    ...atlas,
                    entries: [
                      ...atlas.entries,
                      ...p.events
                        .filter((x) => selected.includes(x.id))
                        .map((x) => ({
                          id: uid(),
                          kind: '设定',
                          name: x.title,
                          body: [x.field, x.value].join(' '),
                          refs: [],
                        })),
                    ],
                  },
                })
                include([])
                notify('已加入普通项目的设定集')
              }
            }}
          >
            确认转入所选设定
          </button>
        </>
      )}
    </section>
  )
}
