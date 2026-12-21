import test from 'node:test'
import assert from 'node:assert/strict'
import {
  period,
  report,
  dateKey,
  streak,
  focusInterval,
  progress,
  boardMessage,
  progressMessage,
  parseBoard,
  parseProgress,
} from '../src/stats.ts'

test('Weekly reports and streaks handle Mondays, leap days and an inactive current day', () => {
  const today = new Date(2024, 2, 1, 12)
  const month = period(today, 'month', -1)
  assert.equal(month.length, 29)
  assert.equal(dateKey(period(today, 'week')[0]), '2024-02-26')
  const lookup = (d) =>
    dateKey(d).startsWith('2024-02-2') ? { net: -10, edits: 1, focus: 8000 } : { net: 0, edits: 0, focus: 0 }
  assert.deepEqual(report(month, lookup), { active: 10, focus: 80000, net: -100 })
  assert.equal(streak(today, lookup), 10)
  assert.equal(progress(-1, 100), 0)
  assert.equal(progress(120, 100), 100)
})
test('Focus excludes background activity, idle gaps and backward clock changes', () => {
  assert.equal(focusInterval(0, 100), 0)
  assert.equal(focusInterval(500, 400), 0)
  assert.equal(focusInterval(500, 60500), 60000)
  assert.equal(focusInterval(500, 60501), 0)
})
test('Study rooms reject unexpected fields and never share character counts', () => {
  const secret = { title: '私密章名', text: '正文绝不发送' }
  const score = { seat: 1, online: true, net: 45, focus: 7200, ...secret }
  const board = {
    mode: 1,
    minutes: 30,
    goal: 500,
    phase: 1,
    remain: 540000,
    seat: 1,
    scores: [score],
    ...secret,
  }
  assert.equal(progressMessage(score, true), '[0,7200]')
  assert.deepEqual(parseProgress(progressMessage(score, false)), { net: 45, focus: 7200 })
  assert.equal(boardMessage(board), '[1,30,500,1,540000,1,[[1,45,7200,1]]]')
  assert.equal(parseBoard(boardMessage({ ...board, mode: 2 })).scores[0].net, 0)
  assert.throws(() => parseProgress('[12,300,"正文"]'))
  assert.throws(() => parseBoard(boardMessage({ ...board, scores: [score, score] })))
  assert.throws(() => parseProgress('[1,-1]'))
})
