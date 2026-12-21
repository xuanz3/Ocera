import assert from 'node:assert/strict'
import test from 'node:test'
import { AllSelection, EditorState } from 'prosemirror-state'
import { history, undo, redo } from 'prosemirror-history'
import { splitBlock } from 'prosemirror-commands'
import { manuscriptDoc, indexDocument, plainSlice } from '../src/editorModel.ts'
import { continueIndent, deletePair, moveGrapheme, pairing, restoredSelection } from '../src/editorInput.ts'
import { EditorMarks } from '../src/editorWindow.ts'

const count = (text) => Array.from(text).filter((c) => !/\s/.test(c)).length
test('Restoring a draft keeps matching selections and otherwise uses a safe grapheme boundary', () => {
  assert.deepEqual(restoredSelection('前海风', 3, 1, '旧海风'), { anchor: 3, head: 1 })
  assert.deepEqual(restoredSelection('新内容', 3, 1, '旧海风'), { anchor: 1, head: 1 })
  assert.deepEqual(restoredSelection('👩🏻‍💻进港', 3, 1, '旧海风'), { anchor: 0, head: 0 })
  assert.deepEqual(restoredSelection('', 3, 1), { anchor: 0, head: 0 })
})
const read = (doc) => doc.textBetween(0, doc.content.size, '\n')
function editor(text, a = 0, b = a) {
  const doc = manuscriptDoc(text)
  const index = indexDocument(doc)
  return EditorState.create({ doc, selection: index.selection(a, b), plugins: [history()] })
}

test('Chinese punctuation supports pairing, skipping and deleting an empty pair', () => {
  const initial = editor('海上', 1)
  for (const pair of ['“”', '‘’', '「」', '『』', '《》', '（）', '【】', '[]', '{}', '""', "''"]) {
    const inserted = initial.apply(pairing(initial, pair[0]))
    assert.equal(read(inserted.doc), '海' + pair + '上')
    assert.equal(inserted.selection.head, 3)
    const skip = pairing(inserted, pair[1])
    assert.equal(skip.docChanged, false)
    assert.equal(skip.selection.head, 4)
    assert.equal(read(deletePair(inserted).doc), '海上')
  }
  assert.equal(deletePair(editor('“话”', 1)), undefined)
  assert.equal(deletePair(editor('“', 1)), undefined)
  assert.equal(pairing(editor('don', 3), "'"), undefined)
  assert.equal(pairing(initial, '潮声'), undefined)
})

test('Wrapping a reverse selection in quotes preserves its direction', () => {
  const initial = editor('风\n海上', 3, 0)
  const wrapped = pairing(initial, '“')
  assert.equal(read(wrapped.doc), '“风\n海”上')
  assert.ok(wrapped.selection.head < wrapped.selection.anchor)
  assert.equal(wrapped.doc.textBetween(wrapped.selection.from, wrapped.selection.to, '\n'), '风\n海')
  const all = initial.apply(initial.tr.setSelection(new AllSelection(initial.doc)))
  assert.equal(read(pairing(all, '《').doc), '《风\n海上》')
  assert.equal(read(pairing(editor(''), '「').doc), '「」')
})

test('Manual indent preserves spaces and paste keeps closing marks and paragraphs', () => {
  for (const indent of ['　　', '\t', '  ', '　 \t']) {
    const state = editor(indent + '海浪', indent.length + 1)
    const tx = continueIndent(state)
    assert.equal(read(tx.doc), indent + '海\n' + indent + '浪')
    assert.equal(tx.selection.$head.parentOffset, indent.length)
  }
  assert.equal(continueIndent(editor('正文', 1)), undefined)
  const state = editor('　　潮', 3)
  const pasted = state.tr.replaceSelection(plainSlice('“\n”\r\n甲'))
  assert.equal(read(pasted.doc), '　　潮“\n”\n甲')
})

test('Caret movement respects complex emoji, combining marks and empty paragraphs', () => {
  const clusters = ['甲', '🌕', '👩🏽‍🎨', '🇨🇦', '👨‍👩‍👧‍👦', 'e\u0301', '\n', '\n', '한', 'う\u3099']
  let state = editor(clusters.join(''))
  const index = indexDocument(state.doc)
  let expected = 0
  for (const dir of [1, -1]) {
    for (const text of dir === 1 ? clusters : clusters.toReversed()) {
      state = state.apply(moveGrapheme(state, dir))
      expected += dir * text.length
      assert.equal(index.offset(state.selection.head), expected)
    }
    assert.equal(moveGrapheme(state, dir).selection.head, state.selection.head)
  }
  const selected = editor('甲乙丙', 3, 1)
  assert.equal(moveGrapheme(selected, -1).selection.head, 2)
  assert.equal(moveGrapheme(selected, 1).selection.head, 4)
})

