import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState, TextSelection } from 'prosemirror-state'
import { history, redo, undo } from 'prosemirror-history'
import { manuscriptDoc, indexDocument, plainSlice } from '../src/editorModel.ts'

const body = (node) => indexDocument(node).text

test('跨段选择、粘贴、替换、撤销和重做均保留首尾空白与空段', () => {
  const manuscripts = ['', '\n', 'a', '\na\n', 'abc\n\n xyz', '\n\n', 'か😎中\n文\n\n', '[abc$?\n漢字.\\']
  const pastes = ['', '字', '\n', '\n\nabc\n', '  test\n  ', '\t\n123\n\n']
  for (const text of manuscripts) {
    const doc = manuscriptDoc(text)
    const index = indexDocument(doc)
    assert.equal(index.text, text)
    assert.equal(doc.childCount, text.split('\n').length)
    // DOM and ProseMirror positions both count UTF-16 code units.
    for (let a = 0; a <= text.length; a++) {
      for (let b = a; b <= text.length; b++) {
        const selection = index.selection(a, b)
        const { from, to } = selection
        assert.equal(index.offset(selection.anchor), a)
        assert.equal(index.offset(selection.head), b)
        assert.equal(doc.textBetween(from, to, '\n'), text.slice(a, b))
        for (const input of pastes) {
          let state = EditorState.create({ doc, selection, plugins: [history()] })
          const expected = text.slice(0, a) + input + text.slice(b)
          const paste = state.tr.replaceSelection(plainSlice(input))
          assert.equal(body(paste.doc), expected)

          const tx = state.tr.replace(from, to, plainSlice(input))
          const cursor = tx.mapping.map(to)
          assert.equal(indexDocument(tx.doc).offset(cursor), a + input.length)
          tx.setSelection(TextSelection.create(tx.doc, cursor))
          const apply = (transaction) => {
            state = state.apply(transaction)
          }
          apply(tx)
          assert.equal(body(state.doc), expected)
          undo(state, apply)
          assert.equal(body(state.doc), text)
          redo(state, apply)
          assert.equal(body(state.doc), expected)
        }
      }
    }
  }
})

test('粘贴只统一换行符，保留中日韩文字、全角空格、制表符和组合字符', () => {
  const state = EditorState.create({ doc: manuscriptDoc('') })
  const text = '　朝日\r\n\t한글\r\r海风　\n🪶 e\u0301'
  const tx = state.tr.replaceSelection(plainSlice(text))
  assert.equal(body(tx.doc), '　朝日\n\t한글\n\n海风　\n🪶 e\u0301')
})

test('恢复反向选区保留光标方向，较短的新版本将越界光标限制在稿内', () => {
  const index = indexDocument(manuscriptDoc('窗\n\n那盏灯\n'))
  const range = index.selection(6, 1)
  assert.equal(index.offset(range.anchor), 6)
  assert.equal(index.offset(range.head), 1)
  const restored = indexDocument(manuscriptDoc('窗'))
  const shorter = restored.selection(6, -12)
  assert.equal(restored.offset(shorter.anchor), 1)
  assert.equal(restored.offset(shorter.head), 0)
})

test('高亮优先匹配较长角色名，搜索支持字面特殊字符、跨段文字和大小写选项', () => {
  const doc = manuscriptDoc('林 雾林 林岚 [a].*+ $^?{}|()\\\n\nZoe ZOE zoe')
  const index = indexDocument(doc)
  const hits = (terms, exact) =>
    index.matches(terms, exact).map(({ from, to }) => doc.textBetween(from, to, '\n'))
  assert.deepEqual(hits(['林', '林岚', '林', '', '雾林']), ['林', '雾林', '林岚'])
  assert.deepEqual(hits(['[a].*+', '$.', '^?{}|()\\']), ['[a].*+', '^?{}|()\\'])
  assert.deepEqual(hits(['\n\nZoe']), ['\n\nZoe'])
  assert.deepEqual(hits(['zoe']), ['Zoe', 'ZOE', 'zoe'])
  assert.deepEqual(hits(['zoe'], true), ['zoe'])
  assert.deepEqual(hits(['']), [])
})

test('跨段全部替换为不同长度的段落后一次撤销恢复整章', () => {
  const text = '甲\n乙\n\n甲\n乙。甲\n乙'
  let state = EditorState.create({ doc: manuscriptDoc(text), plugins: [history()] })
  const tx = state.tr
  for (const { from, to } of indexDocument(state.doc).matches(['甲\n乙']).reverse()) {
    tx.replace(from, to, plainSlice('月光\n照在\n海上'))
  }
  state = state.apply(tx)
  assert.equal(body(state.doc), text.replaceAll('甲\n乙', '月光\n照在\n海上'))
  assert.equal(
    undo(state, (t) => {
      state = state.apply(t)
    }),
    true,
  )
  assert.equal(body(state.doc), text)
})

test('长章尾部的选区和搜索命中不会按段落数量偏移', () => {
  const text = '河岸边，潮水缓慢地漫过了桥墩。\n\n'.repeat(8000) + '末段🌊'
  const doc = manuscriptDoc(text)
  const index = indexDocument(doc)
  const hit = index.matches(['末段🌊'])
  assert.equal(hit.length, 1)
  assert.equal(index.offset(hit[0].from), text.indexOf('末段'))
  assert.equal(index.offset(hit[0].to), text.length)
  assert.equal(doc.textBetween(hit[0].from, hit[0].to, '\n'), '末段🌊')
})
