import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Copy, Download, ShieldCheck } from 'lucide-react'
import { uid, type Project } from './types'
import { validateProject } from './storage'
import './transfer.css'

type Props = { project: Project; onReceive: (p: Project) => Promise<void> }
type Phase =
  | 'choose'
  | 'input'
  | 'generating'
  | 'offer'
  | 'answer'
  | 'connecting'
  | 'ready'
  | 'moving'
  | 'saving'
  | 'done'
  | 'error'
type Connection = {
  pc: RTCPeerConnection
  sending: boolean
  channel?: RTCDataChannel
  key?: string
  deadline?: number
  timer?: number
  sent?: string
  complete?: boolean
}

const CHUNK = 16 * 1024
const MAX_BYTES = 64 * 1024 * 1024
const LINK = 'Ocera-1.'
const CHANNEL = 'ocera-local-v1'
const NO_LINK = '无法建立直接连接。请让两台设备接入同一局域网，保持页面打开后重试。'
const INTERRUPTED = '连接中断，无法确认迁移结果。原稿仍在发送设备上，请检查接收设备后再试。'
const INVALID = '资料校验未通过，未导入项目。请从发送设备重新发起迁移。'

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('')
}

// The exchanged text is limited to signaling for a single data channel.
// With no ICE servers and only host candidates there is no relay fallback.
function readCode(text: string, type: 'offer' | 'answer'): RTCSessionDescriptionInit {
  const code = text.replace(/\s/g, '')
  if (code.length > 65536 || !code.startsWith(LINK)) throw new Error()
  const raw = JSON.parse(atob(code.slice(LINK.length)))
  if (raw.type !== type || typeof raw.sdp !== 'string') throw new Error()
  const lines = (raw.sdp as string).split(/\r?\n/)
  const media = lines.filter((l) => l.startsWith('m='))
  const routes = lines.filter((l) => l.startsWith('a=candidate:'))
  if (
    media.length !== 1 ||
    !media[0].startsWith('m=application ') ||
    !routes.length ||
    routes.length > 128 ||
    routes.some((line) => line.split(/\s+/)[7] !== 'host')
  ) {
    throw new Error()
  }
  return { type, sdp: raw.sdp }
}

async function gather(pc: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await pc.setLocalDescription(description)
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timeout)
        pc.removeEventListener('icegatheringstatechange', check)
        resolve()
      }
      const check = () => {
        if (pc.iceGatheringState === 'complete') finish()
      }
      const timeout = window.setTimeout(finish, 7000)
      pc.addEventListener('icegatheringstatechange', check)
      check()
    })
  }
  const code = LINK + btoa(JSON.stringify(pc.localDescription))
  readCode(code, description.type as 'offer' | 'answer')
  return code
}

function OutputCode({ code, label }: { code: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [status, setStatus] = useState('复制')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setStatus('已复制')
    } catch {
      ref.current?.focus()
      ref.current?.select()
      setStatus('已选中，请手动复制')
    }
  }
  return (
    <div className="ot-code">
      <div>
        <span>{label}</span>
        <button type="button" onClick={copy}>
          <Copy size={14} />
          {status}
        </button>
      </div>
      <textarea
        aria-label={label}
        rows={2}
        ref={ref}
        readOnly
        value={code}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  )
}

