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

test('作者完全沿用原有事件顺序和状态推演，包括独立、回收站和时间未定的事件', () => {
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

test('旧记录只让本书读者自叙述章获知；倒叙不因较早的故事时间而剧透', () => {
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

test('空列表仅作者；显式名单取代默认，允许读者在每本书不同章节获知', () => {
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

test('人物用获知章的世界时间，叙述章与获知章独立；同书同日用章序，跨书未定时保密', () => {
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

test('隐藏更改不覆盖旧认知；隐藏的跨书未知字段不会通过待核对提示泄露', () => {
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

test('重排、移除知情者、回收或永久删除揭示章时立即失效，恢复后重新按章节判断', () => {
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
