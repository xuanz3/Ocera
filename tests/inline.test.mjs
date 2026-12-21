import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from 'prosemirror-state'
import { history, undo, redo } from 'prosemirror-history'
import { indexDocument, manuscriptDoc } from '../src/editorModel.ts'
import { nextHit, replaceMatches } from '../src/editorCommands.ts'
import { termsIndex, prefixCandidates, filterTerms } from '../src/quickTerms.ts'

const entry = (name, kind = '人物', description = '') => ({ name, kind, description })
const names = (rows) => rows.map((x) => x.name)
const matches = (rows) => names(rows.map((x) => x.term))
const terms = [
  entry('林雾', '人物', '守塔人的朋友'),
  entry('林间', '地点'),
  entry('雾港码头', '地点', 'harbor pier'),
  entry('Harbor', '专名'),
  entry('Café', '地点'),
  entry('北岬守塔人', '称号'),
  entry('守塔人', '身份'),
]

test('Term indexes are reused and exclude duplicates, blank entries and multiline terms', () => {
  const input = [...terms, entry('  '), entry('a\rb'), entry('跨\n行'), entry('林雾', '别名')]
  const index = termsIndex(input)
  assert.equal(index, termsIndex(input))
  assert.notEqual(index, termsIndex([...input]))
  assert.deepEqual(filterTerms(input, ''), terms)
  assert.equal(filterTerms(input, '林雾')[0], terms[0])
  assert.equal(input.length, 11)
})

test('Completion uses the longest valid suffix at the caret and skips complete terms', () => {
  const rows = [entry('雾港'), entry('林雾'), entry('林雾溪'), entry('林雾雪'), entry('林雾山')]
  const tail = '🌊她说林雾'
  const result = prefixCandidates(rows, tail, false, 2)
  assert.equal(result.length, 2)
  for (const { term, start, end } of result) {
    assert.ok(term.name.startsWith('林雾') && term.name !== '林雾')
    assert.deepEqual([start, end], [tail.length - 2, tail.length])
    assert.equal(tail.slice(0, start), '🌊她说')
  }
  assert.deepEqual(prefixCandidates(entries('林雾'), '林雾'), [])
  assert.deepEqual(prefixCandidates(rows, '林 '), [])
  assert.deepEqual(prefixCandidates(rows, ''), [])
  assert.deepEqual(matches(prefixCandidates(entries('かもめ'), 'か')), ['かもめ'])
  assert.deepEqual(matches(prefixCandidates(entries('한강'), '한')), ['한강'])
})

function entries(...values) {
  return values.map((s) => entry(s))
}

test('Manual one-letter lookup and NFC work without splitting Latin identifiers', () => {
  assert.deepEqual(prefixCandidates(terms, 'h'), [])
  assert.deepEqual(matches(prefixCandidates(terms, 'h', true)), ['Harbor'])
  for (const tail of ['scarha', '1ha', 'abc_ha', 'cat-har '])
    assert.deepEqual(prefixCandidates(terms, tail, true), [])
  assert.deepEqual(matches(prefixCandidates(terms, '她去Ha')), ['Harbor'])
  const more = entries('Caféteria')
  const suffix = '去 Cafe\u0301'
  const [candidate] = prefixCandidates(more, suffix)
  assert.equal(candidate.term.name, 'Caféteria')
  assert.equal(suffix.slice(candidate.start, candidate.end), 'Cafe\u0301')
})

test('Manual lookup ranks prefixes before substrings and descriptions with type and length limits', () => {
  assert.deepEqual(names(filterTerms(terms, ' 守塔人 ')), ['守塔人', '北岬守塔人', '林雾'])
  assert.deepEqual(names(filterTerms(terms, '守塔人', 2)), ['守塔人', '北岬守塔人'])
  assert.deepEqual(names(filterTerms(terms, 'HARBOR')), ['Harbor', '雾港码头'])
  assert.deepEqual(names(filterTerms(terms, '地点')), ['林间', '雾港码头', 'Café'])
  assert.deepEqual(names(filterTerms(terms, 'cafe\u0301')), ['Café'])
  assert.deepEqual(names(filterTerms(terms, '不存在')), [])
})

