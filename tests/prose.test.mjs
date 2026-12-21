import test from 'node:test'
import assert from 'node:assert/strict'
import { dictionary, formatProse, proof, renamed, revise } from '../src/prose.ts'

const defaults = { spaces: true, blank: true, marks: true, indent: false }
test('Formatting preserves multilingual spacing, decimals, URLs and English titles', () => {
  const prose = '  Port  of Spain\n\tくもり  です\n3.14 https://ocera.invalid/no\n「북쪽 항구」\n《The Sea》'
  const result = formatProse(prose + '\n雾  散,船来了...\t\n\n\n归航!', defaults)
  assert.equal(result, prose + '\n雾散，船来了……\n\n归航！')
  assert.equal(formatProse(result, defaults), result)
  assert.equal(
    formatProse('  English\n   大海\n\n“归航”', { ...defaults, indent: true }),
    '  English\n　　大海\n\n　　“归航”',
  )
})
test('Only checked corrections with matching offsets are applied', () => {
  const original = '🌊“迫不急待,的的'
  const issues = proof(original)
  const selected = issues.filter((i) => i.source !== '的的')
  assert.equal(revise(original, selected), '🌊“迫不及待，的的')
  assert.equal(revise('错位' + original, selected), '错位' + original)
  assert.equal(proof('《雾》「灯」“归航”').length, 0)
})
test('Quick terms include aliases, places and book-specific vocabulary', () => {
  const entries = dictionary(
    { people: [{ name: '林雾', id: '01', aliases: '小雾，阿雾、小雾' }], places: [{ id: '02', name: '雾港' }] },
    { terms: [{ kind: '技能', name: '潮汐', description: '退潮' }] },
  )
  assert.deepEqual(
    entries.map((e) => e.name),
    ['林雾', '小雾', '阿雾', '雾港', '潮汐'],
  )
  assert.equal(entries[2].id, '01')
  assert.equal(entries[4].description, '退潮')
})
test('Renaming updates selected chapters and their references without changing manual notes', () => {
  const base = { id: 'a', title: '林雾的路', text: '林雾与林雾', outline: '林雾' }
  const link = { chapterId: 'a', quote: '林雾', note: '林雾' }
  const p = {
    chapters: [base, { ...base, id: 'b' }, { ...base, id: 'c', deleted: true }],
    events: [link],
    clues: [link, { ...link, chapterId: 'b' }],
  }
  const result = renamed(p, '林雾', '雾$&', new Set(['a', 'c']))
  assert.equal(result.chapters[0].title, '雾$&的路')
  assert.equal(result.chapters[0].text, '雾$&与雾$&')
  assert.equal(result.chapters[0].outline, '雾$&')
  assert.equal(result.events[0].quote, '雾$&')
  assert.equal(result.clues[0].quote, '雾$&')
  assert.equal(result.clues[1].quote, '林雾')
  assert.equal(result.events[0].note, '林雾')
  assert.equal(p.chapters[0].text, '林雾与林雾')
  assert.deepEqual(result.chapters.slice(1), p.chapters.slice(1))
})
