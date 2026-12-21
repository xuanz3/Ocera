// Synthetic frame clocks verify the spring independently from display hardware.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const media = new Map()
const frames = new Map()
let now = 0,
  id = 0
Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } })
globalThis.window = {
  matchMedia(query) {
    const entry = {
      matches: false,
      addEventListener(_, cb) {
        this.change = cb
      },
    }
    media.set(query, entry)
    return entry
  },
}
globalThis.document = { documentElement: { dataset: {}, style: { setProperty() {} } } }
globalThis.localStorage = {
  getItem() {
    return null
  },
  setItem() {},
}
globalThis.requestAnimationFrame = (fn) => {
  frames.set(++id, fn)
  return id
}
globalThis.cancelAnimationFrame = (n) => frames.delete(n)
function tick(dt) {
  now += dt
  const callbacks = [...frames.values()]
  frames.clear()
  callbacks.forEach((fn) => fn(now))
}
const { spring, setMotion, strength, caretDistance } = await import('../src/motion.ts')
test('The caret eases out in 45 to 70 ms and follows faster input more closely', () => {
  assert.equal(caretDistance(0, 0), 1)
  assert.equal(caretDistance(0, 22.5), 0.125)
  assert.ok(caretDistance(0, 44) > 0)
  assert.equal(caretDistance(0, 45), 0)
  assert.ok(caretDistance(400, 69) > 0)
  assert.equal(caretDistance(400, 70), 0)
  assert.ok(caretDistance(25, 24) < caretDistance(130, 24))
})

test('Motion reaches the same position at 60, 90, 120, 144 and 240 Hz', () => {
  const positions = []
  for (const hz of [60, 90, 120, 144, 240]) {
    const motion = spring(() => {})
    motion.to(1)
    let elapsed = 0
    const dt = 1000 / hz
    while (elapsed + dt < 100 - 1e-6) {
      tick(dt)
      elapsed += dt
    }
    tick(100 - elapsed)
    positions.push(motion.position)
    motion.stop()
  }
  assert.ok(positions[0] > 0.75 && positions[0] < 1)
  assert.ok(Math.max(...positions) - Math.min(...positions) < 1e-10)
  assert.equal(frames.size, 0)
})
test('Spring reversal preserves velocity and only the final target completes', () => {
  const done = [],
    motion = spring(() => {})
  motion.to(1, () => done.push(1))
  tick(30)
  const x = motion.position
  motion.to(0, () => done.push(0))
  tick(1)
  assert.ok(motion.position > x)
  for (let n = 0; n < 90; n++) tick(1000 / 120)
  assert.deepEqual(done, [0])
  assert.equal(motion.position, 0)
  assert.equal(frames.size, 0)
})
test('Background tabs skip old frames and reduced motion settles immediately', () => {
  const motion = spring(() => {})
  motion.to(1)
  tick(1000)
  assert.equal(motion.position, 1)
  setMotion({ reduce: true })
  motion.to(0)
  assert.equal(motion.position, 0)
  setMotion({ reduce: false, level: 0 })
  assert.equal(strength(), 0)
  setMotion({ level: 65 })
  const m = media.get('(prefers-reduced-motion: reduce)')
  m.matches = true
  m.change()
  motion.to(3)
  assert.equal(motion.position, 3)
  assert.equal(frames.size, 0)
})
