import { AccountAccess } from './AccountAccess'
import { t as uiText } from './i18n'
import { useEffect, useState, useRef } from 'react'
import { Cloud, ArrowRight, UserRound, Lock } from 'lucide-react'
import type { Surface } from './Studio'
import { api, token, markers, useCloud, enabled, enableSync, stopSync, synchronize, restrict } from './cloud'
import { local, allProjects, put, current, insert, flush } from './library'

import { uid } from './types'
import { atlasOf, isolateBook } from './studioModel'

import { materialize, validateProject } from './storage'
import { shortDate } from './ui'

type Board = { me: { id: string; name: string } }
const msg = (e: unknown) => (e instanceof Error ? e.message : '请检查连接')
export function Account(props: Surface) {
  const [board, show] = useState<Board>()
  const [busy, wait] = useState(false),
    [problem, fail] = useState(''),
    [newKey, key] = useState('')
  const [login, existing] = useState(!!token())
  const working = useRef(false)
  const cloud = useCloud()
  async function load(fn: () => Promise<Board>) {
    if (working.current) return false
    working.current = true
    wait(true)
    fail('')
    try {
      show(await fn())
      return true
    } catch (e) {
      fail(msg(e))
      return false
    } finally {
      wait(false)
      working.current = false
    }
  }
  const run = (action: 'state' | 'profile', data?: object) => load(() => api(action, data))
  useEffect(() => {
    if (token()) void run('state')
    const changed = (e: StorageEvent) => {
      if (e.key !== 'ocera:hub-key') return
      key('')
      show(undefined)
      existing(true)
      if (token()) void run('state')
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  function forget() {
    stopSync()
    local.write('hub-key', '')
    key('')
    existing(true)
    show(undefined)
  }
  async function logout() {
    const credential = token()
    wait(true)
    try {
      await api('disconnect', {}, credential)
    } catch {
      fail('本机已退出，联网后请核对登录设备')
    } finally {
      if (credential === token()) forget()
      wait(false)
    }
  }
  async function connect(f: FormData) {
    await load(async () => {
      const credential = login
        ? String(f.get('key')).trim()
        : (await api('register', Object.fromEntries(f), '')).token
      if (!login) key(credential)
      // Only the revocable device token is persisted. The master key stays in the form.
      const label = String(f.get('label') || '').trim() || uiText('浏览器')
      const b = await api('connect', { label }, credential)
      if (local.read('hub-id') !== b.me.id) stopSync()
      local.write('hub-id', b.me.id)
      local.write('hub-key', b.token)
      if (token() !== b.token || local.read('hub-id') !== b.me.id) {
        forget()
        throw Error('浏览器无法保存登录信息')
      }
      return b
    })
  }
  if (document.documentElement.dataset.native)
    return (
      <div className="sp-panel">
        <h2>离线应用</h2>
        <p>独立应用保存在本机。请在网页版登录账号并设置同步，或使用设备直连迁移。</p>
      </div>
    )
  return (
    <div className="sp-panel account">
      <h2>账号与同步</h2>
      {problem && (
        <p role="alert" className="error">
          {uiText(problem)}
        </p>
      )}
      {newKey && (
        <section className="sp-secret">
          <b>请单独保存这把登录密钥</b>
          <input aria-label="登录密钥" readOnly onClick={(e) => e.currentTarget.select()} value={newKey} />
          <small>持有者可以访问此账号，请妥善保管。</small>
          <button className="secondary" onClick={() => key('')}>
            已妥善保存
          </button>
        </section>
      )}
      {!board ? (
        <form
          className="sp-card"
          key={String(login)}
          onSubmit={(e) => {
            e.preventDefault()
            void connect(new FormData(e.currentTarget))
          }}
        >
          <div className="sp-wrap view-switch">
            <button type="button" aria-pressed={!login} onClick={() => existing(false)}>
              创建账号
            </button>
            <button type="button" aria-pressed={login} onClick={() => existing(true)}>
              密钥登录
            </button>
          </div>
          {login ? (
            <label>
              账号密钥
              <input name="key" type="password" autoComplete="off" required />
            </label>
          ) : (
            <>
              <label>
                作者名
                <input name="name" required maxLength={36} />
              </label>
              <label>
                邀请码
                <input name="invite" type="password" autoComplete="off" placeholder="服务未设置时可留空" />
              </label>
            </>
          )}
          <label>
            设备名称
            <input name="label" maxLength={64} placeholder="浏览器" />
          </label>
          <p className="hint">
            仅连接当前站点。登录信息保留在此浏览器。书架由本机所有账号共享，换人请使用独立浏览器配置。只登录不会上传稿件。
          </p>
          <div>
            <button className="primary" disabled={busy}>
              {login ? '登录' : '生成登录密钥'}
              <ArrowRight size={15} />
            </button>
          </div>
        </form>
      ) : (
        <div className="sp-two">
          <section>
            <h3>
              <UserRound size={16} />
              我的账号
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void run('profile', { name: new FormData(e.currentTarget).get('name') })
              }}
            >
              <label>
                作者名
                <input name="name" required maxLength={36} defaultValue={board.me.name} />
              </label>
              <div className="sp-wrap">
                <button disabled={busy} className="primary">
                  保存
                </button>
                <button type="button" disabled={busy || cloud.running} onClick={() => void logout()}>
                  退出登录
                </button>
              </div>
            </form>
            <small>退出后，本机书架仍会保留。</small>
            <AccountAccess account={board.me.id} disabled={busy || cloud.running} signOut={forget} />
          </section>
          <CloudPanel {...props} />
        </div>
      )}
    </div>
  )
}
function CloudPanel({ p, at, go, notify }: Surface) {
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
    <section>
      <div className="sp-head">
        <h3>
          <Cloud size={16} /> 自动同步
        </h3>
        <small>{state.running ? '正在同步' : active ? '已启用' : '未启用'}</small>
      </div>
      <p className="hint">开启后，勾选的普通项目会同步到当前站点。服务端可读取内容，离线时继续保存在本机。</p>
      {state.quota > 0 && (
        <>
          <progress max={state.quota} value={state.used} />
          <small>
            {(state.used / 1048576).toFixed(2)} / {(state.quota / 1048576).toFixed(0)} MiB　空间不足改发预览图
          </small>
        </>
      )}
      {projects.map((q) => {
        const m = list.find((e) => e.id === q.id)
        return (
          <label className="check" key={q.id}>
            <input
              type="checkbox"
              disabled={!!m || !!q.private}
              checked={!q.private && (!m ? checked.includes(q.id) : !m.gone)}
              onChange={(e) => check(e.target.checked ? [...checked, q.id] : checked.filter((x) => x !== q.id))}
            />
            {q.name}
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
                    {q.name}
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
