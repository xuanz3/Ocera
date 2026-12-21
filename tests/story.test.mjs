import assert from 'node:assert/strict'
import test from 'node:test'
import { chapter, project, fork, ordered, facts, quoteState, label, parseText } from '../src/story.ts'

function sample() {
  const p = project('雨屿')
  p.books.push({ id: 'a', title: '云上' }, { id: 'b', title: '南归' })
  p.people.push(
    { id: 'lin', name: '林禾', role: '船长', bio: '熟悉海峡。' },
    { id: 'ye', name: '叶石', role: '旅人', bio: '带着地图。' },
  )
  p.places.push({ id: 'river', name: '北岸', x: 26, y: 53, bio: '风很大。' })
  const make = (bookId, id, day, text) => ({
    ...chapter(bookId, id, '前卷', text),
    id,
    day,
    people: ['lin'],
    placeId: 'river',
  })
  const departure = make('a', 'depart', 3, '旧船离岸，旗帜有一道裂口。')
  const lesson = make('a', 'learn', 8, '林禾学会辨认星图。')
  const home = make('a', 'home', 12, '林禾把旧旗送给了叶石。')
  const sequel = make('b', 'sequel', 16, '海上再次升起了那面旗。')
  const flashback = make('b', 'recall', 2, '那时船还没有下水。')
  p.chapters.push(departure, lesson, home, sequel, flashback)
  const record = (id, ch, field, value, quote) => ({
    id,
    chapterId: ch.id,
    personId: 'lin',
    title: id,
    field,
    value,
    quote,
  })
  p.events.push(
    record('flag', departure, '持有物', '旧旗', '旗帜有一道裂口'),
    record('skill', lesson, '技能', '辨认星图', '学会辨认星图'),
    record('give', home, '持有物', '无', '把旧旗送给了叶石'),
    record('trip', sequel, '位置', '海上', '海上'),
  )
  p.clues.push(
    { id: 'tear', chapterId: departure.id, quote: '一道裂口', title: '裂口', note: '', resolvedId: home.id },
    { id: 'return', chapterId: home.id, quote: '叶石', title: '赠礼', note: '' },
  )
  p.relations.push(
    { id: 'friends', a: 'lin', b: 'ye', label: '旧识' },
    { id: 'crew', a: 'lin', b: 'ye', label: '同船', chapterId: home.id },
  )
  return { p, departure, lesson, home, sequel, flashback }
}

const valueAt = (p, at, field) => facts(p, at, 'lin').result.get(field)?.value

test('Events created before a book keep their character references', () => {
  const p = project('晨湾')
  assert.deepEqual(p.books, [])
  assert.deepEqual(p.chapters, [])
  p.people.push({ id: 'lin', name: '林禾', role: '船长', bio: '' })
  p.events.push({
    id: 'e',
    title: '先遣',
    time: 0,
    chapterId: '',
    personId: 'lin',
    field: '位置',
    value: '北岸',
    quote: '',
  })
  assert.equal(valueAt(p, undefined, '位置'), '北岸')
  p.books.push({ id: 'a', title: '向北' })
  const first = chapter('a')
  p.chapters.push(first)
  first.day = -1
  assert.equal(valueAt(p, first, '位置'), undefined)
  first.day = 0
  assert.equal(valueAt(p, first, '位置'), '北岸')
  p.people[0].name = '朝禾'
  assert.equal(valueAt(p, first, '位置'), '北岸')
  assert.equal(facts(p, first, 'someoneElse').result.size, 0)
})

test('Starting a novel creates an independent chapter collection', () => {
  const p = project('晨湾', '向北')
  assert.equal(p.books.length, 1)
  assert.equal(p.chapters.length, 1)
  const first = p.chapters[0]
  const next = chapter(p.books[0].id)
  assert.equal(first.bookId, p.books[0].id)
  assert.notEqual(first.id, next.id)
  assert.equal(first.text, '')
  assert.equal(label(first, 0), '第一章')
  next.people.push('lin')
  assert.deepEqual(first.people, [])
})

