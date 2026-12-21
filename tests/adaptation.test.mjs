import { test } from 'node:test'
import assert from 'node:assert/strict'
import { project, chapter, fork } from '../src/story.ts'
import { branchPoints, branchContent } from '../src/forkModel.ts'
import {
  paragraphs,
  makeSheets,
  excerpt,
  locate,
  panelList,
  placePanel,
  withEpisodes,
  scriptText,
} from '../src/storyboard.ts'
import { pack, unpack, validateProject } from '../src/storage.ts'
import { syncPacket, syncProject } from '../src/syncData.ts'
import { applyJob, saveJob } from '../src/storageJobs.ts'

function sample() {
  const p = project('旧港', '夜航')
  const ch = p.chapters[0]
  p.people.push({ id: 'a', name: '林雾', role: '主角', bio: '', aliases: '雾雾、小雾' })
  p.places.push({ id: 'b', name: '雾港', x: 50, y: 10, bio: '' })
  ch.people = ['a']
  ch.placeId = 'b'
  ch.text = '  小雾抬手。🌙\n\n「谁？」\n* * *\n 第二幕\n“谁？”'
  ch.outline = '第二幕的线索'
  const rows = paragraphs(ch.text)
  const pages = makeSheets(p, ch, rows, 2)
  p.episodes = [{ id: 'episode', title: '转身', chapterId: ch.id, layout: 'strip', pages }]
  p.panelImages = pages.map((pg) => ({ id: pg.panels[0].id, data: '/images/lin.webp' }))
  p.chapters.push(chapter(ch.bookId, '尾声'))
  return p
}
test('Paragraphs, dialogue, aliases and scenes retain UTF-16 source offsets', () => {
  const p = sample(),
    ch = p.chapters[0]
  const [x, y, z] = panelList(p.episodes[0])
  assert.deepEqual(x.cast, ['a'])
  assert.equal(x.action, '小雾抬手。🌙')
  assert.equal(y.dialogue, '谁？')
  assert.equal(z.action, '第二幕')
  assert.equal(z.placeId, 'b')
  assert.deepEqual(locate('前插。\n' + ch.text, x.source), { from: 6, to: 6 + x.action.length })
  assert.equal(locate(ch.text.replace('第二幕', '第三幕'), z.source), undefined)
  const trimmed = paragraphs(ch.text, { from: 2, to: 4 })
  assert.deepEqual(trimmed, [{ from: 2, to: 4 }])
  assert.equal(makeSheets(p, ch, [], 3)[0].panels[0].action, '')
  assert.throws(() => makeSheets(p, ch, Array(121).fill(trimmed[0]), 3))
  assert.throws(() => makeSheets(p, ch, trimmed, 0))
  assert.throws(() => excerpt(ch.text, { from: 6, to: 5 }))
})
test('Deleting one of two identical lines never rebinds the other', () => {
  const text = '前文。\n“你好。”\n过了一年。\n“你好。”'
  const link = excerpt(text, paragraphs(text)[1])
  assert.equal(link.repeated, true)
  assert.equal(locate(text, link).from, 4)
  assert.equal(locate(text.replace('“你好。”', ''), link), undefined)
  const single = excerpt('书页', { from: 0, to: 2 })
  assert.equal(locate('再见书页。', single).from, 2)
})
test('Panel references survive page moves and episode deletion removes only its own art', () => {
  const p = sample(),
    ep = p.episodes[0]
  const original = structuredClone(p)
  const id = ep.pages[0].panels[0].id
  const moved = placePanel(ep, id, ep.pages[1].id, 1)
  assert.equal(moved.pages[1].panels[1].id, id)
  assert.equal(panelList(moved).length, 4)
  assert.equal(placePanel(ep, id, 'missing', 2), ep)
  const merged = placePanel(moved, moved.pages[0].panels[0].id, ep.pages[1].id, 0)
  assert.equal(merged.pages.length, 1)
  assert.equal(withEpisodes(p, [merged]).panelImages.length, 2)
  assert.equal(withEpisodes(p, []).panelImages.length, 0)
  assert.deepEqual(p, original)
})
test('A scene fork excludes future events, unanchored facts and later panels', async () => {
  const p = sample()
  const [at, tail] = p.chapters
  const upcoming = { ...p.episodes[0], id: 'later', chapterId: tail.id, pages: makeSheets(p, tail, [], 3) }
  p.episodes.push(upcoming)
  p.events = ['抬手', '第二幕', '谁？', ''].map((quote, i) => ({
    id: 'e' + i,
    quote,
    chapterId: at.id,
    title: '事件',
    personId: 'a',
    field: '目标',
    value: '读信',
    reveals: [{ chapterId: tail.id, personId: '' }],
  }))
  p.clues = [{ id: 'c', title: '墨迹', chapterId: at.id, quote: '抬手', note: '', resolvedId: tail.id }]
  const snapshot = structuredClone(p)
  const cut = branchPoints(at.text).scenes[0]
  const q = validateProject(fork(p, at, '再问一次', cut))
  assert.equal(q.chapters.length, 1)
  assert.equal(q.chapters[0].text, '  小雾抬手。🌙\n\n「谁？」')
  assert.equal(q.chapters[0].outline, '')
  assert.equal(q.events.length, 1)
  assert.deepEqual(q.events[0].reveals, [])
  assert.equal(q.clues[0].resolvedId, undefined)
  assert.equal(q.episodes.length, 1)
  assert.equal(panelList(q.episodes[0]).length, 2)
  assert.equal(q.panelImages.length, 1)
  assert.ok(!JSON.stringify(q.episodes).includes('第二幕'))
  assert.equal((await unpack(await pack(q))).branch.point, cut.label)
  assert.throws(() => branchContent(p, at, { end: at.text.indexOf('🌙') + 1, label: '' }))
  assert.throws(() => branchContent(p, at, { end: -1, label: '' }))
  q.episodes[0].pages[0].panels[0].action = '更改'
  assert.deepEqual(p, snapshot)
  const full = fork(p, at, '尾声之前')
  assert.equal(full.episodes.length, 1)
  assert.equal(panelList(full.episodes[0]).length, 4)
})
test('Backups retain storyboards without retransmitting unchanged attachments', async () => {
  const p = sample()
  assert.deepEqual(await unpack(await pack(p)), p)
  const text = { ...p, chapters: p.chapters.map((c) => ({ ...c, text: '新稿' })) }
  const base = { project: p, rev: 4 }
  const job = saveJob(text, 4, undefined, base)
  assert.deepEqual(job.content.fields, {})
  assert.deepEqual(applyJob(job, base), text)
  const q = structuredClone(p)
  q.episodes[0].pages[0].panels[0].notes = '雾中看花'
  const prev = syncProject(syncPacket(p, 1), 'copy', 1)
  const next = syncProject(JSON.parse(JSON.stringify(syncPacket(q, 2, p))), 'copy', 2, prev)
  assert.deepEqual(next.episodes, q.episodes)
  assert.equal(p.chapters[0].text, q.chapters[0].text)
})
test('Storyboard scripts omit context and images and block private exports', async () => {
  const p = sample()
  const ep = p.episodes[0],
    x = panelList(ep)[0]
  x.action = '抬手'
  x.notes = '转场'
  const out = scriptText(p, ep)
  assert.ok(out.includes('转场') && out.includes('林雾') && out.includes('雾港'))
  assert.ok(!out.includes('小雾抬手。') && !out.includes('.webp'))
  p.private = true
  assert.throws(() => scriptText(p, ep), /私密/)
  await assert.rejects(() => pack(p), /私密/)
  assert.throws(() => syncPacket(p, 1), /私密/)
  assert.equal(fork(p, p.chapters[0], '私密支线').private, true)
})
test('Invalid panels, cross-project references and remote images are rejected', () => {
  for (const change of [
    (p) => (p.episodes[0].pages = []),
    (p, x) => (x.placeId = 'unknown'),
    (p, x) => (x.cast = ['a', 'a']),
    (p, x) => (x.speakerId = 'unknown'),
    (p, x) => (x.source.offset = -1),
    (p, x) => (x.source.quote = ''),
    (p, x) => (x.shot = 'invalid'),
    (p) => (p.episodes[0].chapterId = 'none'),
    (p) => (p.panelImages[0].id = 'missing'),
    (p) => (p.panelImages[0].data = 'https://example.org/test.png'),
    (p, x) => p.episodes[0].pages[0].panels.push(x),
  ]) {
    const p = sample()
    change(p, p.episodes[0].pages[0].panels[0])
    assert.throws(() => validateProject(p))
  }
})
