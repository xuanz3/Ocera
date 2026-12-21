// Local calendar dates avoid UTC rollover and daylight-saving off-by-one errors.
export type Day = { net: number; focus: number; edits: number }
export const emptyDay = (): Day => ({ net: 0, focus: 0, edits: 0 })
export function dateKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
export const month = (d: Date, n = 0) => new Date(d.getFullYear(), d.getMonth() + n, 1, 12)
export function period(d: Date, unit: 'week' | 'month', offset = 0) {
  const first = unit === 'month' ? month(d, offset) : shift(d, 7 * offset - ((d.getDay() + 6) % 7))
  const count = unit === 'month' ? shift(month(first, 1), -1).getDate() : 7
  return Array.from({ length: count }, (_, i) => shift(first, i))
}
export function report(days: Date[], lookup: (d: Date) => Day) {
  const records = days.map(lookup)
  return records.reduce(
    (a, x) => ({ net: a.net + x.net, focus: a.focus + x.focus, active: a.active + Number(x.edits > 0) }),
    { net: 0, focus: 0, active: 0 },
  )
}
export function streak(today: Date, lookup: (d: Date) => Day) {
  let date = lookup(today).edits ? today : shift(today, -1),
    count = 0
  while (lookup(date).edits) {
    count++
    date = shift(date, -1)
  }
  return count
}
export function focusInterval(last: number, now: number) {
  return last > 0 && now > last && now - last <= 60000 ? now - last : 0
}
export function progress(net: number, goal: number) {
  return Math.max(0, Math.min(100, (100 * net) / goal))
}
export type Score = { seat: number; net: number; focus: number; online: boolean }
export type Round = {
  mode: number
  minutes: number
  goal: number
  phase: number
  remain: number
  seat: number
  scores: Score[]
}
const valid = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= lo && n <= hi
// The only outgoing wire fields are bounded numbers. Never spread a project or a sub-object.
export function progressMessage(s: Score, study: boolean, final = false) {
  return JSON.stringify([study ? 0 : s.net, s.focus, ...(final ? [1] : [])])
}
export function boardMessage(r: Round) {
  return JSON.stringify([
    r.mode,
    r.minutes,
    r.goal,
    r.phase,
    r.remain,
    r.seat,
    r.scores.map((s) => [s.seat, r.mode === 2 ? 0 : s.net, s.focus, +s.online]),
  ])
}
function packet(data: unknown) {
  if (typeof data !== 'string' || data.length > 2048) throw Error()
  const value = JSON.parse(data)
  if (!Array.isArray(value)) throw Error()
  return value
}
export function parseProgress(data: unknown) {
  const v = packet(data)
  if (
    (v.length !== 2 && (v.length !== 3 || v[2] !== 1)) ||
    !valid(v[0], -1e8, 1e8) ||
    !valid(v[1], 0, 180 * 60000)
  )
    throw Error()
  return { net: v[0], focus: v[1], ...(v[2] === 1 ? { final: true } : {}) }
}
export function parseBoard(data: unknown): Round {
  const v = packet(data)
  const [mode, minutes, goal, phase, remain, seat, rows] = v
  if (
    v.length !== 7 ||
    !valid(mode, 0, 2) ||
    !valid(minutes, 1, 180) ||
    !valid(goal, 1, 1000000) ||
    !valid(phase, 0, 2) ||
    !valid(remain, 0, minutes * 60000) ||
    !valid(seat, 1, 8) ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 8
  )
    throw Error()
  const seats = new Set<number>()
  const scores = rows.map((row) => {
    if (
      !Array.isArray(row) ||
      row.length !== 4 ||
      !valid(row[0], 1, 8) ||
      seats.has(row[0]) ||
      !valid(row[3], 0, 1)
    )
      throw Error()
    seats.add(row[0])
    const score = parseProgress(JSON.stringify([row[1], row[2]]))
    return { seat: row[0], ...score, online: !!row[3] }
  })
  if (!seats.has(seat) || !seats.has(1)) throw Error()
  return { mode, minutes, goal, phase, remain, seat, scores }
}
