import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileGroups, profileTotal, visibleProfile, putProfile } from '../src/profileModel.ts'

const entry = { group: '家庭与社会', label: '家族起源', value: '暮港' }
const custom = { group: '航海日志', label: '第一次出海', value: '冬至' }

test('Nine profile templates cover 300 unique fields across three detail levels', () => {
  assert.equal(profileGroups.length, 9)
  assert.ok(profileTotal >= 300)
  for (const g of profileGroups) {
    assert.deepEqual(g.标准.slice(0, g.快速.length), g.快速)
    assert.deepEqual(g.完整.slice(0, g.标准.length), g.标准)
    assert.equal(new Set(g.完整).size, g.完整.length)
    assert.ok(!g.完整.some((k) => ['姓名', '头像', '身份', '别名', '简介', ''].includes(k)))
  }
})
test('Quick profiles hide advanced fields while search spans levels', () => {
  const rows = [entry, custom]
  const list = (mode, q) => visibleProfile(rows, mode, q).flatMap((g) => g.items)
  assert.ok(!list('快速').some((i) => i.label === entry.label))
  assert.deepEqual(list('快速', '暮港'), [entry])
  assert.deepEqual(list('快速', '冬至'), [custom])
  assert.deepEqual(list('标准', '家族起源'), [entry])
  assert.deepEqual(list('已填'), rows)
  assert.deepEqual(list('已填', '称号'), [])
  assert.deepEqual(list('完整', '航海日志'), [custom])
})
test('Field edits respect groups and leave the input array intact', () => {
  const other = { ...entry, group: '第二家族' }
  const original = [entry, other]
  const next = putProfile(original, { ...entry, value: '深海' })
  assert.equal(next[0].value, '深海')
  assert.equal(original[0].value, '暮港')
  assert.deepEqual(putProfile(next, { ...entry, value: '   ' }), [other])
  assert.deepEqual(putProfile(original, custom), [entry, other, custom])
})
