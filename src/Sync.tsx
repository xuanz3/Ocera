import { useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeftRight, Copy, ShieldCheck, Unplug } from 'lucide-react'
import { Dialog } from './ui'
import type { Project } from './types'
import { getSync, watchSync, pair, join, confirmPeer, stopSync } from './syncPeer'
import './sync.css'

function useSession() {
  return useSyncExternalStore(watchSync, getSync)
}
export function SyncStatus({ onOpen }: { onOpen: () => void }) {
  const { phase, message } = useSession()
  if (phase === 'idle') return null
  const label =
    phase === 'error' ? '同步已停' : phase !== 'active' ? '配对中' : message === '已同步' ? '已同步' : '同步中'
  return (
    <button
      onClick={onOpen}
      className={'oc-sync-status ' + phase}
      title={message}
      aria-label={label + '，查看同步状态'}
    >
      <ArrowLeftRight size={15} />
      <span>{label}</span>
    </button>
  )
}

export function Sync({ p, close }: { p: Project; close: () => void }) {
  const state = useSession()
  const [joining, setJoining] = useState(false)
  const [code, write] = useState('')
  const [copied, setCopied] = useState('')
  const output = useRef<HTMLTextAreaElement>(null)
  const supported = window.isSecureContext && !!window.RTCPeerConnection && !!crypto.subtle
  const isOffer = state.phase === 'offer'
  function reset() {
    stopSync()
    setJoining(false)
    write('')
    setCopied('')
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(state.code!)
      setCopied('已复制')
    } catch {
      output.current?.select()
      setCopied('请手动复制')
    }
  }
  const input = (
    <label>
      {isOffer ? '粘贴另一台设备的应答码' : '粘贴发起设备的邀请代码'}
      <textarea
        maxLength={65536}
        rows={3}
        value={code}
        onChange={(e) => write(e.target.value)}
        autoCorrect="off"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
      />
    </label>
  )
  return (
    <Dialog title="设备间实时同步" close={close} width={490}>
      <div className="stack oc-sync">
        {state.phase === 'idle' ? (
          <>
            {!supported ? (
              <p>请使用支持 WebRTC 的浏览器，通过 HTTPS 或本机地址打开应用。</p>
            ) : p.private ? (
              <p>私密项目不参与同步。请先切换至普通项目。</p>
            ) : (
              <>
                <p>
                  请让两台设备接入同一局域网。发起同步会向另一台设备发送《{p.name}
                  》的全部作品、回收站与图片。
                </p>
                <p className="hint">
                  接收端会在书架新建独立的同名项目。请打开这份新副本继续写作。两边保存的改动自动互传，同时改稿将停止同步，各自保留原稿。
                </p>
                <p className="hint">
                  仅与自己的设备交换配对码，两端都要核对数字。每次传输上限 64
                  MiB。无需服务器，断开后需重新配对。
                </p>
                {joining ? (
                  <>
                    {input}
                    <div className="actions">
                      <button className="secondary" onClick={() => setJoining(false)}>
                        返回
                      </button>
                      <button
                        className="primary"
                        disabled={!code.trim()}
                        onClick={() => {
                          void pair(undefined, code)
                          write('')
                        }}
                      >
                        生成应答码
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="actions">
                    <button className="secondary" onClick={() => setJoining(true)}>
                      接收新副本
                    </button>
                    <button className="primary" onClick={() => void pair(p.id)}>
                      发起当前项目同步
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <strong role="status">{state.message}</strong>
            {state.code && (
              <>
                <textarea
                  rows={3}
                  aria-label={isOffer ? '邀请代码' : '应答码'}
                  readOnly
                  ref={output}
                  value={state.code}
                  onFocus={(e) => e.target.select()}
                />
                <button className="secondary" onClick={copy}>
                  <Copy size={15} />
                  {copied || '复制' + (isOffer ? '邀请代码' : '应答码')}
                </button>
              </>
            )}
            {isOffer && (
              <>
                {input}
                <button
                  className="primary"
                  disabled={!code.trim()}
                  onClick={() => {
                    void join(code)
                    write('')
                  }}
                >
                  连接两台设备
                </button>
              </>
            )}
            {state.phase === 'verify' && (
              <>
                <output className="oc-sync-number">{state.number}</output>
                <p className="hint">请在两台设备上逐位核对。如果不一致，请立即断开。双方都确认后开始同步。</p>
                <button className="primary" disabled={state.message.startsWith('已确认')} onClick={confirmPeer}>
                  <ShieldCheck size={16} />
                  两端一致，确认同步
                </button>
              </>
            )}
            {state.phase === 'active' && (
              <>
                {state.project && (
                  <p>
                    《{state.project}》 · {state.version ? '已确认第 ' + state.version + ' 版' : '等待对方保存'}
                  </p>
                )}
                <p className="hint">
                  关闭此窗口后仍会同步。请保持两台设备在线并打开应用。设备休眠、系统暂停网页或断网会中断连接。
                </p>
                <p className="hint">两边可以轮流编辑。对方正在输入时会等待，请暂时点到编辑区外接收更新。</p>
              </>
            )}
            <div className="actions">
              <button className="secondary" onClick={reset}>
                <Unplug size={16} />
                {state.phase === 'error' ? '返回' : '断开连接'}
              </button>
              {state.phase === 'active' && (
                <button className="primary" onClick={close}>
                  继续写作
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