const writer = (text, at = 0) => {
  const doc = manuscriptDoc(text)
  const index = indexDocument(doc)
  const state = EditorState.create({ doc, selection: index.selection(at, at), plugins: [history()] })
  return { index, state }
}
test('Next and previous search wrap across blank lines with accurate case-insensitive offsets', () => {
  const text = '🌊Ab\n\nab尾AB'
  const { index } = writer(text)
  for (const [at, back, offset] of [
    [0, false, 2],
    [2, false, 2],
    [3, false, 6],
    [8, false, 9],
    [11, false, 2],
    [11, true, 9],
    [9, true, 6],
    [6, true, 2],
    [2, true, 9],
    [0, true, 9],
  ]) {
    const range = nextHit(index, 'ab', at, back)
    assert.deepEqual([index.offset(range.from), index.offset(range.to)], [offset, offset + 2])
  }
  assert.deepEqual(nextHit(index, 'b\n\na', 0), { from: index.pos(3), to: index.pos(7) })
  assert.equal(nextHit(index, '', 0), undefined)
  assert.equal(nextHit(index, '不存在', 0, true), undefined)
})

test('Literal symbols and multiline replacements preserve context through single-step undo', () => {
  for (const [text, query, replacement] of [
    ['甲.*乙.*丙', '.*', '$&$1'],
    ['前ab\ncd\n\nAB\nCD尾', 'ab\ncd', '新\r\n段'],
    ['甲甲甲甲', '甲甲', ''],
    ['👩‍🎨画\n\n画🌊', '画', '\n\n'],
    ['甲\n\n乙\n\n丙', '\n\n', ''],
    ['甲\n乙甲', '甲', '\r'],
  ]) {
    const { index, state } = writer(text, 1)
    const tx = replaceMatches(state, index, query, replacement)
    const normalized = replacement.replace(/\r\n?/g, '\n')
    const expected = text.replaceAll(
      new RegExp(query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'giu'),
      () => normalized,
    )
    assert.equal(tx.steps.length, 1)
    assert.equal(tx.getMeta('oc-rewrite'), true)
    const changed = state.apply(tx)
    index.apply(tx)
    assert.equal(index.text, expected)
    assert.equal(index.offset(changed.selection.head), text.indexOf(query) + normalized.length)
    let restored
    assert.equal(
      undo(changed, (tx) => {
        restored = changed.apply(tx)
        index.apply(tx)
      }),
      true,
    )
    assert.equal(index.text, text)
    assert.equal(restored.selection.head, state.selection.head)
    assert.equal(
      redo(restored, (tx) => index.apply(tx)),
      true,
    )
    assert.equal(index.text, expected)
  }
})
test('Missing, empty and identical replacements do not create undo records', () => {
  const { index, state } = writer('潮声\n潮声')
  for (const [query, target] of [
    ['', '改'],
    ['潮声', '潮声'],
    ['不存在', ''],
  ])
    assert.equal(replaceMatches(state, index, query, target), undefined)
})
test('Dense search avoids per-match maps and preserves trailing paragraphs', () => {
  const text = ('海'.repeat(100) + '\n').repeat(1000) + '\n尾'
  const { state, index } = writer(text)
  const tx = replaceMatches(state, index, '海', '🌊')
  assert.equal(tx.mapping.maps.length, 1)
  index.apply(tx)
  assert.equal(index.text, text.replaceAll('海', '🌊'))
  assert.equal(index.offset(tx.selection.head), 2)
})

test('Full names keep longer completions without falling back to a place-name suffix', () => {
  const common = entries('林雾', '雾港码头')
  for (const manual of [false, true]) {
    assert.deepEqual(prefixCandidates(common, '岸边站着林雾', manual), [])
    const candidates = prefixCandidates([...common, entry('林雾溪')], '岸边站着林雾', manual)
    assert.deepEqual(matches(candidates), ['林雾溪'])
    assert.equal(candidates[0].start, '岸边站着'.length)
  }
})
