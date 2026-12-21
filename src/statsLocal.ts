import { dateKey, emptyDay, focusInterval, type Day } from './stats.ts'
import { countRound } from './statsRoom.ts'

const prefix = 'ocera:writing:'
const pending = new Map<string, Day>()
const minutes = new Map<number, number>()
let previous = 0,
  timer = 0
export const status = { error: false }
function load(key: string) {
  try {
    return localStorage.getItem(prefix + key)
  } catch {
    status.error = true
    return null
  }
}
function stored(key: string): Day {
  try {
    const s = JSON.parse(load(key) || 'null')
    if (s && [s.net, s.edits, s.focus].every(Number.isSafeInteger))
      return { net: s.net, focus: s.focus, edits: s.edits }
  } catch {
    status.error = true
  }
  return emptyDay()
}
function read(key: string) {
  const base = stored(key),
    x = pending.get(key)
  if (x) {
    base.net += x.net
    base.edits += x.edits
    base.focus += x.focus
  }
  return base
}
export const lookup = (date: Date) => read(dateKey(date))
export function goal() {
  return Math.max(1, Math.min(1000000, Math.floor(Number(load('goal')) || 2000)))
}
export function setGoal(value: number) {
  try {
    localStorage.setItem(prefix + 'goal', String(value))
  } catch {
    status.error = true
  }
}
const minute = () => Math.floor(Date.now() / 60000)
const first = minute()
try {
  const saved = JSON.parse(load('hour') || '[]')
  for (const [t, n] of saved)
    if (Number.isSafeInteger(t) && Number.isSafeInteger(n) && t > first - 60 && t <= first) minutes.set(t, n)
} catch {
  status.error = true
}
export function speed() {
  const current = minute()
  let total = 0
  for (const [t, n] of minutes) {
    if (t <= current - 60 || t > current) minutes.delete(t)
    else total += n
  }
  return total
}
function flush() {
  clearTimeout(timer)
  timer = 0
  if (!pending.size) return
  try {
    for (const key of pending.keys()) {
      localStorage.setItem(prefix + key, JSON.stringify(read(key)))
      pending.delete(key)
    }
    speed()
    localStorage.setItem(prefix + 'hour', JSON.stringify([...minutes]))
    status.error = false
  } catch {
    status.error = true
  }
}
// Called in the editor input path. No DOM reads, storage operations or rendering.
export function recordWriting(_projectId: string, _chapterId: string, delta: number) {
  if (!Number.isSafeInteger(delta)) return
  const now = Date.now()
  const key = dateKey(new Date(now))
  const elapsed = focusInterval(previous, now)
  previous = now
  const current = pending.get(key) ?? emptyDay()
  current.net += delta
  current.focus += elapsed
  current.edits++
  pending.set(key, current)
  const slot = Math.floor(now / 60000)
  minutes.set(slot, (minutes.get(slot) ?? 0) + delta)
  countRound(now, delta, elapsed)
  if (!timer) timer = window.setTimeout(flush, 1000)
}
function suspend() {
  previous = 0
  flush()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend()
})
window.addEventListener('pagehide', suspend)
