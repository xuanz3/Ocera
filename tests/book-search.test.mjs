import test from 'node:test'
import assert from 'node:assert/strict'
import {
  searchSession,
  allHits,
  hitCount,
  selected,
  selectedCount,
  toggleChoice,
  applyHits,
  chapterChanges,
} from '../src/bookSearchModel.ts'
import { bookSearchClient } from '../src/bookSearchClient.ts'

const chapters = [
  { id: 'first', bookId: 'novel', text: '起🌊 林雾 林雾，林雾\n林雾。' },
  { id: 'second', bookId: 'novel', text: '林雾林雾' },
]
const options = (query, extra = {}) => ({ query, wholeWord: false, caseSensitive: true, ...extra })
async function session(rows = chapters) {
  const run = searchSession()
  await run({ kind: 'load', chapters: rows })
  return run
}
async function query(run, word, extra, ticket = 1) {
  const msg = await run({ kind: 'search', ticket, options: options(word, extra) })
  assert.equal(msg.kind, 'results')
  return msg.hits
}

test('Repeated names use UTF-16 offsets and replacements honor the selected occurrence', async () => {
  const run = await session()
  const [a, b] = await query(run, '林雾')
  assert.deepEqual([...a.ranges], [4, 6, 7, 9, 10, 12, 13, 15])
  assert.deepEqual([...b.ranges], [0, 2, 2, 4])
  let selection = toggleChoice(allHits(false), a, 1)
  assert.equal(selectedCount(selection, a), 1)
  assert.equal(selected(selection, a.id, 1), true)
  assert.equal(selectedCount(selection, b), 0)
  const result = await run({ kind: 'replace', ticket: 1, target: '林雾$&', selection })
  assert.equal(result.kind, 'changes')
  assert.deepEqual([...result.changes], [['first', '起🌊 林雾 林雾$&，林雾\n林雾。']])
  selection = toggleChoice(selection, a)
  assert.equal(selectedCount(selection, a), 4)
  selection = toggleChoice(selection, a)
  assert.equal(selectedCount(selection, a), 0)
  selection = toggleChoice(selection, b)
  assert.equal(selectedCount(selection, b), 2)
  assert.equal(applyHits(chapters[1].text, b, selection, ''), '')
})

test('Word boundaries, case, Chinese punctuation and literal symbols remain distinct', async () => {
  const literal = '.*+?^{}$()|[]\\'
  const run = await session([
    { id: 'word', text: 'Cat cat 猫，cat! bobcat cats _cat cat1 CAT。' + literal + ' ' + literal },
  ])
  const count = async (word, extra) => hitCount((await query(run, word, extra))[0])
  assert.equal(await count('cat'), 6)
  assert.equal(await count('cat', { wholeWord: true }), 2)
  assert.equal(await count('cat', { caseSensitive: false, wholeWord: true }), 4)
  assert.equal(await count('猫', { wholeWord: true }), 1)
  assert.equal(await count(literal), 2)
  assert.deepEqual(await query(run, ''), [])
  const overlap = await session([{ id: 'a', text: 'za a a' }])
  assert.deepEqual([...(await query(overlap, 'a a', { wholeWord: true }))[0].ranges], [3, 6])
})

test('Chapter and occurrence selection can be combined and reversed independently', async () => {
  const run = await session()
  const [a, b] = await query(run, '林雾')
  const all = allHits()
  const choice = toggleChoice(toggleChoice(all, a, 1), b)
  assert.equal(selectedCount(all, a), 4)
  assert.equal(selectedCount(choice, a), 3)
  assert.equal(selectedCount(choice, b), 0)
  const update = await run({ kind: 'replace', ticket: 1, selection: choice, target: '' })
  assert.deepEqual([...update.changes], [['first', '起🌊  林雾，\n。']])
  assert.equal(selectedCount(toggleChoice(choice, a, 1), a), 4)
})

test('Stale, trashed, foreign, unloaded and modified chapters cannot be overwritten', async () => {
  const run = await session()
  await query(run, '林雾')
  await query(run, '起', {}, 2)
  const outdated = await run({ kind: 'replace', ticket: 1, selection: allHits(), target: '错' })
  assert.equal(outdated.kind, 'error')
  const valid = await run({ kind: 'replace', ticket: 2, selection: allHits(), target: '好' })
  const p = { chapters }
  assert.throws(() => chapterChanges(p, { ...p }, 'novel', valid.changes), /更新/)
  assert.throws(() => chapterChanges(p, p, 'other', valid.changes), /更新/)
  assert.throws(() => chapterChanges(p, p, 'novel', new Map([['missing', '']])), /更新/)
  for (const bad of [{ deferred: {} }, { deleted: 1 }]) {
    const a = { chapters: [{ ...chapters[0], ...bad }] }
    assert.throws(() => chapterChanges(a, a, 'novel', valid.changes), /更新/)
  }
  const next = chapterChanges(p, p, 'novel', valid.changes)
  assert.equal(next.chapters[1], chapters[1])
  assert.ok(next.chapters[0].text.startsWith('好'))
  assert.ok(p.chapters[0].text.startsWith('起'))
  assert.throws(
    () => applyHits('甲乙丙', { id: 'x', ranges: Uint32Array.from([0, 2, 1, 3]) }, allHits(), '删'),
    /更新/,
  )
})

test('Worker-free search returns only the latest result and stops after disposal', async () => {
  const client = bookSearchClient(chapters)
  const one = client.run({ kind: 'search', ticket: 1, options: options('林雾') })
  const two = client.run({ kind: 'search', ticket: 2, options: options('起') })
  assert.equal(await one, undefined)
  const result = await two
  assert.equal(result.ticket, 2)
  assert.deepEqual([...result.hits[0].ranges], [0, 1])
  const update = await client.run({ kind: 'replace', ticket: 2, selection: allHits(), target: '始' })
  assert.equal(update.changes.get('first'), '始🌊 林雾 林雾，林雾\n林雾。')
  client.close()
  assert.equal(await client.run({ kind: 'search', ticket: 3, options: options('起') }), undefined)
})

test('A million-character search stores exclusions without copying every snippet', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i), text: '甲乙'.repeat(50000) }))
  const run = await session(rows)
  const result = await query(run, '甲')
  assert.equal(
    result.reduce((n, row) => n + hitCount(row), 0),
    500000,
  )
  const choice = toggleChoice(allHits(), result[9], 49999)
  assert.equal(choice.chapters.size, 1)
  const { changes } = await run({ kind: 'replace', ticket: 1, target: '丙', selection: choice })
  assert.equal(changes.size, 10)
  assert.equal(changes.get('9'), '丙乙'.repeat(49999) + '甲乙')
})
