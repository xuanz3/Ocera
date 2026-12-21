import { current, insert, ensureProject, flush, peerState, applyPeer } from './library'
import { readRevision } from './storage'
import { uid, type Project } from './types'
import { syncPacket, syncProject } from './syncData'

type Phase = 'idle' | 'pairing' | 'offer' | 'answer' | 'verify' | 'active' | 'error'
type Status = {
  phase: Phase
  message: string
  code?: string
  number?: string
  project?: string
  version?: number
}
let status: Status = { phase: 'idle', message: '' }
const listeners = new Set<() => void>()
export const getSync = () => status
export function watchSync(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function update(value: Status) {
  status = value
  listeners.forEach((fn) => fn())
}
const prefix = 'OceraSync1.',
  label = 'ocera-sync-1'
const limit = 64 * 1024 * 1024,
  chunk = 16384
const conflict = '双方都有更改，已停止同步。两台设备各自保留版本，请核对后重新配对。'
const disconnected = '连接中断，未确认的修改仍留在原设备。请核对两端后重新配对。'
const noLink = '无法直连。请将两台设备接入同一局域网后重新配对。'
const invalid = '同步内容或版本校验失败，未继续同步。'
async function hash(bytes: Uint8Array<ArrayBuffer>) {
  const result = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(result), (n) => n.toString(16).padStart(2, '0')).join('')
}
function parse(code: string, type: 'offer' | 'answer'): RTCSessionDescriptionInit {
  const text = code.replace(/\s/g, '')
  if (text.length > 65536 || !text.startsWith(prefix)) throw Error()
  const d = JSON.parse(atob(text.slice(prefix.length)))
  if (d.type !== type || typeof d.sdp !== 'string') throw Error()
  const lines = (d.sdp as string).split(/\r?\n/)
  const media = lines.filter((l) => l.startsWith('m='))
  const routes = lines.filter((l) => l.startsWith('a=candidate:'))
  if (
    media.length !== 1 ||
    !media[0].startsWith('m=application ') ||
    !routes.length ||
    routes.length > 128 ||
    routes.some((r) => r.split(/\s+/)[7] !== 'host')
  )
    throw Error()
  return { type, sdp: d.sdp }
}

let live: Session | undefined
export function stopSync(message = '') {
  const last = live
  live = undefined
  last?.close()
  update(message ? { phase: 'error', message } : { phase: 'idle', message: '' })
}
export async function pair(id?: string, invitation?: string) {
  stopSync()
  try {
    if (id && current(id).private) throw Error()
    const s = (live = new Session(id))
    await s.start(invitation)
  } catch {
    if (!live) stopSync(noLink)
  }
}
export const join = (answer: string) => live?.join(answer)
export const confirmPeer = () => live?.confirm()

