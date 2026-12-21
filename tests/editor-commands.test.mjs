import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from 'prosemirror-state'
import { history, undo, redo, closeHistory } from 'prosemirror-history'
import { indexDocument, manuscriptDoc } from '../src/editorModel.ts'
import { clickSelection, deleteGrapheme, recentPace } from '../src/editorInput.ts'
import { paragraphCommand, rewriteDocument } from '../src/editorCommands.ts'

function writer(text, anchor = 0, head = anchor) {
  const doc = manuscriptDoc(text)
  const index = indexDocument(doc)
  let state = EditorState.create({ doc, selection: index.selection(anchor, head), plugins: [history()] })
  function apply(tx) {
    index.apply(tx)
    state = state.apply(tx)
    assert.equal(index.text, state.doc.textBetween(0, state.doc.content.size, '\n'))
  }
  return {
    index,
    get state() {
      return state
    },
    apply,
    range: () => [index.offset(state.selection.anchor), index.offset(state.selection.head)],
    command(kind, style) {
      const tx = paragraphCommand(state, index, kind, style)
      if (tx) apply(tx)
    },
    undo() {
      assert.equal(undo(state, apply), true)
    },
    redo() {
      assert.equal(redo(state, apply), true)
    },
  }
}

test('连续删除跨空段，每键只删一个字素，撤销还原全部原文', () => {
  const family = ['甲', '\n', '\n', '👩🏻‍🏫', '🇨🇳', 'e\u0301', '岸', 'う\u3099', '！']
  for (const dir of [1, -1]) {
    const raw = family.join('')
    const w = writer(raw, dir === 1 ? 0 : raw.length)
    const remaining = family.slice()
    while (remaining.length) {
      w.apply(deleteGrapheme(w.state, dir))
      if (dir === 1) remaining.shift()
      else remaining.pop()
      assert.equal(w.index.text, remaining.join(''))
    }
    assert.equal(deleteGrapheme(w.state, dir), undefined)
    w.undo()
    assert.equal(w.index.text, raw)
  }
})
test('选区删除跨段，只删选文', () => {
  const w = writer('甲乙\n丙丁', 4, 1)
  w.apply(deleteGrapheme(w.state, -1))
  assert.equal(w.index.text, '甲丁')
  assert.deepEqual(w.range(), [1, 1])
})
test('双击字素，三击符号间文字，四击段落', () => {
  const phrase = '潮水🌊在涨'
  const line = '船长说：“ ' + phrase + ' ！”'
  const w = writer('序言\n' + line + '\n下一段')
  for (const [count, want] of [
    [2, '🌊'],
    [3, phrase],
    [4, line],
  ]) {
    const tx = clickSelection(w.state, w.index.pos(w.index.text.indexOf('🌊') + 1), count)
    w.apply(tx)
    const [a, h] = w.range()
    assert.equal(w.index.text.slice(a, h), want)
  }
})

test('三种 Tab 缩进、反向选区与 Shift+Tab 还原；下一段首不纳入范围', () => {
  for (const [mode, unit] of [
    ['wide', '　　'],
    ['spaces', '    '],
    ['tab', '\t'],
  ]) {
    const w = writer('甲\n乙\n丙', 4, 0)
    w.command('indent', mode)
    assert.equal(w.index.text, unit + '甲\n' + unit + '乙\n丙')
    assert.deepEqual(w.range(), [4 + 2 * unit.length, unit.length])
    w.command('outdent', mode)
    assert.equal(w.index.text, '甲\n乙\n丙')
    assert.deepEqual(w.range(), [4, 0])
    const blank = writer('')
    blank.command('indent', mode)
    assert.equal(blank.index.text, unit)
    blank.command('outdent', mode)
    assert.equal(blank.index.text, '')
  }
})
test('复制、上移、下移、引文切换保持跨段内容与方向', () => {
  const w = writer('甲\n乙\n丙\n丁', 5, 2)
  w.command('up')
  assert.equal(w.index.text, '乙\n丙\n甲\n丁')
  assert.deepEqual(w.range(), [3, 0])
  w.command('up')
  assert.equal(w.index.text, '乙\n丙\n甲\n丁')
  w.command('down')
  assert.deepEqual(w.range(), [5, 2])
  w.command('quote')
  assert.equal(w.index.text, '甲\n> 乙\n> 丙\n丁')
  w.command('quote')
  assert.equal(w.index.text, '甲\n乙\n丙\n丁')
  w.command('duplicate')
  assert.equal(w.index.text, '甲\n乙\n丙\n乙\n丙\n丁')
  assert.deepEqual(w.range(), [9, 6])
})
test('场景分隔独占一行且不擦除选文', () => {
  const w = writer('两岸', 1)
  w.command('scene')
  assert.equal(w.index.text, '两\n* * *\n岸')
  assert.deepEqual(w.range(), [8, 8])
  const x = writer('两岸', 0, 2)
  x.command('scene')
  assert.equal(x.index.text, '两岸\n* * *\n')
})
test('全文改写保留上下文与选区，一次撤销，再做恢复，支持空稿', () => {
  const text = '序言\n海风穿过灯塔，白昼消逝。\n尾声'
  const after = '　　序言\n\n　　海风穿过灯塔，白昼消逝。\n　　尾声'
  const w = writer(text, text.indexOf('灯塔'), text.indexOf('灯塔') + 2)
  const change = rewriteDocument(w.state, w.index, after.replaceAll('\n', '\r\n'))
  w.apply(closeHistory(change.tx))
  assert.equal(w.index.text, after)
  assert.equal(after.slice(...w.range()), '灯塔')
  w.undo()
  assert.equal(w.index.text, text)
  w.redo()
  assert.equal(w.index.text, after)
  assert.equal(rewriteDocument(w.state, w.index, after), undefined)
  w.apply(closeHistory(rewriteDocument(w.state, w.index, '').tx))
  assert.equal(w.index.text, '')
  w.undo()
  assert.equal(w.index.text, after)
})
test('最近按键间隔和组词模式分级', () => {
  assert.deepEqual(
    [300, 140, 67, 25].map((n) => recentPace(n)),
    ['slow', 'normal', 'fast', 'rapid'],
  )
  assert.equal(recentPace(20, true), 'ime')
})

test('改写原选文后折叠光标，后续按键不会误删另一段', () => {
  const w = writer('甲乙丙丁', 3, 1)
  w.apply(rewriteDocument(w.state, w.index, '甲新版丁').tx)
  assert.equal(w.state.selection.empty, true)
  w.apply(w.state.tr.insertText('！'))
  assert.equal(w.index.text.replace('！', ''), '甲新版丁')
})
test('三击收尾标点选取相邻短句，段间不会串选', () => {
  const w = writer('岸外，天已亮。\n海')
  w.apply(clickSelection(w.state, w.index.pos(6), 3))
  assert.equal(w.index.text.slice(...w.range()), '天已亮')
})
