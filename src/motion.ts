import { useSyncExternalStore } from 'react'

export const defaultMotion = {
  level: 65,
  reduce: false,
  smooth: true,
  appear: false,
  focus: false,
  typewriter: false,
  magnet: true,
  fade: true,
  floating: true,
  pairs: true,
  suggestions: false,
  autoIndent: false,
  tabStyle: 'wide' as 'wide' | 'spaces' | 'tab',
  fadeDepth: 48,
  haptic: false,
  shortcut: '， 。 “ ” 选词 ？ ！ …… —— 缩进',
}
export type Motion = typeof defaultMotion
const storage = 'ocera:motion:2'
const prefers = window.matchMedia('(prefers-reduced-motion: reduce)')
const contrast = window.matchMedia('(forced-colors: active)')
const changes = new Set<() => void>()
let value = { ...defaultMotion }
try {
  const legacy = JSON.parse(localStorage.getItem('ocera:motion:1') || '{}')
  const saved = JSON.parse(localStorage.getItem(storage) || 'null') ?? { ...legacy, autoIndent: false }
  for (const k of Object.keys(value) as (keyof Motion)[])
    if (typeof saved[k] === typeof value[k]) Object.assign(value, { [k]: saved[k] })
} catch {
  /* Keep the defaults if a browser blocks local storage. */
}
export const systemReduce = () =>
  prefers.matches || contrast.matches || document.documentElement.dataset.lite === 'true'
export const strength = () => (systemReduce() || value.reduce ? 0 : Math.max(0, Math.min(1, value.level / 100)))
export const getMotion = () => value
export function subscribeMotion(fn: () => void) {
  changes.add(fn)
  return () => {
    changes.delete(fn)
  }
}
export function useMotion() {
  return useSyncExternalStore(subscribeMotion, getMotion)
}
export const curves = {
  ease: 'cubic-bezier(.2,.76,.2,1)',
  exit: 'cubic-bezier(.4,0,.88,.6)',
  press: 'cubic-bezier(.22,.84,.3,1.14)',
}
function sync() {
  const root = document.documentElement
  const level = strength()
  root.dataset.motion = level ? 'full' : 'reduced'
  if (!level) document.getAnimations?.().forEach((animation) => animation.cancel())
  root.style.setProperty('--motion', String(level))
  root.style.setProperty('--ease', curves.ease)
  root.style.setProperty('--release', curves.press)
  root.style.setProperty('--fast', level ? 90 + level * 60 + 'ms' : '0ms')
  root.style.setProperty('--flow', level ? 155 + level * 95 + 'ms' : '0ms')
  root.style.setProperty('--quiet', String(1 - Math.min(85, Math.max(0, value.fadeDepth)) / 100))
  value = { ...value }
  changes.forEach((fn) => fn())
}
export function setMotion(next: Partial<Motion>) {
  value = { ...value, ...next }
  try {
    localStorage.setItem(storage, JSON.stringify(value))
  } catch {}
  sync()
}
prefers.addEventListener('change', sync)
contrast.addEventListener('change', sync)
sync()

// Closed-form under-damped oscillator. Velocity survives an interruption.
// Units are seconds, not frame counts. Avoid running an idle frame loop.
export function spring(draw: (x: number) => void, initial = 0, frequency = 28, damping = 0.88) {
  let x = initial,
    v = 0,
    target = x,
    last = 0,
    frame = 0,
    onRest: (() => void) | undefined
  function tick(now: number) {
    frame = 0
    const dt = Math.max(0.0001, (now - last) / 1000)
    last = now
    const rate = frequency * damping,
      hz = frequency * Math.sqrt(1 - damping * damping)
    const offset = x - target
    const scale = Math.exp(-rate * dt),
      cos = Math.cos(hz * dt),
      sin = Math.sin(hz * dt)
    x = target + scale * (offset * cos + ((v + rate * offset) * sin) / hz)
    v = scale * (v * cos - ((rate * v + frequency * frequency * offset) * sin) / hz)
    if (!strength() || dt > 0.2 || (Math.abs(x - target) < 0.001 && Math.abs(v) < 0.05)) {
      v = 0
      x = target
      draw(x)
      const end = onRest
      onRest = undefined
      end?.()
    } else {
      draw(x)
      frame = requestAnimationFrame(tick)
    }
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    v = 0
    onRest = undefined
  }
  function jump(next: number) {
    stop()
    x = target = next
    draw(x)
  }
  function to(next: number, done?: () => void, velocity?: number) {
    if (!strength() || (Math.abs(next - x) < 0.0001 && !v)) {
      jump(next)
      done?.()
      return
    }
    target = next
    onRest = done
    if (velocity !== undefined) v = velocity
    if (!frame) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  return {
    to,
    stop,
    jump,
    get position() {
      return x
    },
    get active() {
      return !!frame
    },
  }
}

export function feedback() {
  if (value.haptic && strength() && navigator.userActivation?.isActive && navigator.vibrate)
    navigator.vibrate(6)
}

// Remaining distance for a cubic ease-out. Use elapsed time since input so
// the wait for the first available display frame is part of the 45–70 ms.
export function caretDistance(keyInterval: number, elapsed: number) {
  const duration = Math.min(70, Math.max(45, 42 + keyInterval * 0.14))
  return (1 - Math.max(0, Math.min(1, elapsed / duration))) ** 3
}
