import { useState } from 'react'
import { ChevronDown, Monitor, KeyRound } from 'lucide-react'
import { api, token } from './cloud'
import type { Devices } from './hubClient'
import { t } from './i18n'
import './account.css'

type Props = { account: string; disabled: boolean; signOut: () => void; refreshProfile: () => void }
export function AccountAccess({ account, disabled, signOut, refreshProfile }: Props) {
  const [devices, setDevices] = useState<Devices>()
  const [phase, setPhase] = useState<'rotate' | 'delete'>()
  const [pending, setPending] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = busy || disabled
  async function perform(fn: () => Promise<void>) {
    if (locked) return
    setBusy(true)
    setProblem('')
    try {
      await fn()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : '请检查连接')
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    setDevices(await api('sessions'))
    refreshProfile()
  }
  const reset = () => {
    setPhase(undefined)
    setPending('')
    setProblem('')
  }
  async function confirmAction(form: HTMLFormElement) {
    const master = String(new FormData(form).get('master')).trim()
    if (phase === 'delete') {
      if (!window.confirm(t('永久删除这个账号及服务端的所有项目？本机稿件会保留。'))) return
      await api('deleteAccount', { master, confirm: account })
      signOut()
    } else if (!pending) {
      const response = await api('prepareRotation', { master })
      setPending(response.replacement)
    } else {
      const device = token()
      await api('confirmRotation', { master, replacement: pending })
      if (device === master) {
        signOut()
        return
      }
      form.reset()
      reset()
      await refresh()
    }
  }
  return (
    <details
      className="account-access"
      onToggle={(e) => {
        if (e.currentTarget.open) void perform(refresh)
        else reset()
      }}
    >
      <summary>
        <Monitor size={16} />
        登录设备与密钥
        <ChevronDown size={15} />
      </summary>
      {devices && (
        <ul>
          {devices.devices.map(({ id, label, created, expires }) => (
            <li key={id}>
              <div>
                <b>{label}</b>
                <small>
                  {new Date(created).toLocaleDateString()} – {new Date(expires).toLocaleDateString()}
                </small>
              </div>
              {id === devices.current ? (
                <small>当前设备</small>
              ) : (
                <button
                  type="button"
                  className="flat"
                  disabled={locked}
                  onClick={() =>
                    void perform(async () => {
                      await api('removeSession', { device: id })
                      await refresh()
                    })
                  }
                >
                  移除设备
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <small>设备登录有效期为 90 天。移除设备会阻止继续同步，已保存的本机稿件仍会保留。</small>
      {problem && (
        <p role="alert" className="error">
          {t(problem)}
        </p>
      )}
      {!phase ? (
        <div className="sp-wrap">
          <button className="secondary" disabled={locked} onClick={() => setPhase('rotate')}>
            <KeyRound size={15} />
            更换密钥
          </button>
          <button className="flat remove-account" disabled={locked} onClick={() => setPhase('delete')}>
            注销账号
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            void perform(() => confirmAction(form))
          }}
        >
          <label>
            当前账号密钥
            <input type="password" autoComplete="off" name="master" required maxLength={128} />
          </label>
          {pending && (
            <>
              <label>
                新账号密钥
                <input readOnly value={pending} onFocus={(e) => e.currentTarget.select()} />
              </label>
              <small>十分钟内确认后，旧密钥和其他设备的登录将失效。</small>
              <label className="check">
                <input type="checkbox" required />
                已单独保存新密钥
              </label>
            </>
          )}
          {phase === 'delete' && (
            <label className="check">
              <input type="checkbox" required />
              我确认永久删除账号和服务端副本
            </label>
          )}
          <div className="sp-wrap">
            <button type="button" disabled={busy} className="flat" onClick={reset}>
              取消
            </button>
            <button disabled={locked} className={phase === 'delete' ? 'danger' : 'primary'}>
              {phase === 'delete' ? t('确认注销') : pending ? t('启用新密钥') : t('生成新密钥')}
            </button>
          </div>
        </form>
      )}
    </details>
  )
}