export default function Transfer({ project, onReceive }: Props) {
  const active = useRef<Connection | null>(null)
  const receive = useRef(onReceive)
  receive.current = onReceive
  const [phase, setPhase] = useState<Phase>('choose')
  const [code, setCode] = useState('')
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [number, setNumber] = useState('')
  const [percent, setPercent] = useState(0)
  const [sending, setSending] = useState(false)
  const [name, setName] = useState('')
  const supported =
    window.isSecureContext &&
    !!window.crypto?.subtle &&
    typeof window.crypto.randomUUID === 'function' &&
    !!window.RTCPeerConnection

  function dispose() {
    const c = active.current
    if (!c) return
    active.current = null
    clearTimeout(c.deadline)
    clearTimeout(c.timer)
    c.channel?.close()
    c.pc.close()
  }
  useEffect(() => dispose, [])

  function startOver() {
    dispose()
    setPhase('choose')
    setCode('')
    setInput('')
    setError('')
    setNumber('')
    setPercent(0)
    setName('')
  }
  function fail(c: Connection, reason: string) {
    if (active.current !== c || c.complete) return
    dispose()
    setError(reason)
    setPhase('error')
  }
  function timeout(c: Connection, seconds: number, message: string) {
    clearTimeout(c.deadline)
    c.deadline = window.setTimeout(() => fail(c, message), seconds * 1000)
  }

  function connectChannel(c: Connection, channel: RTCDataChannel) {
    if (c.channel || channel.label !== CHANNEL || active.current !== c) {
      channel.close()
      return
    }
    c.channel = channel
    channel.binaryType = 'arraybuffer'
    let expected = ''
    let buffer: Uint8Array<ArrayBuffer> | undefined
    let offset = 0
    let finalizing = false
    channel.onopen = () => {
      if (active.current !== c || !c.key) return fail(c, NO_LINK)
      setNumber(c.key)
      setCode('')
      setInput('')
      setPhase('ready')
      timeout(c, 300, '本次配对已超时，请重新生成配对码。')
    }
    channel.onclose = channel.onerror = () => {
      if (!finalizing) fail(c, INTERRUPTED)
    }
    channel.onmessage = async ({ data }: MessageEvent) => {
      if (active.current !== c || c.complete || finalizing) return
      try {
        if (c.sending) {
          if (typeof data !== 'string' || !c.sent || data !== 'saved:' + c.sent) throw new Error()
          c.complete = true
          setPhase('done')
          dispose()
          return
        }
        timeout(c, 60, INTERRUPTED)
        if (typeof data === 'string') {
          if (data.length > 256) throw new Error()
          if (!buffer) {
            const { size, hash } = JSON.parse(data)
            if (
              !Number.isSafeInteger(size) ||
              size < 1 ||
              size > MAX_BYTES ||
              typeof hash !== 'string' ||
              !/^[a-f0-9]{64}$/.test(hash)
            )
              throw new Error()
            expected = hash
            buffer = new Uint8Array(size)
            setPhase('moving')
            return
          }
          if (data !== 'end' || offset !== buffer.byteLength) throw new Error()
          finalizing = true
          clearTimeout(c.deadline)
          setPhase('saving')
          if ((await digest(buffer)) !== expected) throw new Error()
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
          buffer = undefined
          const draft = validateProject(JSON.parse(decoded))
          if (active.current !== c) return
          try {
            await receive.current({ ...draft, id: uid(), private: true, modified: Date.now() })
          } catch {
            return fail(c, '接收设备未能保存项目。请检查本机空间并重新尝试。')
          }
          if (active.current !== c) return
          c.complete = true
          setName(draft.name)
          setPhase('done')
          // A completed send requires the recipient's durable-write acknowledgement.
          c.timer = window.setTimeout(() => {
            if (active.current === c) dispose()
          }, 3000)
          if (channel.readyState === 'open') channel.send('saved:' + expected)
          return
        }
        if (
          !buffer ||
          !(data instanceof ArrayBuffer) ||
          !data.byteLength ||
          data.byteLength > CHUNK ||
          data.byteLength + offset > buffer.length
        )
          throw new Error()
        buffer.set(new Uint8Array(data), offset)
        offset += data.byteLength
        setPercent(Math.floor((offset / buffer.byteLength) * 100))
      } catch {
        fail(c, c.sending ? INTERRUPTED : INVALID)
      }
    }
  }

  async function negotiate(mode: 'offer' | 'answer' | 'join') {
    const isSender = mode !== 'answer'
    let remote: RTCSessionDescriptionInit | undefined
    if (mode !== 'offer') {
      try {
        remote = readCode(input, mode === 'join' ? 'answer' : 'offer')
      } catch {
        setError('配对码无效。请确认已粘贴另一台设备上的完整' + (isSender ? '应答码。' : '邀请代码。'))
        return
      }
    }
    setError('')
    setSending(isSender)
    setInput('')
    setPhase(mode === 'join' ? 'connecting' : 'generating')
    let c: Connection
    try {
      c =
        mode === 'join'
          ? active.current!
          : {
              sending: isSender,
              pc: new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 }),
            }
    } catch {
      setError('当前浏览器不支持设备直连，请用支持 WebRTC 的浏览器重试。')
      setPhase('error')
      return
    }
    active.current = c
    const pc = c.pc
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') fail(c, NO_LINK)
    }
    timeout(c, mode === 'join' ? 40 : 300, mode === 'join' ? NO_LINK : '本次配对已过期，请重试。')
    try {
      if (mode === 'offer') {
        connectChannel(c, pc.createDataChannel(CHANNEL, { ordered: true }))
        const next = await gather(pc, await pc.createOffer())
        if (active.current !== c) return
        setCode(next)
        setPhase('offer')
        return
      }
      if (mode === 'answer') {
        pc.ondatachannel = (event) => connectChannel(c, event.channel)
        await pc.setRemoteDescription(remote!)
        const answer = await gather(pc, await pc.createAnswer())
        if (active.current !== c) return
        c.key = await confirmation(remote!.sdp!, readCode(answer, 'answer').sdp!)
        if (active.current !== c) return
        setCode(answer)
        setPhase('answer')
      } else {
        c.key = await confirmation(readCode(code, 'offer').sdp!, remote!.sdp!)
        if (active.current === c) await pc.setRemoteDescription(remote!)
      }
    } catch {
      fail(c, NO_LINK)
    }
  }

  async function confirmation(offer: string, answer: string) {
    const hash = await digest(new TextEncoder().encode(offer + '\n' + answer))
    return (parseInt(hash.slice(0, 10), 16) % 1000000).toString().padStart(6, '0')
  }

  async function send() {
    const c = active.current
    if (!c?.sending || !c.channel || c.sent) return
    const channel = c.channel
    setPhase('moving')
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = new TextEncoder().encode(JSON.stringify(validateProject(project)))
    } catch {
      return fail(c, '本机项目校验未通过。请检查图片格式和资料关联后重试。原稿已保留。')
    }
    try {
      if (bytes.byteLength > MAX_BYTES) return fail(c, '项目超过本次直连的 64 MiB 上限，未传输。原稿已保留。')
      const hash = await digest(bytes)
      if (active.current !== c) return
      setName(project.name)
      channel.send(JSON.stringify({ size: bytes.byteLength, hash }))
      for (let i = 0; i < bytes.length; i += CHUNK) {
        timeout(c, 60, INTERRUPTED)
        while (channel.bufferedAmount > CHUNK * 32) {
          await new Promise((resolve) => window.setTimeout(resolve, 35))
          if (active.current !== c || channel.readyState !== 'open') return fail(c, INTERRUPTED)
        }
        channel.send(bytes.subarray(i, i + CHUNK))
        setPercent(Math.min(100, Math.floor(((i + CHUNK) * 100) / bytes.length)))
      }
      c.sent = hash
      channel.send('end')
      setPhase('saving')
      timeout(c, 90, INTERRUPTED)
    } catch {
      fail(c, INTERRUPTED)
    }
  }

  const inputBox = (isAnswer: boolean) => (
    <div className="ot-code">
      <label htmlFor="ot-input">{isAnswer ? '粘贴接收设备的应答码' : '粘贴发送设备的邀请代码'}</label>
      <textarea
        rows={2}
        id="ot-input"
        maxLength={65536}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        value={input}
        onChange={(e) => {
          setInput(e.target.value)
          setError('')
        }}
        placeholder={isAnswer ? '应答码' : '邀请代码'}
      />
    </div>
  )

  return (
    <div className="oc-transfer">
      {!supported ? (
        <p>请在支持 WebRTC 的浏览器中使用 HTTPS 或本机地址打开 Ocera。私密内容无法通过文件中转。</p>
      ) : (
        <>
          {phase === 'choose' && (
            <>
              <p>两台设备连接同一局域网并打开此窗口。交换配对码后，资料直接传到另一台设备，原稿留在本机。</p>
              <button type="button" className="ot-option" onClick={() => negotiate('offer')}>
                <ArrowUpRight size={21} />
                <span>
                  发送当前项目<small>{project.name}</small>
                </span>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="ot-option"
                onClick={() => {
                  setSending(false)
                  setPhase('input')
                }}
              >
                <Download size={20} />
                <span>
                  接收项目<small>保存为新的本地私密副本</small>
                </span>
                <ChevronRight size={16} />
              </button>
              <p className="ot-foot">
                <ShieldCheck size={16} />
                包含本项目的回收站章节和内嵌附件，不含版本历史。上限 64 MiB。
              </p>
            </>
          )}
          {phase === 'input' && (
            <>
              <p>在另一台设备上选择“发送当前项目”，复制邀请代码后粘贴到这里。</p>
              {inputBox(false)}
            </>
          )}
          {phase === 'generating' && <p role="status">正在生成本次连接的配对码…</p>}
          {phase === 'offer' && (
            <>
              <p>把邀请代码交给另一台设备，在“接收项目”中生成应答码。请只在自己的设备间交换代码。</p>
              <OutputCode code={code} label="邀请代码" />
              {inputBox(true)}
            </>
          )}
          {phase === 'answer' && (
            <>
              <p>将应答码粘贴回发送设备，点击“建立直连”。请保持当前页面打开。</p>
              <OutputCode code={code} label="应答码" />
            </>
          )}
          {phase === 'connecting' && <p role="status">正在建立设备间直连…</p>}
          {phase === 'ready' && (
            <>
              <p>
                {sending
                  ? '请对照两台设备显示的数字。仅在完全一致时发送。'
                  : '请核对发送设备上的数字。确认一致后，在发送设备上开始传输。'}
              </p>
              <strong className="ot-number" aria-label="核对数字">
                {number}
              </strong>
              {sending && <p>即将发送「{project.name}」。原稿仍保留在当前设备上。</p>}
            </>
          )}
          {(phase === 'moving' || phase === 'saving') && (
            <>
              <p role="status">
                {phase === 'moving'
                  ? (sending ? '正在发送' : '正在接收') + ' · ' + percent + '%'
                  : sending
                    ? '正在等待接收设备保存确认…'
                    : '正在校验并保存项目…'}
              </p>
              <progress max="100" value={percent} aria-label="传输进度" />
              <p>请保持两台设备的页面打开。</p>
            </>
          )}
          {phase === 'done' && (
            <>
              <strong className="ot-success">
                <Check size={19} />
                {sending ? '接收设备已保存' : '已存为本地私密副本'}
              </strong>
              <p>
                「{name}
                」已完成校验。请在新设备上离线打开，核对正文、设定和原图。旧稿会保留，确认无误后可在旧设备上手动删除。
              </p>
            </>
          )}
          {error && (
            <p className="ot-error" role="alert">
              {error}
            </p>
          )}
          {phase !== 'choose' && phase !== 'saving' && (
            <div className="ot-actions">
              <button type="button" onClick={startOver}>
                <ArrowLeft size={15} />
                {phase === 'error' ? '重新配对' : phase === 'done' ? '返回' : '取消'}
              </button>
              {phase === 'input' && (
                <button
                  type="button"
                  className="ot-primary"
                  disabled={!input.trim()}
                  onClick={() => negotiate('answer')}
                >
                  生成应答码
                </button>
              )}
              {phase === 'offer' && (
                <button
                  type="button"
                  className="ot-primary"
                  disabled={!input.trim()}
                  onClick={() => negotiate('join')}
                >
                  建立直连
                </button>
              )}
              {phase === 'ready' && sending && (
                <button type="button" className="ot-primary" onClick={send}>
                  数字一致，发送
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
