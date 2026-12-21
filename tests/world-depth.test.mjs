import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chapter, project, fork, ordered, facts, withoutReveals } from '../src/story.ts'
import { syncPacket, syncProject } from '../src/syncData.ts'
import { pack, unpack, validateProject } from '../src/storage.ts'
import { canSeeEvent } from '../src/perspective.ts'
import { replayBook, replayFrame } from '../src/replayModel.ts'

function world() {
  const p = project('雾港群岛', '第五日')
  const b = p.books[0].id
  p.chapters.push(chapter(b, '离港'), chapter(b, '归来'))
  p.people.push({
    id: 'actor',
    name: '舟',
    role: '主角',
    bio: '',
    profile: [{ group: '私设', label: '方向', value: '东南' }],
  })
  const [first, , last] = p.chapters
  p.events.push({
    id: 'secret',
    title: '密信',
    field: '目的地',
    value: '海岛',
    personId: 'actor',
    quote: '',
    chapterId: first.id,
    reveals: [
      { personId: '', chapterId: last.id },
      { personId: 'actor', chapterId: last.id },
    ],
  })
  return p
}
test('Backups and deltas preserve profiles and reveal chapters with legacy compatibility', async () => {
  const p = world()
  const portable = await unpack(await pack(p))
  assert.deepEqual(portable.people, p.people)
  assert.deepEqual(portable.events, p.events)
  const next = structuredClone(p)
  next.people[0].profile[0].value = '北'
  next.events[0].reveals = []
  const base = syncProject(syncPacket(p, 1), 'copy', 1)
  const synced = syncProject(syncPacket(next, 2, p), 'copy', 2, base)
  assert.deepEqual(synced.events, next.events)
  assert.deepEqual(synced.people, next.people)
  delete p.people[0].profile
  delete p.events[0].reveals
  assert.doesNotThrow(() => validateProject(p))
  assert.equal(canSeeEvent(p, p.chapters[0], p.events[0], 'reader'), true)
})
test('Knowledge records reject missing references and duplicate rules', () => {
  for (const patch of [
    (p) => (p.events[0].reveals[0].chapterId = 'removed'),
    (p) => (p.events[0].reveals[0].personId = 'missing'),
    (p) => p.events[0].reveals.push(p.events[0].reveals[0]),
    (p) => (p.people[0].profile[0].value = []),
    (p) => (p.people[0].profile[0].label = ' '),
    (p) => p.people[0].profile.push(p.people[0].profile[0]),
  ]) {
    const p = world()
    patch(p)
    assert.throws(() => validateProject(p))
  }
})
test('Branches exclude future reveals and isolate profile edits from the original', () => {
  const p = world(),
    [first, middle, last] = p.chapters
  const alt = validateProject(fork(p, middle, '岔路'))
  assert.deepEqual(alt.events[0].reveals, [])
  assert.equal(canSeeEvent(alt, middle, alt.events[0], 'reader'), false)
  assert.equal(canSeeEvent(p, last, p.events[0], 'reader'), true)
  assert.equal(canSeeEvent(p, first, p.events[0], 'reader'), false)
  alt.people[0].profile[0].value = '西'
  assert.equal(p.people[0].profile[0].value, '东南')
  assert.deepEqual(withoutReveals(p.events[0], new Set([last.id])).reveals, [])
})
test('Changes to reveal chapters recompute knowledge without leaking earlier facts', () => {
  const p = world(),
    [first, middle, last] = p.chapters
  const known = () => replayFrame(replayBook(p, middle.bookId, middle), 1, 'reader', true)
  assert.equal(known().events.length, 0)
  assert.equal(ordered(p, middle, last.id), false)
  p.chapters.splice(1, 2, last, middle)
  assert.equal(ordered(p, middle, last.id), true)
  assert.equal(facts(p, { ...middle }, 'actor').result.get('目的地').value, '海岛')
  assert.equal(canSeeEvent(p, middle, p.events[0], 'reader'), true)
  last.deleted = 1
  assert.equal(canSeeEvent(p, middle, p.events[0], 'reader'), false)
  delete last.deleted
  assert.equal(canSeeEvent(p, middle, p.events[0], 'reader'), true)
  assert.equal(ordered(p, first, middle.id), false)
})