test('Incremental offsets match a full scan after edits, line breaks, undo and redo', () => {
  let state = editor('甲\n\n乙🍎\n　丙\t', 1)
  const index = indexDocument(state.doc)
  function apply(tx) {
    const before = index.text
    const { delta } = index.apply(tx)
    state = state.apply(tx)
    assert.equal(index.text, read(state.doc))
    assert.equal(delta, count(index.text) - count(before))
    const baseline = indexDocument(state.doc)
    for (let i = 0; i <= index.text.length; i++) {
      const pos = index.pos(i)
      assert.equal(pos, baseline.pos(i))
      assert.equal(index.offset(pos), i)
    }
  }
  splitBlock(state, apply)
  apply(state.tr.replaceSelection(plainSlice('段一\n\n段三')))
  apply(state.tr.replace(index.pos(1), index.pos(4), plainSlice('🍋')))
  apply(state.tr.insertText('(', 1).insertText(')', 3))
  undo(state, apply)
  redo(state, apply)
  apply(state.tr.setSelection(new AllSelection(state.doc)).deleteSelection())
  apply(state.tr.insertText('潮'))
  let seed = 42
  const random = (max) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max
  for (let n = 0; n < 1000; n++) {
    const a = random(index.text.length + 1)
    const b = a + random(index.text.length - a + 1)
    const entry = ['　', 'a', '桥', '🌊', '\n\n', 'abc\r\n潮', '\t', '', '尾\n', '\n头'][random(10)]
    apply(state.tr.replace(index.pos(a), index.pos(b), plainSlice(entry)))
  }
})

test('A 100k-character chapter scans local edits and restores highlights after switching views', () => {
  const line = '风从堤岸上吹来。林禾带着图纸去登船。\n'
  let state = editor(line.repeat(6000))
  const index = indexDocument(state.doc)
  const marks = new EditorMarks()
  const config = { highlights: ['林禾'], search: '登船' }
  assert.ok(index.text.length >= 100000)
  const scanned = []
  const original = index.scan
  index.scan = (pattern, from, to) => {
    scanned.push(to - from)
    return original(pattern, from, to)
  }
  marks.configure(config, state, index, 0)
  assert.ok(marks.set.find().length > 0)
  assert.ok(marks.set.find().length < 1000)
  assert.equal(marks.set.find(index.pos(90000)).length, 0)
  assert.equal(marks.show(state, index, 90000), true)
  assert.ok(marks.set.find(index.pos(90000)).length > 0)
  assert.ok(Math.max(...scanned) < 12000)
  scanned.length = 0
  let at = index.text.indexOf('林禾', 90000)
  const target = index.pos(at)
  for (const text of ['影', '笔', '。', '\n', '来', '风']) {
    const tx = state.tr.replace(index.pos(at), index.pos(at), plainSlice(text))
    const change = index.apply(tx)
    assert.equal(change.rebuild, false)
    state = state.apply(tx)
    marks.update(tx, state, index, change, false)
    at += text.length
  }
  assert.ok(Math.max(...scanned) < 100)
  assert.ok(marks.set.find(target, target + 15).some((d) => d.from === index.pos(at)))
  assert.equal(index.text, read(state.doc))
})

test('Composition maps existing highlights and refreshes visible matches after commit', () => {
  let state = editor('林\n远处')
  const index = indexDocument(state.doc)
  const marks = new EditorMarks()
  const config = { highlights: ['林禾'], search: '远处' }
  marks.configure(config, state, index, 0)
  const tx = state.tr.insertText('禾', index.pos(1))
  state = state.apply(tx)
  marks.update(tx, state, index, index.apply(tx), true)
  assert.equal(marks.set.find().length, 1)
  marks.configure(config, state, index, 1)
  assert.equal(marks.set.find().length, 2)
  const select = state.tr.setSelection(index.selection(3, 5))
  state = state.apply(select)
  marks.update(select, state, index, index.apply(select), false)
  assert.equal(marks.set.find().length, 3)
  assert.equal(index.text, '林禾\n远处')
})

test('Adjacent edits preserve matches that span paragraphs', () => {
  let state = editor('天气\n林\n禾在桥上\n遠方')
  const index = indexDocument(state.doc)
  const marks = new EditorMarks()
  marks.configure({ highlights: [], search: '林\n禾' }, state, index, 0)
  const tx = state.tr.insertText('了', index.pos(index.text.indexOf('桥') + 2))
  state = state.apply(tx)
  marks.update(tx, state, index, index.apply(tx), false)
  assert.deepEqual(
    marks.set.find().map((d) => state.doc.textBetween(d.from, d.to, '\n')),
    ['林\n禾'],
  )
})
