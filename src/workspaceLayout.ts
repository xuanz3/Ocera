export type Shape = { x: number; y: number; w: number; h: number; right?: boolean; bottom?: boolean }
export type WindowName = 'chapter' | 'note'
export type Desk = { mode: 'split' | 'float' | ''; other: string; note: boolean; tabs: string[]; ratio: number }
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const valid = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback)
export function safeDesk(data: Partial<Desk>): Desk {
  return {
    mode: data.mode === 'split' || data.mode === 'float' ? data.mode : '',
    other: typeof data.other === 'string' ? data.other : '',
    note: data.note === true,
    tabs: Array.isArray(data.tabs) ? [...new Set(data.tabs.filter((t) => typeof t === 'string'))] : [],
    ratio: clamp(valid(data.ratio, 45), 32, 58),
  }
}
export const layoutKey = (pid: string, bid: string, id: string) => 'window4:' + JSON.stringify([pid, bid, id])
export function defaultShape(id: WindowName, viewport: Shape): Shape {
  const note = id === 'note'
  const w = note ? 310 : 490,
    h = note ? 286 : 500
  return {
    x: Math.max(6, viewport.w - w - (note ? 80 : 70)),
    y: Math.max(6, Math.min(note ? 164 : 114, viewport.h - h - 12)),
    w,
    h,
  }
}
// Stored positions are local to the visible viewport. Preserve the requested dimensions
// when a keyboard or smaller screen temporarily limits the displayed rectangle.
export function preferred(raw: Partial<Shape>, fallback: Shape): Shape {
  return {
    x: Math.max(6, valid(raw.x, fallback.x)),
    y: Math.max(6, valid(raw.y, fallback.y)),
    w: Math.max(288, valid(raw.w, fallback.w)),
    h: Math.max(174, valid(raw.h, fallback.h)),
    right: raw.right === true,
    bottom: raw.bottom === true,
  }
}
export function fit(rect: Shape, viewport: Shape): Shape {
  const w = Math.min(rect.w, Math.max(1, viewport.w - 12))
  const h = Math.min(rect.h, Math.max(1, viewport.h - 12))
  const right = viewport.w - w - 6,
    bottom = viewport.h - h - 6
  return {
    x: viewport.x + (rect.right ? right : clamp(rect.x, 6, right)),
    y: viewport.y + (rect.bottom ? bottom : clamp(rect.y, 6, bottom)),
    w,
    h,
  }
}
// Empty edge means move. Resizing keeps the opposite edge fixed.
export function alter(rect: Shape, viewport: Shape, edge: string, dx: number, dy: number, snap = 14): Shape {
  const view = fit(rect, viewport)
  let x = view.x - viewport.x,
    y = view.y - viewport.y
  let w = view.w,
    h = view.h
  const maxX = viewport.w - 6,
    maxY = viewport.h - 6
  const out = { ...rect }
  if (!edge) {
    if (dx) {
      x = clamp(x + dx, 6, maxX - w)
      out.right = maxX - x - w <= snap && maxX - w > 6
      out.x = out.right ? maxX - w : x <= 6 + snap ? 6 : x
    }
    if (dy) {
      y = clamp(y + dy, 6, maxY - h)
      out.bottom = maxY - y - h <= snap && maxY - h > 6
      out.y = out.bottom ? maxY - h : y <= 6 + snap ? 6 : y
    }
    return out
  }
  if (dx && /[we]/.test(edge)) {
    if (edge.includes('w')) {
      const right = x + w
      x = clamp(x + dx, 6, right - 288)
      if (x < 6 + snap) x = 6
      w = right - x
    } else {
      w = clamp(w + dx, Math.min(288, maxX - x), maxX - x)
      if (x + w >= maxX - snap) w = maxX - x
    }
    Object.assign(out, { x, w: Math.max(288, w), right: x + w >= maxX - 0.5 })
  }
  if (dy && /[ns]/.test(edge)) {
    if (edge.includes('n')) {
      const bottom = y + h
      y = clamp(y + dy, 6, bottom - 174)
      if (y < 6 + snap) y = 6
      h = bottom - y
    } else {
      h = clamp(h + dy, Math.min(174, maxY - y), maxY - y)
      if (y + h >= maxY - snap) h = maxY - y
    }
    Object.assign(out, { y, h: Math.max(174, h), bottom: y + h >= maxY - 0.5 })
  }
  return out
}
