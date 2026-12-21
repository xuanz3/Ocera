import test from 'node:test'
import assert from 'node:assert/strict'
import { differences, restoreHunk } from '../src/historyDiff.ts'
import { pack, unpack } from '../src/storage.ts'
import { syncPacket, syncProject } from '../src/syncData.ts'
const chapter = {
  id: 'c',
  bookId: 'b',
  text: '原稿',
  title: '登船',
  time: '',
  volume: '',
  outline: '',
  people: [],
  placeId: '',
  modified: 1,
}
const p = {
  id: 'x',
  name: '海',
  modified: 1,
  books: [
    {
      id: 'b',
      title: '旅程',
      notes: '细节',
      synopsis: '概要',
      volumeNotes: { 上卷: '天气' },
      terms: [{ name: '爱丽丝', kind: '人名', description: '乘客' }],
    },
  ],
  chapters: [chapter],
  events: [],
  relations: [],
  people: [],
  places: [],
  clues: [],
}

test('Restoring a sentence or paragraph preserves unrelated changes and emoji', () => {
  const old = '雾🌊散了，海面上有一艘旧船。\n海岸\n第三行\n'
  const text = '雾🌑散了，海面上有一艘新船。\n海岸\n第三段\n'
  const hunks = differences(old, text)
  assert.equal(hunks.length, 3)
  assert.equal(restoreHunk(text, hunks[0]), text.replace('🌑', '🌊'))
  assert.equal(restoreHunk(text, hunks[1]), text.replace('新', '旧'))
  assert.throws(() => restoreHunk(old, hunks[0]))
})
test('Diffs reconstruct empty, reordered, repeated and long passages', () => {
  const samples = [
    '',
    '\n',
    '\n\n',
    '甲\n乙\n甲',
    '☀️🌲\n🌈\n',
    '乙\n甲\n乙\n',
    '海'.repeat(100000),
    '月\n'.repeat(5000),
    Array.from({ length: 1100 }, (_, i) => i + '\n').join(''),
  ]
  for (const old of samples)
    for (const next of samples) {
      assert.equal(differences(old, next).reverse().reduce(restoreHunk, next), old)
    }
})
test('Book extensions round-trip and invalid volumes, fields and term types are rejected', async () => {
  assert.deepEqual(await unpack(await pack(p)), p)
  for (const fields of [
    { volumeNotes: JSON.parse('{"__proto__":"x"}') },
    { volumeNotes: { id: 123 } },
    { terms: [{ name: 'A', kind: 'B', description: 1 }] },
    { notes: [] },
    { unknown: 'X' },
  ]) {
    await assert.rejects(pack({ ...p, books: [{ ...p.books[0], ...fields }] }))
  }
})
test('Deltas update the target project only and reject stale, unloaded or private data', () => {
  const copy = syncProject(syncPacket(p, 1), 'local', 1)
  const update = syncPacket({ ...p, books: [{ ...p.books[0], notes: '调整' }] }, 2, p)
  assert.deepEqual(update.chapters, ['c'])
  const result = syncProject(update, 'local', 2, copy)
  assert.equal(result.id, 'local')
  assert.equal(result.books[0].notes, '调整')
  assert.equal(result.chapters[0], copy.chapters[0])
  assert.throws(() => syncProject(update, 'local', 3, copy))
  assert.throws(() => syncProject({ ...update, chapters: ['no'] }, 'local', 2, copy))
  assert.throws(() => syncProject({ ...update, changes: { private: true } }, 'local', 2, copy))
  assert.throws(() => syncPacket({ ...p, private: true }, 2, p))
  assert.throws(() => syncPacket({ ...p, chapters: [{ ...chapter, deferred: {} }] }, 1))
})
