import assert from 'node:assert/strict'
import test from 'node:test'
import { alter, fit, defaultShape, preferred, safeDesk, layoutKey } from '../src/workspaceLayout.ts'

const wide = { x: 0, y: 0, w: 1440, h: 900 },
  small = { x: 18, y: 76, w: 300, h: 128 }
test('Temporary viewport reductions preserve preferred sizes and snapped edges', () => {
  const original = defaultShape('chapter', wide)
  const pinned = alter(original, wide, '', 900, 1000)
  assert.deepEqual(fit(pinned, small), { x: 24, y: 82, w: 288, h: 116 })
  assert.deepEqual(fit(pinned, wide), { x: 944, y: 394, w: 490, h: 500 })
  const expanded = { ...wide, w: 1920, h: 1080 }
  assert.deepEqual(fit(pinned, expanded), { x: 1424, y: 574, w: 490, h: 500 })
  const unstuck = alter(pinned, wide, '', -12, 0, 0)
  assert.equal(unstuck.right, false)
  assert.equal(unstuck.bottom, true)
})
test('Resizing anchors the opposite edge and keeps all eight handles visible', () => {
  const a = { x: 400, y: 200, w: 500, h: 400 }
  const b = alter(a, wide, 'nw', 60, -70)
  assert.deepEqual(fit(b, wide), { x: 460, y: 130, w: 440, h: 470 })
  for (const edge of ['n', 's', 'e', 'w', 'se', 'sw', 'ne', 'nw', '']) {
    for (const viewport of [small, wide]) {
      for (const dx of [-10000, 0, 10000])
        for (const dy of [-10000, 0, 10000]) {
          const r = fit(alter(a, viewport, edge, dx, dy), viewport)
          assert.ok(r.w > 0 && r.h > 0 && r.x >= viewport.x + 5.99 && r.y >= viewport.y + 5.99)
          assert.ok(r.x + r.w <= viewport.x + viewport.w - 5.99 && r.y + r.h <= viewport.y + viewport.h - 5.99)
        }
    }
  }
})
test('Window preferences migrate safely and remain independent across books', () => {
  const old = { x: 90, y: 212, w: 393, h: 280 }
  assert.deepEqual(fit(preferred(old, defaultShape('note', wide)), wide), old)
  const broken = preferred({ ...old, x: NaN, y: Infinity, w: -3 }, defaultShape('note', wide))
  assert.ok(broken.w >= 288 && Number.isFinite(broken.x) && Number.isFinite(broken.y))
  assert.notEqual(layoutKey('a:b', 'c', 'note'), layoutKey('a', 'b:c', 'note'))
  assert.deepEqual(safeDesk({ ratio: 97, tabs: ['a', 'a', null, 'b'], mode: 'bad', note: 'false' }), {
    mode: '',
    other: '',
    note: false,
    tabs: ['a', 'b'],
    ratio: 58,
  })
})