class Session {
  pc = new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 })
  dc?: RTCDataChannel
  timer = 0
  interval = 0
  code = ''
  number = ''
  local = false
  remote = false
  working = false
  sending?: Project
  base?: Project
  seq = 0
  buffer?: Uint8Array<ArrayBuffer>
  expected = ''
  offset = 0
  constructor(public id?: string) {
    this.pc.oniceconnectionstatechange = () => {
      if (['failed', 'disconnected'].includes(this.pc.iceConnectionState)) this.fail(disconnected)
    }
  }
  close() {
    clearTimeout(this.timer)
    clearInterval(this.interval)
    this.dc?.close()
    this.pc.close()
  }
  fail(message: string) {
    if (live === this) stopSync(message)
  }
  timeout(ms: number, reason: string) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.fail(reason), ms)
  }
  show(message: string) {
    if (live === this)
      update({ phase: 'active', message, version: this.seq, project: this.base?.name || this.sending?.name })
  }
  async gather(desc: RTCSessionDescriptionInit) {
    await this.pc.setLocalDescription(desc)
    if (this.pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          this.pc.onicegatheringstatechange = null
          resolve()
        }
        const timer = window.setTimeout(done, 6500)
        this.pc.onicegatheringstatechange = () => {
          if (this.pc.iceGatheringState === 'complete') done()
        }
      })
    this.code = prefix + btoa(JSON.stringify(this.pc.localDescription))
    return parse(this.code, desc.type as 'offer' | 'answer')
  }
  async verify(offer: string, answer: string) {
    const signature = await hash(new TextEncoder().encode(offer + '\n' + answer))
    this.number = (parseInt(signature.slice(0, 10), 16) % 1000000).toString().padStart(6, '0')
  }
  async start(invitation?: string) {
    update({ phase: 'pairing', message: '正在生成本次配对码…' })
    this.timeout(300000, '配对已超时，请重新发起。')
    try {
      if (this.id) {
        this.bind(this.pc.createDataChannel(label, { ordered: true }))
        await this.gather(await this.pc.createOffer())
        if (live === this) update({ phase: 'offer', message: '请将邀请代码交给另一台设备', code: this.code })
      } else {
        const offer = parse(invitation || '', 'offer')
        this.pc.ondatachannel = (e) => this.bind(e.channel)
        await this.pc.setRemoteDescription(offer)
        const answer = await this.gather(await this.pc.createAnswer())
        await this.verify(offer.sdp!, answer.sdp!)
        if (live === this) update({ phase: 'answer', message: '请把应答码交还发起设备', code: this.code })
      }
    } catch {
      this.fail(invitation ? '邀请代码无效或浏览器无法直连，请重新配对。' : noLink)
    }
  }
  async join(code: string) {
    if (status.phase !== 'offer') return
    update({ phase: 'pairing', message: '正在建立直连…' })
    this.timeout(40000, noLink)
    try {
      const answer = parse(code, 'answer')
      await this.verify(parse(this.code, 'offer').sdp!, answer.sdp!)
      await this.pc.setRemoteDescription(answer)
    } catch {
      this.fail('应答码无效，请重新配对。')
    }
  }
  bind(dc: RTCDataChannel) {
    if (live !== this || this.dc || dc.label !== label) {
      dc.close()
      return
    }
    this.dc = dc
    dc.binaryType = 'arraybuffer'
    dc.onclose = dc.onerror = () => this.fail(disconnected)
    dc.onopen = () => {
      if (live !== this) return
      if (!this.number) return this.fail(noLink)
      update({ phase: 'verify', number: this.number, message: '两台设备的核对码应完全一致' })
    }
    dc.onmessage = ({ data }) => {
      if (live === this) void this.receive(data).catch(() => this.fail(invalid))
    }
  }
  confirm() {
    if (status.phase !== 'verify' || this.local) return
    this.local = true
    this.dc!.send('confirmed')
    update({ ...status, message: '已确认，正在等待另一台设备…' })
    this.ready()
  }
  ready() {
    if (!this.local || !this.remote || this.interval) return
    this.show('正在建立独立副本…')
    this.timeout(120000, disconnected)
    this.interval = window.setInterval(() => void this.tick(), 850)
    void this.tick()
  }
  ordinary() {
    if (live !== this || !this.id) return false
    try {
      if (!current(this.id).private) return true
    } catch {}
    this.fail('项目已移除或设为私密，已断开同步。')
    return false
  }
  async tick() {
    if (!this.id || !this.ordinary() || this.working || this.sending || this.buffer) return
    if (peerState().error) return this.fail('本机保存异常，请先处理本机稿件。')
    if (peerState().pending || this.base === current(this.id)) return
    this.working = true
    try {
      const p = await ensureProject(this.id)
      if (!this.ordinary() || p.private || this.base === p) return
      const bytes = new TextEncoder().encode(JSON.stringify(syncPacket(p, this.seq + 1, this.base)))
      if (bytes.length > limit) return this.fail('本次数据超过 64 MiB，请减小图片或项目后再试。')
      const digest = await hash(bytes)
      if (!this.ordinary() || p !== current(this.id) || peerState().pending) return
      if ((await readRevision()) !== peerState().revision)
        return this.fail('另一窗口更改了本机资料，请重新打开后配对。')
      if (!this.ordinary() || p !== current(this.id)) return
      this.sending = p
      this.show(this.seq ? '正在发送增量…' : '正在发送初稿…')
      this.timeout(120000, disconnected)
      const dc = this.dc!
      dc.send(JSON.stringify({ size: bytes.length, digest }))
      for (let i = 0; i < bytes.length; i += chunk) {
        while (dc.bufferedAmount > 32 * chunk) {
          await new Promise((resolve) => setTimeout(resolve, 35))
          if (!this.ordinary()) return
        }
        dc.send(bytes.subarray(i, i + chunk))
      }
      dc.send('end')
    } catch {
      this.fail(disconnected)
    } finally {
      this.working = false
    }
  }
  async receive(data: unknown) {
    if (data === 'confirmed' && !this.remote) {
      this.remote = true
      this.ready()
      return
    }
    if (!this.local || !this.remote) throw Error()
    if (data === 'ack:' + (this.seq + 1) && this.sending) {
      clearTimeout(this.timer)
      this.base = this.sending
      this.sending = undefined
      this.seq++
      this.show('已同步')
      return
    }
    if (this.working || this.sending || (!this.base && this.id)) return this.fail(conflict)
    if (typeof data !== 'string') {
      if (
        !(data instanceof ArrayBuffer) ||
        !this.buffer ||
        !data.byteLength ||
        data.byteLength > chunk ||
        this.offset + data.byteLength > this.buffer.byteLength
      )
        throw Error()
      this.buffer.set(new Uint8Array(data), this.offset)
      this.offset += data.byteLength
      return
    }
    if (!this.buffer) {
      if (data.length > 256) throw Error()
      const { size, digest } = JSON.parse(data)
      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > limit ||
        typeof digest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(digest)
      )
        throw Error()
      this.timeout(120000, disconnected)
      this.expected = digest
      this.buffer = new Uint8Array(size)
      this.offset = 0
      this.show('正在接收…')
      return
    }
    if (data !== 'end' || this.offset !== this.buffer.length) throw Error()
    this.working = true
    const bytes = this.buffer
    this.buffer = undefined
    if ((await hash(bytes)) !== this.expected) throw Error()
    const packet = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    const p = syncProject(packet, this.id ?? uid(), this.seq + 1, this.base)
    if (live !== this) return
    try {
      if (!this.base) {
        await insert(p)
        this.id = p.id
        this.base = await ensureProject(p.id)
      } else {
        // Never touch a live composition, draft or a dialog holding a stale project.
        while (live === this) {
          if (!this.ordinary()) return
          if (current(p.id) !== this.base || peerState().error) return this.fail(conflict)
          if (
            !peerState().pending &&
            !document.activeElement?.closest('input,select,textarea,[contenteditable]') &&
            !Array.from(document.querySelectorAll('dialog[open]')).some((d) => !d.querySelector('.oc-sync'))
          )
            break
          this.show('等待本机结束输入或关闭其他弹窗…')
          await new Promise((resolve) => setTimeout(resolve, 350))
        }
        if (live !== this) return
        applyPeer(this.base, p)
        await flush()
        this.base = p
      }
    } catch {
      return this.fail('本机未能确认保存，已停止同步。请检查两台设备的稿件。')
    }
    if (live !== this) return
    clearTimeout(this.timer)
    this.working = false
    this.seq++
    this.dc!.send('ack:' + this.seq)
    this.show('已同步')
  }
}
window.addEventListener('pagehide', () => {
  if (live) stopSync(disconnected)
})
