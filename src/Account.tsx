import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Pencil,
  ShieldCheck,
  Sparkle,
  UserRound,
} from 'lucide-react'
import { t, locale } from './i18n'
import { AccountAccess } from './AccountAccess'
import { CloudPanel } from './CloudPanel'
import { cacheAvatar, initial } from './AccountEntry'
import type { Surface } from './Studio'
import { api, stopSync, token, useCloud } from './cloud'
import { ServiceError, type Dashboard } from './hubClient'
import { local } from './library'
import './account.css'

const colors = { tide: '海松绿', sky: '雾蓝', coral: '陶红', iris: '鸢尾紫', ink: '墨色' }
const mb = 1024 * 1024
function deviceName() {
  const agent = navigator.userAgent
  if (/Android/.test(agent)) return 'Android'
  if (/iPad/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad'
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/Macintosh/.test(agent)) return 'Mac'
  if (/Windows/.test(agent)) return 'Windows'
  return /Linux/.test(agent) ? 'Linux' : t('浏览器')
}
function copyText(value: string, done: (value: string) => void) {
  if (!navigator.clipboard) return done('请手动复制')
  void navigator.clipboard.writeText(value).then(
    () => done('已复制'),
    () => done('请手动复制'),
  )
}
function Author({
  board,
  busy,
  edit,
  notify,
}: {
  board: Dashboard
  busy: boolean
  edit: () => void
  notify: Surface['notify']
}) {
  const { me, author } = board
  return (
    <div className="author-heading">
      <span data-tone={author.color} className="author-avatar">
        {initial(me.name)}
      </span>
      <div className="author-title">
        <div>
          <h2>{me.name}</h2>
          {author.creator && (
            <span className="founder">
              <Sparkle size={14} fill="currentColor" />
              创始作者
            </span>
          )}
        </div>
        {author.bio && <p>{author.bio}</p>}
        <div className="author-id">
          <button title="复制账号 ID" aria-label="复制账号 ID" onClick={() => copyText(me.id, notify)}>
            ID {me.id.slice(0, 8).toUpperCase()} <Copy size={12} />
          </button>
          {author.created && (
            <small>
              {t('加入于')} {new Date(author.created).toLocaleDateString(locale)}
            </small>
          )}
        </div>
      </div>
      <button type="button" className="secondary" disabled={busy} onClick={edit}>
        <Pencil size={14} />
        编辑资料
      </button>
    </div>
  )
}
type Registration = { required: boolean; rewards: boolean }
export function Account(props: Surface) {
  const { notify } = props
  const [board, show] = useState<Dashboard>()
  const [busy, wait] = useState(false)
  const [problem, fail] = useState('')
  const [newKey, showKey] = useState('')
  const [login, existing] = useState(!!token())
  const [visible, reveal] = useState(false)
  const [editing, edit] = useState(false)
  const [rules, policy] = useState<Registration | null>()
  const [checking, check] = useState(!!token())
  const working = useRef(false)
  const session = useRef(0)
  const cloud = useCloud()
  const native = !!document.documentElement.dataset.native
  function forget() {
    session.current++
    stopSync()
    local.write('hub-key', '')
    cacheAvatar()
    existing(true)
    showKey('')
    show(undefined)
    edit(false)
    check(false)
  }
  async function readBoard() {
    const key = token()
    if (!key) return
    const state = await api('dashboard', {}, key)
    if (key !== token()) return
    cacheAvatar(state)
    show(state)
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return
    const revision = session.current
    working.current = true
    wait(true)
    fail('')
    try {
      await fn()
    } catch (error) {
      if (revision !== session.current) return
      if (error instanceof ServiceError && error.status === 401 && token()) forget()
      fail(error instanceof Error ? error.message : '请检查连接')
    } finally {
      working.current = false
      wait(false)
      check(false)
    }
  }
  useEffect(() => {
    if (native) return
    let request = 0
    function checkRegistration() {
      const current = ++request
      void api('registration', {}, '').then(
        (rules) => {
          if (current === request) policy(rules)
        },
        () => {
          if (current === request) policy(null)
        },
      )
    }
    checkRegistration()
    window.addEventListener('online', checkRegistration)
    if (token()) void run(readBoard)
    function changed(e: StorageEvent) {
      if (e.key !== 'ocera:hub-key' && e.key !== null) return
      session.current++
      existing(true)
      showKey('')
      show(undefined)
      edit(false)
      fail('')
      check(!!token())
      if (token())
        void readBoard()
          .catch(() => fail('请检查连接'))
          .finally(() => check(false))
    }
    window.addEventListener('storage', changed)
    return () => {
      request++
      window.removeEventListener('online', checkRegistration)
      window.removeEventListener('storage', changed)
    }
  }, [native])
  useEffect(() => {
    if (board && cloud.time) void readBoard().catch(() => {})
  }, [cloud.time])
  async function connect(data: FormData) {
    const revision = session.current
    const credential = login
      ? String(data.get('key')).trim()
      : (
          await api(
            'register',
            {
              name: String(data.get('name')).trim(),
              invite: String(data.get('invite') || '').trim(),
            },
            '',
          )
        ).token
    if (revision !== session.current) return
    if (!login) showKey(credential)
    const label = String(data.get('label') || '').trim() || deviceName()
    const connection = await api('connect', { label }, credential)
    if (revision !== session.current) return
    if (local.read('hub-id') !== connection.me.id) stopSync()
    local.write('hub-id', connection.me.id)
    local.write('hub-key', connection.token)
    if (token() !== connection.token || local.read('hub-id') !== connection.me.id) {
      stopSync()
      local.write('hub-key', '')
      throw Error('浏览器无法保存登录信息')
    }
    await readBoard()
  }
  async function logout() {
    const key = token()
    try {
      await api('disconnect', {}, key)
    } catch {
      fail('本机已退出，联网后请核对登录设备')
    } finally {
      if (key === token()) forget()
    }
  }
  if (native)
    return (
      <div className="sp-panel">
        <h2>离线应用</h2>
        <p>独立应用保存在本机。请在网页版登录账号并设置同步，或使用设备直连迁移。</p>
      </div>
    )
  const alert = problem && (
    <p className="error" role="alert">
      {t(problem)}
    </p>
  )
  if (checking)
    return (
      <div className="sp-panel account">
        <div className="author-loading" aria-busy="true">
          正在读取账号…
        </div>
      </div>
    )
  if (newKey)
    return (
      <div className="sp-panel account">
        <section className="sp-secret">
          <KeyRound size={28} />
          <h2>保存你的登录密钥</h2>
          <p>这把密钥只显示一次。请存入密码管理器，换设备登录时需要用到它。</p>
          <div className="key-copy">
            <input aria-label="登录密钥" readOnly value={newKey} onFocus={(e) => e.currentTarget.select()} />
            <button className="icon" aria-label="复制密钥" onClick={() => copyText(newKey, notify)}>
              <Copy size={17} />
            </button>
          </div>
          {alert}
          <button
            className="primary"
            onClick={() => {
              showKey('')
              existing(true)
              if (!board && token()) void run(readBoard)
            }}
            disabled={busy}
          >
            已妥善保存
          </button>
        </section>
      </div>
    )
  if (!board)
    return (
      <div className="sp-panel account guest">
        <div className="account-welcome">
          <form
            className="join-form"
            key={String(login)}
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              void run(() => connect(data))
            }}
          >
            <header className="join-heading">
              <h2>Ocera 账号</h2>
              <p>选择要同步的作品。私密稿件始终留在本机。</p>
            </header>
            <div className="join-switch">
              {[false, true].map((v) => (
                <button
                  type="button"
                  key={String(v)}
                  aria-pressed={login === v}
                  disabled={busy}
                  onClick={() => {
                    existing(v)
                    fail('')
                    reveal(false)
                  }}
                >
                  {v ? '密钥登录' : '创建账号'}
                </button>
              ))}
            </div>
            {login ? (
              <label>
                账号密钥
                <div className="key-copy">
                  <input
                    name="key"
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    maxLength={128}
                    required
                    placeholder="输入已保存的登录密钥"
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={visible ? '隐藏密钥' : '显示密钥'}
                    onClick={() => reveal(!visible)}
                  >
                    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>
            ) : (
              <>
                <label>
                  作者名
                  <input name="name" autoComplete="nickname" placeholder="你的笔名" required maxLength={36} />
                </label>
                <label>
                  邀请码
                  <input
                    name="invite"
                    type="password"
                    autoComplete="off"
                    maxLength={128}
                    required={rules?.required}
                    placeholder={rules?.required === false ? '选填' : '输入邀请码'}
                  />
                  {rules?.rewards && (
                    <small className="invitation-hint">
                      <Gift size={14} />
                      凭邀请获得创始作者徽章和双倍同步空间
                    </small>
                  )}
                </label>
              </>
            )}
            <label>
              设备名称
              <input name="label" maxLength={64} defaultValue={deviceName()} autoComplete="off" />
            </label>
            {alert}
            {!alert && !login && rules === null && <small role="status">{t('账号服务暂不可用')}</small>}
            <button className="primary" disabled={busy}>
              {login ? '登录' : '生成登录密钥'} <ArrowRight size={16} />
            </button>
            <small>
              <ShieldCheck size={15} />
              登录后由你决定是否同步。共用电脑请使用独立浏览器配置。
            </small>
          </form>
        </div>
      </div>
    )
  const { author, me, used, quota } = board
  return (
    <div className="sp-panel account signed">
      <Author
        board={board}
        busy={busy}
        edit={() => {
          fail('')
          edit(!editing)
        }}
        notify={notify}
      />
      {alert}
      {editing && (
        <form
          className="edit-author"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            void run(async () => {
              await api('profile', Object.fromEntries(data))
              await readBoard()
              edit(false)
              notify('已保存')
            })
          }}
        >
          <label>
            作者名
            <input required name="name" maxLength={36} defaultValue={me.name} />
          </label>
          <label>
            个人简介
            <input name="bio" maxLength={96} defaultValue={author.bio} placeholder="写一句介绍自己的话" />
          </label>
          <div role="radiogroup" aria-label="头像颜色" className="color-picker">
            {Object.entries(colors).map(([key, name]) => (
              <label key={key} title={t(name)}>
                <input
                  type="radio"
                  name="color"
                  value={key}
                  defaultChecked={author.color === key}
                  aria-label={t(name)}
                />
                <span className="author-avatar" data-tone={key}>
                  <Check size={14} />
                </span>
              </label>
            ))}
          </div>
          <div className="sp-wrap">
            <button type="button" disabled={busy} className="flat" onClick={() => edit(false)}>
              取消
            </button>
            <button className="primary" disabled={busy}>
              保存
            </button>
          </div>
        </form>
      )}
      <div className="sp-two">
        <section className="author-security">
          <h3>
            <UserRound size={17} />
            我的账号
          </h3>
          <div className="author-space">
            <div className="sp-head">
              <b>同步空间</b>
              <small>
                {(used / mb).toFixed(2)} / {quota / mb} MiB
              </small>
            </div>
            <progress max={quota} value={used} aria-label="同步空间" />
            <small>
              {t('已同步项目')} {board.projects} · {t('登录设备')} {board.devices}
            </small>
          </div>
          {author.creator ? (
            <div className="creator-note">
              <Gift size={17} />
              <b>已享双倍同步空间</b>
            </div>
          ) : (
            board.rewards && (
              <form
                className="redeem"
                onSubmit={(e) => {
                  e.preventDefault()
                  const invite = String(new FormData(e.currentTarget).get('invite')).trim()
                  void run(async () => {
                    await api('redeem', { invite })
                    await readBoard()
                    notify('已享双倍同步空间')
                  })
                }}
              >
                <label>
                  兑换邀请码
                  <input
                    name="invite"
                    type="password"
                    required
                    maxLength={128}
                    autoComplete="off"
                    placeholder="输入邀请码"
                  />
                </label>
                <button className="secondary" disabled={busy}>
                  领取
                </button>
              </form>
            )
          )}
          <AccountAccess
            key={me.id}
            account={me.id}
            disabled={busy || cloud.running}
            signOut={forget}
            refreshProfile={() => void readBoard().catch(() => {})}
          />
          <div className="sp-head">
            <small>退出后，本机书架仍会保留。</small>
            <button
              type="button"
              className="secondary"
              disabled={busy || cloud.running}
              onClick={() => void run(logout)}
            >
              退出登录
            </button>
          </div>
        </section>
        <CloudPanel {...props} />
      </div>
    </div>
  )
}
