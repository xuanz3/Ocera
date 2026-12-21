import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  W,
  H,
  MAX_Z,
  around,
  zoomAt,
  projected,
  depth,
  scales,
  simplify,
  withPlanet,
  randomPlanet,
  samplePlanet,
  minimum,
  placeAt,
  wrap,
} from '../src/geography.ts'
import { route, path } from '../src/navigation.ts'
import { project } from '../src/story.ts'
import { atlasOf } from '../src/studioModel.ts'
import { validateProject } from '../src/storage.ts'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' / ' + b)
test('Map projection preserves wraparound, tilt and zoom anchors across scales', () => {
  for (const [w, h] of [
    [1380, 860],
    [350, 790],
    [880, 380],
  ]) {
    for (const flat of [true, false]) {
      for (let z = 0; z <= MAX_Z; z += 0.5) {
        const view = { x: 799.99, y: H / 2, z, flat }
        const g = projected(view, w, h)
        const a = g.invert(w * 0.73, h * 0.53)
        const [x, y] = g.xy(...a)
        close(x, w * 0.73)
        close(y, h * 0.53)
        assert.ok(g.pitch >= 0 && g.pitch <= 1)
        if (flat || z <= 3) assert.equal(g.pitch, 0)
        if (!flat && z >= 12) assert.equal(g.pitch, 1)
        if (z >= 4) {
          const v = zoomAt(view, w, h, x, y, z + 1)
          const b = projected(v, w, h).invert(x, y)
          close(b[0], a[0])
          close(b[1], a[1])
        }
      }
    }
  }
  assert.deepEqual(scales.map(depth), [0, 1, 2, 3, 4, 5])
  close(around(1, W - 1), 801)
  close(wrap(-1), 799)
})
test('Legacy maps retain coordinates and blank worlds stay empty', () => {
  const p = project('银河', '归途')
  p.id = 'mist-demo'
  const atlas = atlasOf(p)
  assert.ok(withPlanet(p, atlas).paths.length > 20)
  assert.deepEqual(withPlanet(p, { ...atlas, base: 'previous' }).paths, [])
  const map = withPlanet(p, atlas)
  assert.deepEqual(withPlanet(p, { ...map, paths: [] }).paths, [])
  assert.deepEqual(placeAt({ x: 31, y: 62 }), [248, 291.40000000000003])
  for (const q of samplePlanet()) assert.ok(q.points.length >= minimum(q.type))
  assert.deepEqual(randomPlanet(7), randomPlanet(7))
  assert.notDeepEqual(randomPlanet(7), randomPlanet(45))
  assert.ok(validateProject({ ...p, atlas: map }))
  assert.throws(() => validateProject({ ...p, atlas: { ...map, planet: { name: 'bad', circumference: 0 } } }))
  assert.throws(() => validateProject({ ...p, atlas: { ...map, paths: [{ ...map.paths[0], rotation: 900 }] } }))
})
test('Stroke simplification retains turns and endpoints without mutating source points', () => {
  const points = [
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 2],
    [4, 3],
    [4, 6],
  ]
  assert.deepEqual(simplify(points, 0.2), [
    [1, 2],
    [4, 2],
    [4, 6],
  ])
  assert.equal(points.length, 6)
})
test('Page routes round-trip and exclude dialogs and retired modules', () => {
  for (const tab of ['map', 'person', 'place', 'relation', 'timeline', 'day', 'read', 'clue', 'lore']) {
    assert.deepEqual(route(path('world', tab), true), { mode: 'world', tab })
  }
  for (const tab of ['cloud', 'lang'])
    assert.deepEqual(route(path('account', tab), true), { mode: 'account', tab })
  for (const mode of ['shelf', 'stats', 'boards', 'write']) assert.equal(route(path(mode), true).mode, mode)
  for (const old of ['branches', 'orders', 'feed', 'store', 'post'])
    assert.equal(route('#/' + old, true).mode, 'write')
  assert.equal(route('#/world/unknown', true).tab, 'map')
  assert.equal(route('#/boards', false).mode, 'write')
})