test('Abilities follow world time across sequels and flashbacks', () => {
  const { p, departure, lesson, home, sequel, flashback } = sample()
  assert.equal(valueAt(p, departure, '技能'), undefined)
  assert.equal(valueAt(p, lesson, '技能'), '辨认星图')
  assert.equal(valueAt(p, sequel, '技能'), '辨认星图')
  assert.equal(valueAt(p, flashback, '技能'), undefined)
  assert.equal(valueAt(p, lesson, '持有物'), '旧旗')
  assert.equal(valueAt(p, home, '持有物'), '无')
  assert.equal(valueAt(p, flashback, '持有物'), undefined)
  p.events.reverse()
  p.chapters = [flashback, sequel, home, lesson, departure]
  assert.equal(valueAt(p, departure, '技能'), undefined)
  assert.equal(valueAt(p, sequel, '持有物'), '无')
})

test('An explicit event date overrides the source chapter date', () => {
  const { p, lesson, home, sequel } = sample()
  const skill = p.events.find((e) => e.id === 'skill')
  skill.time = 12
  assert.equal(valueAt(p, lesson, '技能'), undefined)
  assert.equal(valueAt(p, home, '技能'), '辨认星图')
  assert.equal(valueAt(p, sequel, '技能'), '辨认星图')
})

test('Ambiguous dates affect only related fields and resolve when completed', () => {
  const { p, lesson, sequel } = sample()
  delete lesson.day
  lesson.time = '有雾的冬天'
  assert.equal(ordered(p, sequel, lesson.id), undefined)
  const status = facts(p, sequel, 'lin')
  assert.deepEqual([...status.uncertain], ['技能'])
  assert.equal(status.result.get('持有物').value, '无')
  lesson.day = 18
  assert.equal(facts(p, sequel, 'lin').uncertain.size, 0)
  assert.equal(valueAt(p, sequel, '技能'), undefined)
  lesson.day = 7
  assert.equal(valueAt(p, sequel, '技能'), '辨认星图')
})

test('Inserting chapters and renaming characters preserves clues and original references', () => {
  const { p, departure, lesson, home } = sample()
  const clue = p.clues[0]
  p.chapters.unshift(chapter('a', '序章', '序', '同样有一道裂口。'))
  departure.title = '回声'
  departure.text = '雨过天晴。\n' + departure.text
  assert.equal(quoteState(p, clue.chapterId, clue.quote), '')
  assert.equal(clue.chapterId, departure.id)
  assert.equal(clue.resolvedId, home.id)
  assert.equal(ordered(p, lesson, clue.resolvedId), false)
  assert.equal(ordered(p, home, clue.resolvedId), true)
  departure.text = '旧旗已修补。'
  assert.equal(quoteState(p, clue.chapterId, clue.quote), '出处待核对')
})

test('Deleting a source sentence flags it for review without reverting confirmed facts', () => {
  const { p, home, sequel } = sample()
  const gift = p.events.find((e) => e.id === 'give')
  home.text = '风停了。'
  assert.equal(quoteState(p, gift.chapterId, gift.quote), '出处待核对')
  assert.equal(valueAt(p, sequel, '持有物'), '无')
  assert.equal(quoteState(p, '', ''), '')
  p.events = p.events.filter((e) => e.id !== gift.id)
  assert.equal(valueAt(p, sequel, '持有物'), '旧旗')
})

test('Restoring a trashed chapter reconnects its original passages and records', () => {
  const { p, lesson, sequel } = sample()
  const skill = p.events.find((e) => e.id === 'skill')
  const original = structuredClone(p)
  lesson.deleted = Date.now()
  assert.equal(quoteState(p, lesson.id, skill.quote), '出处待核对')
  assert.equal(valueAt(p, sequel, '技能'), '辨认星图')
  assert.equal(p.events.length, original.events.length)
  delete lesson.deleted
  assert.equal(quoteState(p, lesson.id, skill.quote), '')
  assert.equal(valueAt(p, sequel, '技能'), '辨认星图')
  assert.deepEqual(p, original)
})

