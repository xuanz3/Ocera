import test from 'node:test'
import assert from 'node:assert/strict'
import { openHub } from '../hub.mjs'
import { project } from '../src/story.ts'
import { freezeWorld, advance, catchUp, examine, isolateBook } from '../src/studioModel.ts'
import { validateProject } from '../src/storage.ts'
function fixture(quota) {
  const db = openHub(':memory:', { quota })
  const register = (name) => db.call('', { action: 'register', name })
  const [one, two, three] = ['作者', '访客', '审核'].map(register)
  const use =
    (u) =>
    (action, p = {}) =>
      db.call(u.token, { action, ...p })
  return { a: use(one), b: use(two), c: use(three), one, two, three, db }
}
test('Invitations, private data, account isolation, revision conflicts, withdrawals and quotas', () => {
  const { a, b, db } = fixture(3000),
    p = project('世界', '作品'),
    id = p.id
  assert.throws(() => db.call('bad', { action: 'index' }))
  assert.equal(a('push', { id, project: p, base: 0 }).rev, 1)
  assert.equal(b('index').files.length, 0)
  assert.throws(() => b('pull', { id }))
  assert.throws(() => a('push', { id, project: p, base: 0 }))
  assert.throws(() => a('push', { id, project: { ...p, private: true }, base: 1 }))
  assert.throws(() => a('push', { id, project: { ...p, name: 'a'.repeat(4000) }, base: 1 }))
  assert.deepEqual(a('pull', { id }).project, p)
  a('revoke', { id })
  assert.throws(() => a('pull', { id }))
  assert.throws(() => a('push', { id, project: p, base: 2 }))
  assert.equal(a('index').files[0].bytes, 0)
  db.close()
})
test('The account API rejects retired community and commerce actions', () => {
  const { a, db } = fixture()
  assert.deepEqual(Object.keys(a('state')), ['me'])
  assert.deepEqual(Object.keys(a('state').me).sort(), ['id', 'name'])
  assert.equal(a('profile', { name: '雾港作者' }).me.name, '雾港作者')
  for (const action of [
    'publish',
    'request',
    'follow',
    'step',
    'comment',
    'role',
    'report',
    'membership',
    'submit',
    'star',
    'review',
  ])
    assert.throws(() => a(action))
  db.close()
})
test('Simulation respects locks, snapshots, offline catch-up and future abilities', () => {
  const p = project('世界', '作品'),
    at = p.chapters[0]
  at.text = '林雾使用「大潮」。'
  at.people = ['a']
  at.day = 3
  p.people.push({ id: 'a', name: '林雾', role: '甲', bio: '秘密' })
  p.chapters.push({ ...at, id: 'ch8', day: 8 })
  p.events.push({
    id: 'e',
    chapterId: 'ch8',
    personId: 'a',
    title: '未来',
    field: '技能',
    value: '大潮',
    quote: '',
  })
  const initial = structuredClone(p)
  const s = freezeWorld(p, at, 108)
  assert.ok(!JSON.stringify(s).includes('大潮'))
  assert.ok(examine(p, at).some((r) => r.title.includes('技能待核对')))
  assert.equal(catchUp(s, 1000000), s)
  const t = advance({ ...s, locks: ['天气', '情绪'] }, 720)
  assert.equal(t.clock, 176)
  assert.equal(t.weather, s.weather)
  assert.deepEqual(t.people, s.people)
  assert.deepEqual(initial, p)
  const other = project('世界', '书二')
  p.books.push(...other.books)
  p.chapters.push(...other.chapters)
  assert.ok(validateProject(isolateBook(p, at.bookId, true)).private)
  assert.ok(!JSON.stringify(validateProject(isolateBook(p, at.bookId, false))).includes('大潮'))
})

test('Separating a book excludes linked records from private works', () => {
  const p = project('设定', '第一部'),
    at = p.chapters[0]
  const other = project('别处', '第二部')
  p.books.push(...other.books)
  p.chapters.push(...other.chapters)
  p.people.push({
    id: 'u',
    name: '林',
    role: '守灯人',
    bio: '',
    profile: [
      { group: '角色', label: '主题', value: '礁石' },
      { group: '角色', label: '底牌', value: '不公开的真相', unlisted: true },
    ],
  })
  p.atlas = {
    paths: [],
    pins: [],
    links: [],
    entries: [
      { id: 'a', name: '私稿', kind: '设定', body: '保密', refs: [at.id] },
      { id: 'b', name: '公共', kind: '建筑', body: '港口', refs: ['a'] },
    ],
  }
  validateProject(p)
  assert.deepEqual(
    isolateBook(p, at.bookId, false).atlas.entries.map((e) => [e.name, e.refs]),
    [['公共', []]],
  )
  assert.equal(isolateBook(p, at.bookId, true).atlas.entries[0].name, '私稿')
})
