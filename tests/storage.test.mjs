import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { pack, unpack, validateProject } from '../src/storage.ts'
import { countEdit, chapterWords } from '../src/chapterCount.ts'
import { applyJob, saveJob } from '../src/storageJobs.ts'

test('Incremental and indexed counts match non-whitespace Unicode character counts', () => {
  const states = [
    '',
    '海🌊潮',
    '海🌑潮',
    '海🌑\n潮',
    '日\t月',
    '　한글와日本語',
    '海\n👩‍👦潮',
    '月'.repeat(100_000),
  ]
  const count = (value) => Array.from(value.replace(/\s/g, '')).length
  for (const before of states) {
    for (const after of states) {
      assert.equal(countEdit(before, count(before), after), count(after))
    }
  }
  const draft = { text: states[1] }
  assert.equal(chapterWords(draft), 3)
  draft.text = '风'
  assert.equal(chapterWords(draft), 1)
  assert.equal(chapterWords({ text: '', deferred: { words: 2345 } }), 2345)
})

test('Worker deltas include changed chapters, order and fields and reject stale revisions', () => {
  const project = sample()
  const base = { project, rev: 12 }
  const next = {
    ...project,
    name: '新世界',
    chapters: [project.chapters[1], { ...project.chapters[0], text: '远方' }],
  }
  const job = structuredClone(saveJob(next, 12, '*', base))
  assert.deepEqual(job.content.fields, { name: '新世界' })
  assert.deepEqual(job.content.chapters[0], project.chapters[1].id)
  assert.deepEqual(applyJob(job, base), next)
  assert.throws(() => applyJob(job, { ...base, rev: 11 }), /conflict/)
})

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='

function sample() {
  const chapter = {
    id: 'c1',
    bookId: 'book-1',
    title: '潮水',
    text: '　　“あの雲？”\n海边的灯 🐋\n',
    volume: '第一卷',
    outline: '',
    time: '黎明',
    day: -1,
    people: ['p1'],
    placeId: 'l1',
    modified: 200,
    bookmark: true,
  }
  return {
    id: 'project-1',
    name: '微光',
    modified: 300,
    cover: '/images/port.webp',
    books: [{ id: 'book-1', title: '离港' }],
    chapters: [chapter, { ...chapter, id: 'c2', title: '夜航', deleted: 250, placeId: '' }],
    people: [
      { id: 'p1', name: '清', role: '船长', bio: '领航员', aliases: '老船长', avatar: png },
      { id: 'p2', name: '航', role: '水手', bio: '', avatar: '' },
    ],
    places: [{ id: 'l1', name: '港口', bio: '', x: 43.7, y: 60, image: '/images/jetty.svg' }],
    events: [
      {
        id: 'e1',
        chapterId: 'c1',
        title: '启程',
        personId: 'p1',
        field: '位置',
        value: '船头',
        quote: '',
        time: 1,
      },
    ],
    clues: [{ id: 'f1', title: '灯', chapterId: 'c1', note: '', quote: '海边的灯', resolvedId: 'c2' }],
    relations: [{ id: 'r1', a: 'p1', b: 'p2', label: '搭档', chapterId: 'c1' }],
    branch: { name: '逆风', originId: 'project-0', chapterId: 'c1' },
  }
}

// Simulate a different producer with a correct checksum but invalid content.
function envelope(project) {
  const sha256 = createHash('sha256').update(JSON.stringify(project)).digest('hex')
  return JSON.stringify({ format: 'Ocera', version: 1, project, sha256 })
}

test('Backups preserve multilingual text, trash, relationships, branch origins and original images', async () => {
  const original = sample()
  const json = await pack(original)
  const recovered = await unpack(json)
  assert.deepEqual(recovered, original)
  assert.deepEqual(JSON.parse(json), JSON.parse(envelope(original)))
  recovered.chapters[0].text = '另一版'
  assert.deepEqual(await unpack(json), original)
})

test('Worlds may have no books and events may have no character or chapter', async () => {
  const project = {
    id: 'new',
    name: '世界',
    modified: 0,
    books: [],
    chapters: [],
    people: [],
    places: [],
    events: [{ id: 'e', chapterId: '', title: '起点', personId: '', field: '', value: '', quote: '' }],
    clues: [],
    relations: [],
  }
  assert.deepEqual(await unpack(await pack(project)), project)
})

test('Private projects support direct transfer validation but block backup import and export', async () => {
  const project = { ...sample(), private: true }
  assert.equal(validateProject(project), project)
  await assert.rejects(pack(project), /私密/)
  await assert.rejects(unpack(envelope(project)), /私密/)
})

test('Backups reject truncation, unknown versions, extra fields and modified content', async () => {
  const json = await pack(sample())
  await assert.rejects(unpack(json.slice(0, -1)))
  await assert.rejects(unpack(json.replace('"version":1', '"version":2')), /版本/)
  await assert.rejects(unpack(json.replace('"format":', '"other":true,"format":')), /格式/)
  await assert.rejects(unpack(json.replace('あの雲', 'あの雨')), /校验失败/)
  await assert.rejects(unpack(json.replace('/images/port.webp', '/images/other.webp')), /校验失败/)
})

test('Valid checksums cannot bypass duplicate IDs, dangling references or invalid fields', async () => {
  for (const mutate of [
    (p) => p.books.push({ ...p.books[0] }),
    (p) => {
      p.chapters[0].bookId = 'missing'
    },
    (p) => {
      p.chapters[0].people = ['missing']
    },
    (p) => {
      p.chapters[0].placeId = 'missing'
    },
    (p) => {
      p.chapters[0].modified = 'today'
    },
    (p) => {
      p.chapters[0].text = null
    },
    (p) => {
      p.events[0].personId = 'missing'
    },
    (p) => {
      p.events[0].chapterId = 'missing'
    },
    (p) => {
      p.clues[0].chapterId = ''
    },
    (p) => {
      p.clues[0].resolvedId = 'missing'
    },
    (p) => {
      p.relations[0].a = 'missing'
    },
    (p) => {
      p.private = 'false'
    },
    (p) => {
      p.unknown = 'extra'
    },
    (p) => {
      p.people[0].secret = 'extra'
    },
  ]) {
    const project = sample()
    mutate(project)
    await assert.rejects(unpack(envelope(project)), Error, String(mutate))
  }
})

test('Image validation blocks external links, path traversal and executable payloads', async () => {
  for (const value of [
    'https://invalid.example/avatar.png',
    '//invalid.example/cover.webp',
    '/images/../notes.svg',
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,%%%!',
    'data:image/png;base64,bm90YW5pbWFnZQ==',
    png.replace('image/png', 'image/jpeg'),
  ]) {
    const project = sample()
    project.people[0].avatar = value
    await assert.rejects(pack(project), /图片/)
    await assert.rejects(unpack(envelope(project)), /图片/)
  }
})
