import test from 'node:test'
import assert from 'node:assert/strict'
import { replayBook, replayFrame } from '../src/replayModel.ts'
import { sample } from './replay-data.mjs'
test('Replay cutoffs follow reading order and exclude deleted, detached and unrelated events', () => {
  const { p, at } = sample(),
    initial = structuredClone(p)
  const book = replayBook(p, 'a', at)
  assert.equal(book.cutoff, 1)
  for (const who of ['author', 'reader', { personId: 'w' }]) {
    assert.doesNotMatch(JSON.stringify(replayFrame(book, 1, who)), /未来|已删|无来源|外传|卧底/)
  }
  assert.deepEqual(p, initial)
  assert.equal(replayBook(p, 'b', at).cutoff, -1)
  assert.equal(replayBook(p, 'empty', at).chapters.length, 0)
  assert.deepEqual(replayFrame(book, -1, 'reader').events, [])
})
test('Previous facts are perspective-specific and hidden quotes remain private', () => {
  const { p, at } = sample()
  const book = replayBook(p, 'a', at)
  const reader = replayFrame(book, 1, 'reader')
  assert.doesNotMatch(JSON.stringify(reader), /隐瞒|隐藏|侦探|作者机密|秘密字段|真相|内部引句|见证人/)
  assert.equal(reader.facts[0].after, '水手')
  const witness = replayFrame(book, 1, { personId: 'w' })
  assert.equal(witness.events[0].title, '隐藏情节')
  assert.equal(witness.facts[0].before, '水手')
  assert.equal(witness.facts[0].after, '侦探')
  assert.doesNotMatch(JSON.stringify(witness), /作者机密|秘密字段|内部引句/)
  const later = replayFrame(book, 2, 'reader')
  assert.equal(later.facts[0].before, '水手')
  assert.equal(later.facts[0].after, '侦探')
  assert.equal(later.events[0].source, 1)
  assert.deepEqual(replayFrame(book, 2, 'author').events[0].newlyKnown, ['读者'])
})
test('Flashbacks cannot reveal character knowledge ahead of chapter order', () => {
  const { p, at } = sample()
  p.events[1].reveals = [{ personId: 'w', chapterId: 'c3' }]
  const frame = replayFrame(replayBook(p, 'a', at), 1, { personId: 'w' })
  assert.equal(frame.events.length, 0)
  assert.equal(frame.facts[0].after, '水手')
})
test('Replaying 10000 chapters requires no manuscript reads or project mutations', () => {
  const { p } = sample()
  p.chapters = Array.from({ length: 10000 }, (_, i) => ({
    id: 'c' + i,
    bookId: 'a',
    title: '',
    people: [],
    get text() {
      throw Error('Replay must skip unloaded text')
    },
  }))
  p.events = []
  const book = replayBook(p, 'a', p.chapters.at(-1))
  assert.equal(book.cutoff, 9999)
  assert.deepEqual(replayFrame(book, 9999, 'author').events, [])
})