test('Branches retain the fork chapter and other books while clearing later references', () => {
  const { p, lesson, flashback } = sample()
  flashback.deleted = Date.now()
  p.events.push({
    id: 'lost',
    chapterId: flashback.id,
    title: '旧事',
    quote: '船',
    field: '位置',
    value: '故乡',
    personId: 'lin',
  })
  const branch = fork(p, lesson, '逆风')
  assert.notEqual(branch.id, p.id)
  assert.deepEqual(branch.branch, { originId: p.id, chapterId: lesson.id, name: '逆风' })
  assert.deepEqual(
    branch.chapters.map((c) => c.id),
    ['depart', 'learn', 'sequel'],
  )
  assert.deepEqual(
    branch.events.map((e) => e.id),
    ['flag', 'skill', 'trip'],
  )
  assert.deepEqual(
    branch.clues.map((c) => c.id),
    ['tear'],
  )
  assert.equal(branch.clues[0].resolvedId, undefined)
  assert.deepEqual(
    branch.relations.map((r) => r.id),
    ['friends'],
  )
})

test('Sibling branches and the original remain independent after edits and deletion', () => {
  const { p, lesson } = sample()
  const original = structuredClone(p)
  const one = fork(p, lesson, '晴天')
  const two = fork(p, lesson, '暴雨')
  const frozen = structuredClone(two)
  one.books[0].title = '北风'
  one.chapters[0].text = '换一条路。'
  one.chapters[0].people.push('ye')
  one.people[0].bio = '从未见过海。'
  one.places[0].x = 98
  one.events[0].value = '罗盘'
  one.relations.length = 0
  one.clues[0].note = '另一种解释'
  assert.notEqual(one.id, two.id)
  assert.equal(valueAt(one, one.chapters[1], '持有物'), '罗盘')
  assert.equal(valueAt(p, lesson, '持有物'), '旧旗')
  assert.deepEqual(p, original)
  p.chapters[0].text = '重写正史'
  p.events.length = 0
  assert.deepEqual(two, frozen)
})

test('Text import handles UTF-8 BOM, mixed line endings, prefaces and Chinese chapter headings', () => {
  const list = parseText('\uFEFF序言\r\n第一章 雨\r\n　　开船。\r第2回 潮\n返航。\n', 'a')
  assert.deepEqual(
    list.map((c) => c.title),
    ['序', '第一章 雨', '第2回 潮'],
  )
  assert.deepEqual(
    list.map((c) => c.text),
    ['序言\n', '　　开船。\n', '返航。\n'],
  )
  assert.ok(list.every((c) => c.bookId === 'a'))
  assert.equal(new Set(list.map((c) => c.id)).size, list.length)
})

test('Markdown preserves formatting, blank lines, inline punctuation and a final empty chapter', () => {
  const list = parseText('# 来信\n**亲启**\n\n## 月夜\n> 夜は静か。\n\t별\n### 次日\n', 'b')
  assert.deepEqual(
    list.map((c) => c.title),
    ['来信', '月夜', '次日'],
  )
  assert.deepEqual(
    list.map((c) => c.text),
    ['**亲启**\n\n', '> 夜は静か。\n\t별\n', ''],
  )
  assert.ok(list.every((c) => c.bookId === 'b'))
})

test('A long untitled manuscript imports as one chapter with trailing whitespace intact', () => {
  const text = '　　舟行。\n\n手稿 #58　🌕\n'.repeat(6000)
  const list = parseText(text, 'a')
  assert.equal(list.length, 1)
  assert.equal(list[0].text, text)
})
