import test from 'node:test'
import assert from 'node:assert/strict'
import { canSeeEvent, viewpointFacts } from '../src/perspective.ts'
import { facts, ordered } from '../src/story.ts'

function fixture() {
  const c = (id, day, bookId = 'one') => ({
    id,
    bookId,
    title: id,
    day,
    modified: 1,
    text: '',
    outline: '',
    time: '',
    people: [],
    placeId: '',
    volume: '',
  })
  const [first, second, flashback, last, parallel, future, unknown] = [
    c('a', 10),
    c('b', 20),
    c('c', 4),
    c('d', 20),
    c('e', 20, 'two'),
    c('f', 24, 'two'),
    c('g', undefined, 'two'),
  ]
  const p = {
    id: 'fixture',
    name: '岸上',
    books: [
      { id: 'one', title: '渡口' },
      { id: 'two', title: '往事' },
    ],
    chapters: [first, second, flashback, last, parallel, future, unknown],
    people: ['lin', 'xu', 'shen'].map((id) => ({ id, name: id, bio: '', role: '' })),
    places: [],
    relations: [],
    events: [],
    clues: [],
    modified: 0,
  }
  const event = (id, chapter, changes = {}) => ({
    id,
    chapterId: chapter?.id ?? '',
    title: id,
    personId: 'lin',
    field: '钥匙',
    value: id,
    quote: '',
    ...changes,
  })
  return { p, event, first, second, flashback, last, parallel, future, unknown }
}
const reader = (chapter) => ({ personId: '', chapterId: chapter.id })
const hears = (chapter, personId = 'shen') => ({ personId, chapterId: chapter.id })
const shen = { personId: 'shen' }

test('The author view preserves event order for detached, trashed and undated events', () => {
  const { p, event, first, second, flashback, unknown } = fixture()
  p.events = [
    event('开', first),
    event('旧事', flashback, { reveals: [] }),
    event('独立', undefined, { time: 13 }),
    event('待核对', unknown, { field: '秘密' }),
  ]
  first.deleted = 1234
  for (const at of [first, second, flashback, undefined]) {
    for (const e of p.events)
      assert.equal(canSeeEvent(p, at, e, 'author'), ordered(p, at, e.chapterId, e.time) === true)
    assert.deepEqual(viewpointFacts(p, at, 'lin', 'author'), facts(p, at, 'lin'))
  }
})

test('Legacy events reveal facts in reading order even in flashbacks', () => {
  const { p, event, first, flashback, last, future } = fixture()
  const e = event('旧事', flashback)
  assert.equal(canSeeEvent(p, first, e, 'author'), true)
  assert.equal(canSeeEvent(p, first, e, 'reader'), false)
  assert.equal(canSeeEvent(p, flashback, e, 'reader'), true)
  assert.equal(canSeeEvent(p, last, e, 'reader'), true)
  assert.equal(canSeeEvent(p, last, e, shen), false)
  assert.equal(canSeeEvent(p, last, e, { personId: 'lin' }), false)
  assert.equal(canSeeEvent(p, future, e, 'reader'), false)
  assert.equal(canSeeEvent(p, undefined, e, 'reader'), false)
  assert.equal(canSeeEvent(p, last, event('独立', undefined, { time: 2 }), 'reader'), false)
})

test('Explicit reveal lists override defaults and empty lists restrict events to the author', () => {
  const { p, event, first, second, last, parallel, future } = fixture()
  const e = event('真相', first, { reveals: [] })
  assert.equal(canSeeEvent(p, last, e, 'author'), true)
  assert.equal(canSeeEvent(p, last, e, 'reader'), false)
  e.reveals.push(hears(second))
  assert.equal(canSeeEvent(p, last, e, 'reader'), false)
  assert.equal(canSeeEvent(p, last, e, shen), true)
  e.reveals.push(reader(last), reader(future))
  for (const at of [first, second, parallel]) assert.equal(canSeeEvent(p, at, e, 'reader'), false)
  for (const at of [last, future]) assert.equal(canSeeEvent(p, at, e, 'reader'), true)
  assert.equal(canSeeEvent(p, last, e, { personId: '' }), false)
})

test('Character knowledge follows reveal order and uncertain dates stay private across books', () => {
  const { p, event, first, second, flashback, last, parallel, future, unknown } = fixture()
  const e = event('线索', flashback, { reveals: [hears(last), hears(first, 'xu')] })
  assert.equal(canSeeEvent(p, second, e, shen), false)
  assert.equal(canSeeEvent(p, last, e, shen), true)
  assert.equal(canSeeEvent(p, flashback, e, shen), false)
  assert.equal(canSeeEvent(p, first, e, { personId: 'xu' }), true)
  assert.equal(canSeeEvent(p, parallel, e, shen), false)
  assert.equal(canSeeEvent(p, future, e, shen), true)
  assert.equal(canSeeEvent(p, unknown, e, shen), false)
  delete last.day
  assert.equal(canSeeEvent(p, future, e, shen), false)
  assert.equal(canSeeEvent(p, last, e, shen), true)
  e.reveals = [hears(flashback)]
  assert.equal(canSeeEvent(p, first, e, shen), true)
})

test('Hidden changes preserve earlier knowledge without leaking unknown fields', () => {
  const { p, event, first, second, last, unknown } = fixture()
  p.events = [
    event('铁钥匙', first, { reveals: [reader(first), hears(first)] }),
    event('铜钥匙', second, { reveals: [reader(last)] }),
    event('秘密', unknown, { field: '身世', reveals: [] }),
    event('其他人', second, { personId: 'xu' }),
  ]
  const before = structuredClone(p)
  const view = (at, who) => viewpointFacts(p, at, 'lin', who)
  assert.equal(view(second, 'author').result.get('钥匙').value, '铜钥匙')
  assert.deepEqual([...view(second, 'author').uncertain], ['身世'])
  assert.equal(view(second, 'reader').result.get('钥匙').value, '铁钥匙')
  assert.equal(view(last, 'reader').result.get('钥匙').value, '铜钥匙')
  assert.equal(view(last, shen).result.get('钥匙').value, '铁钥匙')
  for (const who of ['reader', shen, { personId: 'xu' }]) assert.equal(view(last, who).uncertain.size, 0)
  assert.equal(view(last, { personId: 'xu' }).result.size, 0)
  assert.deepEqual(p, before)
})

test('Changing reveal chapters immediately invalidates stale knowledge', () => {
  const { p, event, first, second, last } = fixture()
  const e = event('钥匙', first, { reveals: [reader(second), hears(second)] })
  const visible = (at, who = 'reader') => canSeeEvent(p, at, e, who)
  assert.equal(visible(first), false)
  p.chapters.splice(0, 2, second, first)
  assert.equal(visible(first), true)
  assert.equal(visible(last, shen), true)
  second.deleted = 123
  assert.equal(visible(last), false)
  assert.equal(visible(last, shen), false)
  delete second.deleted
  assert.equal(visible(last), true)
  p.people.pop()
  assert.equal(visible(last, shen), false)
  p.chapters.shift()
  assert.equal(visible(last), false)
  assert.equal(visible(second), false)
})
