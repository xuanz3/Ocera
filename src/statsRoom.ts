import { boardMessage, parseBoard, parseProgress, progressMessage, type Score } from './stats.ts'

// Rooms stay alive when their dialog closes. There are no peers or timers before opt-in.
type Peer = {
  finished?: boolean
  pc: RTCPeerConnection
  channel?: RTCDataChannel
  seat: number
  timeout?: number
}
const peers = new Set<Peer>()
const fresh = (seat: number): Score => ({ seat, net: 0, focus: 0, online: true })
const init = () => ({
  role: 'none' as 'none' | 'host' | 'guest',
  mode: 0,
  minutes: 25,
  goal: 500,
  phase: 0,
  end: 0,
  seat: 1,
  scores: [fresh(1)],
  code: '',
  error: '',
  busy: false,
  pending: undefined as Peer | undefined,
})
export const room = init()
let ticker = 0
const label = 'Ocera-progress-1'
const prefix = 'ocera-room.'
export const remaining = () =>
  room.phase === 2 ? 0 : room.phase === 0 ? room.minutes * 60000 : Math.max(0, room.end - Date.now())
export function mine() {
  return room.scores.find((s) => s.seat === room.seat)!
}
export function countRound(now: number, delta: number, elapsed: number) {
  if (room.role === 'none' || room.phase !== 1 || now >= room.end) return
  const s = mine()
  if (!s) return
  s.net += delta
  s.focus += Math.min(elapsed, Math.max(0, room.minutes * 60000 - (room.end - now)))
}
function drop(peer: Peer) {
  if (!peers.delete(peer)) return
  clearTimeout(peer.timeout)
  peer.channel?.close()
  peer.pc.close()
  const score = room.scores.find((s) => s.seat === peer.seat)
  if (score) score.online = false
  if (room.pending === peer) {
    room.pending = undefined
    room.code = ''
    room.busy = false
    room.error = '配对未完成，请重新交换代码。'
  }
  if (room.role === 'guest') {
    room.error = '已断开，未继续发送进度。请退出后重新配对。'
    room.phase = 2
    clearInterval(ticker)
  }
}
export function leave() {
  clearInterval(ticker)
  for (const peer of peers) drop(peer)
  Object.assign(room, init())
}
function broadcast() {
  if (room.role !== 'host') return
  for (const peer of peers) {
    const ch = peer.channel
    if (ch?.readyState === 'open' && ch.bufferedAmount < 4096) {
      try {
        ch.send(boardMessage({ ...room, remain: Math.min(room.minutes * 60000, remaining()), seat: peer.seat }))
      } catch {
        drop(peer)
      }
    }
  }
}
function tick() {
  if (room.phase !== 1) return
  if (room.role === 'guest') {
    const peer = [...peers][0]
    if (peer?.channel?.readyState === 'open' && peer.channel.bufferedAmount < 4096) {
      try {
        peer.channel.send(progressMessage(mine(), room.mode === 2))
      } catch {
        drop(peer)
      }
    }
  } else {
    if (!remaining()) {
      stopRound()
      return
    }
    broadcast()
  }
}
window.addEventListener('pagehide', leave)
export function createRoom(mode: number, minutes: number, goal: number) {
  leave()
  Object.assign(room, { role: 'host', mode, minutes, goal })
}
export function startRound() {
  if (room.role !== 'host' || room.pending || room.phase !== 0) return
  room.phase = 1
  room.end = Date.now() + room.minutes * 60000
  ticker = window.setInterval(tick, 500)
  broadcast()
}
export function stopRound() {
  if (room.role !== 'host' || room.phase !== 1) return
  room.phase = 2
  clearInterval(ticker)
  broadcast()
}
function bind(peer: Peer, channel: RTCDataChannel) {
  if (peer.channel || channel.label !== label || !peers.has(peer)) {
    channel.close()
    return
  }
  peer.channel = channel
  channel.onclose = channel.onerror = () => drop(peer)
  channel.onopen = () => {
    if (!peers.has(peer)) return
    clearTimeout(peer.timeout)
    room.pending = undefined
    room.busy = false
    room.code = ''
    if (room.role === 'host') {
      room.scores = room.scores.filter((s) => s.seat !== peer.seat).concat(fresh(peer.seat))
      broadcast()
    }
  }
  channel.onmessage = ({ data }) => {
    if (!peers.has(peer)) return
    try {
      if (room.role === 'host') {
        const score = parseProgress(data)
        const item = room.scores.find((s) => s.seat === peer.seat)
        const final = room.phase === 2 && score.final && !peer.finished
        if (item && (room.phase === 1 || final)) {
          item.net = room.mode === 2 ? 0 : score.net
          item.focus = Math.max(0, Math.min(room.minutes * 60000 - remaining(), score.focus))
          if (final) {
            peer.finished = true
            broadcast()
          }
        }
      } else {
        const b = parseBoard(data)
        const local = mine()
        // Acknowledge the stop with the last partial interval, even for very short rounds.
        if (room.phase === 1 && b.phase === 2 && local)
          channel.send(progressMessage(local, room.mode === 2, true))
        if (room.phase === 1 && b.phase === 1) {
          const me = b.scores.find((s) => s.seat === b.seat)!
          Object.assign(me, local)
        }
        if (room.phase === 0 && b.phase === 1) ticker = window.setInterval(tick, 500)
        if (b.phase === 2) clearInterval(ticker)
        Object.assign(room, {
          mode: b.mode,
          minutes: b.minutes,
          goal: b.goal,
          phase: b.phase,
          end: Date.now() + b.remain,
          seat: b.seat,
          scores: b.scores,
        })
      }
    } catch {
      drop(peer)
    }
  }
}
function read(text: string, type: 'offer' | 'answer'): RTCSessionDescriptionInit {
  const code = text.replace(/\s/g, '')
  if (!code.startsWith(prefix) || code.length > 65536) throw Error()
  const raw = JSON.parse(atob(code.slice(prefix.length)))
  if (raw.type !== type || typeof raw.sdp !== 'string') throw Error()
  const lines = (raw.sdp as string).split(/\r?\n/)
  const candidates = lines.filter((s) => s.startsWith('a=candidate:'))
  const media = lines.filter((s) => s.startsWith('m='))
  if (
    media.length !== 1 ||
    !media[0].startsWith('m=application ') ||
    !candidates.length ||
    candidates.length > 128 ||
    candidates.some((s) => s.split(/\s+/)[7] !== 'host')
  )
    throw Error()
  return { type, sdp: raw.sdp }
}
export function cancelPair() {
  if (room.pending) drop(room.pending)
  room.error = ''
}
export async function pair(action: 'invite' | 'join' | 'answer', code = '') {
  if (room.busy) return
  room.error = ''
  let peer: Peer | undefined
  try {
    if (!window.isSecureContext || !window.RTCPeerConnection) throw Error()
    const remote = action === 'invite' ? undefined : read(code, action === 'join' ? 'offer' : 'answer')
    room.busy = true
    if (action === 'answer') {
      peer = room.pending!
      await peer.pc.setRemoteDescription(remote!)
      return
    }
    if (room.pending || room.phase !== 0) throw Error()
    const seat =
      action === 'join'
        ? 1
        : [2, 3, 4, 5, 6, 7, 8].find((n) => !room.scores.some((s) => s.seat === n && s.online))
    if (!seat) throw Error()
    const pc = new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 })
    peer = { pc, seat }
    const current = peer
    if (action === 'join') room.role = 'guest'
    peers.add(current)
    room.pending = current
    current.timeout = window.setTimeout(() => drop(current), 180000)
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') drop(current)
    }
    if (action === 'invite') bind(current, pc.createDataChannel(label))
    else {
      pc.ondatachannel = (event) => bind(current, event.channel)
      await pc.setRemoteDescription(remote!)
    }
    await pc.setLocalDescription(action === 'invite' ? await pc.createOffer() : await pc.createAnswer())
    if (pc.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          pc.onicegatheringstatechange = null
          resolve()
        }
        const timer = setTimeout(done, 6000)
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') done()
        }
      })
    }
    if (!peers.has(current)) return
    const output = prefix + btoa(JSON.stringify(pc.localDescription))
    read(output, action === 'invite' ? 'offer' : 'answer')
    room.code = output
    room.busy = false
  } catch {
    if (peer && !peers.has(peer)) return
    if (peer) drop(peer)
    room.busy = false
    room.error = '连接失败。请检查配对码、同一局域网及浏览器 WebRTC 权限。'
  }
}
