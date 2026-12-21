// Run with: node --test tests/storage-browser.cjs
// Each case gets a fresh, ephemeral browser context. No server or existing profile is used.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { buildSync } = require('esbuild')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')

function source(name) {
  return buildSync({
    entryPoints: [resolve(__dirname, '../src/' + name)],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text
}
const modules = new Map([
  ['storage.js', source('storage.ts')],
  ['library.js', source('library.ts')],
  ['storage.worker.ts', source('storage.worker.ts')],
])

let browser
before(async () => {
  const executable = process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' }
  browser = await chromium.launch({ ...executable, headless: true })
})
after(async () => {
  await browser?.close()
})

async function fixture(t) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const errors = []
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  const home = 'https://ocera.invalid/'
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (url === home)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>IndexedDB</title>' })
    const module = url.startsWith(home) && modules.get(url.slice(home.length))
    if (module) return route.fulfill({ contentType: 'text/javascript', body: module })
    return route.abort()
  })
  async function tab() {
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(home)
    await page.evaluate(async () => {
      window.now = 1_800_000_000_000
      Date.now = () => window.now
      window.store = await import('/storage.js')
    })
    return page
  }
  const page = await tab()
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')
    return ['red', 'green', 'blue'].map((color) => {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      return canvas.toDataURL()
    })
  })
  const project = {
    id: 'p1',
    name: '海岸',
    modified: 1,
    cover: images[0],
    books: [{ id: 'book', title: '海岸志' }],
    chapters: ['朝', '暮', '夜'].map((title, i) => ({
      id: 'c' + (i + 1),
      bookId: 'book',
      volume: '上卷',
      title,
      text: '水声 ' + i,
      outline: '',
      time: '',
      people: ['a'],
      placeId: 'b',
      modified: 1,
    })),
    people: [{ id: 'a', name: '舟', role: '主角', bio: '', avatar: images[1] }],
    places: [{ id: 'b', name: '港', bio: '', x: 21, y: 34, image: images[2] }],
    events: [],
    clues: [],
    relations: [],
  }
  return { page, tab, project }
}

const load = (page) => page.evaluate(() => store.loadAll())
const save = (page, project, rev, force) =>
  page.evaluate(
    ([data, revision, checkpoint]) => store.saveProject(data, revision, checkpoint),
    [project, rev, force],
  )
const history = (page, chapter = 'c1') => page.evaluate((id) => store.getHistory('p1', id), chapter)

async function inspect(page) {
  return page.evaluate(async () => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await read(indexedDB.open('ocera'))
    try {
      const stores = ['projects', 'chapters', 'chapterIndex', 'attachments', 'history', 'meta']
      const tx = db.transaction(stores)
      const rows = await Promise.all(stores.map((name) => read(tx.objectStore(name).getAll())))
      return Object.fromEntries(stores.map((name, i) => [name, rows[i]]))
    } finally {
      db.close()
    }
  })
}

test('Only one writer can commit a revision and stale clients cannot delete projects', async (t) => {
  const { page, tab, project } = await fixture(t)
  const tabs = [page, await tab()]
  assert.deepEqual(await load(page), { projects: [], rev: 0 })
  assert.equal(await save(page, project, 0), 1)
  const drafts = ['第一稿', '第二稿'].map((text) => {
    const draft = structuredClone(project)
    draft.chapters[0].text = text
    return draft
  })
  const results = await Promise.allSettled(tabs.map((p, i) => save(p, drafts[i], 1)))
  const winner = results.findIndex((r) => r.status === 'fulfilled')
  assert.notEqual(winner, -1)
  assert.equal(results[winner].value, 2)
  assert.equal(results[1 - winner].status, 'rejected')
  assert.match(results[1 - winner].reason.message, /conflict/)
  await assert.rejects(
    tabs[1 - winner].evaluate(() => store.removeProject('p1', 1)),
    /conflict/,
  )
  assert.deepEqual(await load(await tab()), { projects: [drafts[winner]], rev: 2 })
})

test('Aborting the final write rolls back revisions, text, history and attachments', async (t) => {
  const { page, project } = await fixture(t)
  await save(page, project, 0)
  const before = await inspect(page)
  project.name = '风暴'
  project.chapters[0].text = '新稿'
  project.people[0].avatar = project.cover
  delete project.places[0].image
  await assert.rejects(
    page.evaluate(async (data) => {
      const original = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        const request = original.apply(this, args)
        if (this.name === 'meta') {
          request.addEventListener('success', () => {
            window.aborted = true
            this.transaction.abort()
          })
        }
        return request
      }
      try {
        await store.saveProject(data, 1, '*')
      } finally {
        IDBObjectStore.prototype.put = original
      }
    }, project),
  )
  assert.equal(await page.evaluate(() => window.aborted), true)
  assert.deepEqual(await inspect(page), before)
  assert.equal(await save(page, project, 1, '*'), 2)
  assert.deepEqual(await load(page), { projects: [project], rev: 2 })
})

test('Chapter history survives typing, replacements, snapshots, restoration and trash', async (t) => {
  const { page, project } = await fixture(t)
  const [first, second] = project.chapters
  await save(page, project, 0)
  first.text = '短时间修改'
  await save(page, project, 1)
  assert.deepEqual(
    (await history(page)).map((row) => row.text),
    ['水声 0'],
  )
  const untouched = await history(page, 'c3')
  await page.evaluate(() => {
    window.now += 500
  })
  first.text = '批量替换后'
  second.title = '夜幕'
  await save(page, project, 2, '*')
  assert.equal((await history(page))[0].text, '短时间修改')
  assert.equal((await history(page, 'c2'))[0].title, '暮')
  assert.deepEqual(await history(page, 'c3'), untouched)
  await save(page, project, 3, first.id)
  assert.equal((await history(page))[0].text, '批量替换后')
  first.text = '恢复前'
  await save(page, project, 4)
  first.text = '水声 0'
  await save(page, project, 5, first.id)
  assert.equal((await history(page))[0].text, '恢复前')
  first.deleted = 12345
  await save(page, project, 6)
  assert.equal((await history(page))[0].text, '水声 0')
  assert.deepEqual(await load(page), { projects: [project], rev: 7 })
})

test('Continuous saves retain the latest 30 snapshots in reverse chronological order', async (t) => {
  const { page, project } = await fixture(t)
  await page.evaluate(async (data) => {
    let rev = await store.saveProject(data, 0)
    for (let n = 1; n <= 35; n++) {
      window.now += 61_000
      data.chapters[0].text = String(n)
      rev = await store.saveProject(data, rev)
    }
  }, project)
  assert.deepEqual(
    (await history(page)).map((row) => row.text),
    Array.from({ length: 30 }, (_, i) => String(34 - i)),
  )
  assert.equal((await load(page)).projects[0].chapters[0].text, '35')
})

test('Migration preserves history and images and skips unchanged chapters during saves', async (t) => {
  const { page, tab, project } = await fixture(t)
  const other = { ...structuredClone(project), id: 'p12', private: true }
  const original = { date: 1, title: '旧题', text: '旧文' }
  await page.evaluate(
    ([first, second, checkpoint]) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('ocera', 1)
        request.onupgradeneeded = () => {
          const db = request.result
          const projects = db.createObjectStore('projects', { keyPath: 'id' })
          projects.put(first)
          projects.put(second)
          db.createObjectStore('meta').put(8, 'revision')
          db.createObjectStore('history').put([checkpoint], ['p1', 'c1'])
        }
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
        request.onerror = () => reject(request.error)
      }),
    [project, other, original],
  )
  assert.deepEqual(await load(page), { projects: [project, other], rev: 8 })
  assert.deepEqual(await history(page), [original])
  const upgraded = await inspect(page)
  assert.equal(upgraded.attachments.length, 6)
  assert.equal(upgraded.chapters.length, 6)
  assert.ok(!JSON.stringify(upgraded.projects).includes('data:image/'))
  assert.ok(!JSON.stringify(upgraded.projects).includes('水声'))
  project.chapters[1].text = '黄昏'
  project.chapters.reverse()
  const writes = await page.evaluate(async (data) => {
    const original = IDBObjectStore.prototype.put
    const log = []
    IDBObjectStore.prototype.put = function (value, ...args) {
      if (this.name === 'chapters' || this.name === 'attachments') {
        log.push([this.name, value.chapter?.id ?? value.slot])
      }
      return original.call(this, value, ...args)
    }
    try {
      await store.saveProject(data, 8)
    } finally {
      IDBObjectStore.prototype.put = original
    }
    return log
  }, project)
  assert.deepEqual(writes, [['chapters', 'c2']])
  project.people[0].avatar = '/images/lin.webp'
  delete project.cover
  await save(page, project, 9)
  assert.equal((await inspect(page)).attachments.length, 4)
  assert.deepEqual(await load(await tab()), { projects: [project, other], rev: 10 })
  assert.equal(await page.evaluate(() => store.removeProject('p1', 10)), 11)
  const remaining = await inspect(page)
  assert.equal(remaining.attachments.length, 3)
  assert.equal(remaining.chapters.length, 3)
  assert.equal(remaining.chapterIndex.length, 3)
  assert.deepEqual(remaining.history, [])
  assert.deepEqual(await load(page), { projects: [other], rev: 11 })
})

test('Version 2 migration indexes character counts while preserving unloaded chapters', async (t) => {
  const { page, project } = await fixture(t)
  const p = { ...project, people: [], places: [], cover: '/images/harbor.webp' }
  p.chapters = p.chapters.map((ch) => ({ ...ch, people: [], placeId: '' }))
  p.chapters[0].text = ''
  p.chapters[1].text = '海 🌊\n潮'
  await page.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ocera', 2)
        open.onupgradeneeded = () => {
          const db = open.result
          const { chapters, ...meta } = data
          db.createObjectStore('projects', { keyPath: 'id' }).put({
            ...meta,
            chapterIds: chapters.map((c) => c.id),
          })
          db.createObjectStore('meta').put(13, 'revision')
          db.createObjectStore('history')
          db.createObjectStore('attachments', { keyPath: ['projectId', 'slot'] })
          const records = db.createObjectStore('chapters', { keyPath: ['projectId', 'chapter.id'] })
          for (const chapter of chapters) records.put({ projectId: data.id, chapter })
        }
        open.onsuccess = () => {
          open.result.close()
          resolve()
        }
        open.onerror = () => reject(open.error)
      }),
    p,
  )
  const cold = await page.evaluate(async () => (await store.loadAll(true)).projects[0])
  assert.deepEqual(
    cold.chapters.map((ch) => ch.deferred.words),
    [0, 3, 3],
  )
  assert.ok(cold.chapters.every((ch) => ch.text === ''))
  cold.chapters[1].title = '改题'
  await save(page, cold, 13)
  p.chapters[1].title = '改题'
  assert.deepEqual(await load(page), { projects: [p], rev: 14 })
  const wrong = { ...cold, id: 'other' }
  await assert.rejects(save(page, wrong, 14), /载入/)
  assert.deepEqual(await load(page), { projects: [p], rev: 14 })
})

test('A million-character book loads referenced chapters on demand and exports all text', async (t) => {
  const { page, project } = await fixture(t)
  const report = await page.evaluate(async (p) => {
    p.books.push({ id: 'other', title: '外传' })
    p.chapters = Array.from({ length: 125 }, (_, i) => ({
      ...p.chapters[0],
      id: 'c' + i,
      bookId: i === 124 ? 'other' : 'book',
      text: '海🌊'.repeat(4096) + '\n' + i,
    }))
    p.clues.push({ id: 'f', title: '潮声', note: '', chapterId: 'c11', quote: '海🌊' })
    await store.saveProject(p, 0)
    const reads = []
    const get = IDBObjectStore.prototype.get
    const all = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'chapters') reads.push(key[1])
      return get.call(this, key)
    }
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'chapters') reads.push('*')
      return all.apply(this, args)
    }
    const messages = []
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (job, ...args) {
      if (job.content) messages.push(JSON.stringify(job.content).length)
      return send.call(this, job, ...args)
    }
    localStorage.setItem('ocera:chapter:p1book', 'c77')
    const lib = await import('/library.js')
    await lib.init()
    const start = reads.slice().sort()
    const count = () => lib.current('p1').chapters.filter(lib.isLoaded).length
    const opened = count()
    const words = lib.current('p1').chapters.reduce((total, ch) => total + lib.chapterWords(ch), 0)
    let guarded = false
    try {
      lib.putText('p1', 'c2', '', 0)
    } catch {
      guarded = true
    }
    for (let i = 0; i < 10; i++) {
      const text = '第' + i + '次修改'
      lib.putText('p1', 'c77', text, text.length)
    }
    await lib.flush()
    const updated = '舟行海上'
    lib.putText('p1', 'c77', updated, 4)
    await lib.flush()
    p.chapters[77].text = updated
    const next = await lib.ensureChapter('p1', 'c2')
    const switched = count()
    const restored = await store.unpack(await store.pack(next))
    const matches = (data) => data.chapters.every((ch, i) => ch.text === p.chapters[i].text)
    await lib.ensureBook('p1', 'book')
    const book = count()
    await lib.ensureProject('p1')
    return {
      start,
      opened,
      words,
      guarded,
      switched,
      book,
      total: count(),
      exported: matches(restored),
      hydrated: matches(lib.current('p1')),
      workerJobs: messages.length,
      lastMessage: messages.at(-1),
    }
  }, project)
  assert.deepEqual(report.start, ['c11', 'c77'])
  assert.equal(report.opened, 2)
  assert.equal(report.words, 1_024_000 + 10 + 90 * 2 + 25 * 3)
  assert.equal(report.guarded, true)
  assert.equal(report.switched, 3)
  assert.equal(report.book, 124)
  assert.equal(report.total, 125)
  assert.ok(report.exported && report.hydrated)
  assert.ok(report.workerJobs >= 2 && report.lastMessage < 5000)
  assert.equal(page.workers().length, 1)
})

test('Concurrent edits preserve complete drafts in both conflict copies', async (t) => {
  const { page, tab, project } = await fixture(t)
  await save(page, project, 0)
  const second = await tab()
  for (const view of [page, second]) {
    await view.evaluate(async () => {
      window.lib = await import('/library.js')
      await lib.init()
    })
  }
  await page.evaluate(async () => {
    lib.putText('p1', 'c1', '第一窗口', 4)
    await lib.flush()
  })
  const result = await second.evaluate(async () => {
    lib.putText('p1', 'c1', '第二窗口', 4)
    try {
      await lib.flush()
    } catch (error) {
      const copy = await lib.resolveConflict()
      return { conflict: error.message, id: copy.id }
    }
    throw Error('No concurrent writes detected')
  })
  assert.match(result.conflict, /窗口/)
  assert.notEqual(result.id, project.id)
  const { projects } = await load(page)
  assert.equal(projects.length, 2)
  assert.deepEqual(
    projects.find((p) => p.id === project.id).chapters.map((c) => c.text),
    ['第一窗口', '水声 1', '水声 2'],
  )
  assert.deepEqual(
    projects.find((p) => p.id === result.id).chapters.map((c) => c.text),
    ['第二窗口', '水声 1', '水声 2'],
  )
})

test('Imports load chapters on demand and still save and export without workers', async (t) => {
  const { page, project } = await fixture(t)
  const result = await page.evaluate(async (data) => {
    window.Worker = class {
      constructor() {
        throw Error('blocked')
      }
    }
    const lib = await import('/library.js')
    await lib.init()
    await lib.insert(data)
    const first = lib.current(data.id)
    const loaded = first.chapters.filter(lib.isLoaded).map((ch) => ch.id)
    const pendingRead = lib.ensureChapter(data.id, 'c2')
    lib.putText(data.id, 'c1', '边读边写', 4)
    await pendingRead
    await lib.flush()
    const current = lib.current(data.id)
    return {
      loaded,
      now: current.chapters.filter(lib.isLoaded).map((ch) => ch.id),
      project: await store.unpack(await store.pack(current)),
    }
  }, project)
  assert.deepEqual(result.loaded, ['c1'])
  assert.deepEqual(result.now, ['c1', 'c2'])
  assert.deepEqual(
    result.project.chapters.map((ch) => ch.text),
    ['边读边写', '水声 1', '水声 2'],
  )
  const saved = (await load(page)).projects.find((p) => p.id === project.id)
  assert.deepEqual(saved.chapters, result.project.chapters)
})

test('Cross-window updates broadcast revisions only and preserve independent navigation', async (t) => {
  const { page, tab, project } = await fixture(t)
  await save(page, project, 0)
  const reader = await tab()
  for (const view of [reader, page]) {
    await view.evaluate(async () => {
      window.lib = await import('/library.js')
      await lib.init()
    })
  }
  await reader.evaluate(async () => {
    await lib.ensureChapter('p1', 'c2')
    lib.local.write('chapter:p1book', 'c2')
    window.messages = []
    window.listener = new BroadcastChannel('ocera:revision')
    listener.onmessage = ({ data }) => messages.push(data)
    window.reads = []
    const original = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'chapters') reads.push(key[1])
      return original.call(this, key)
    }
  })
  await page.evaluate(async () => {
    lib.local.write('chapter:p1book', 'c1')
    const p = await lib.ensureChapter('p1', 'c2')
    lib.put({
      ...p,
      chapters: p.chapters.map((ch) => (ch.id === 'c2' ? { ...ch, text: '潮声渐远' } : ch)),
      clues: [{ id: 'q', title: '潮声', note: '', chapterId: 'c3', quote: '水声' }],
    })
    await lib.flush()
  })
  await reader.waitForFunction(() => messages.length)
  assert.deepEqual(
    await reader.evaluate(() => ({
      messages,
      reads,
      text: lib.current('p1').chapters[1].text,
    })),
    { messages: [2], reads: [], text: '水声 1' },
  )
  await reader.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await reader.waitForFunction(() => lib.current('p1').chapters[1].text === '潮声渐远')
  assert.deepEqual(
    await reader.evaluate(() => ({
      reads: reads.sort(),
      loaded: lib
        .current('p1')
        .chapters.filter(lib.isLoaded)
        .map((ch) => ch.id),
      shared: lib.local.read('chapter:p1book'),
    })),
    { reads: ['c2', 'c3'], loaded: ['c2', 'c3'], shared: 'c1' },
  )
  await reader.evaluate(async () => {
    lib.putText('p1', 'c2', '已接续编辑', 5)
    await lib.flush()
  })
  assert.equal((await load(page)).projects[0].chapters[1].text, '已接续编辑')
})

test('Idle refresh avoids active drafts, dialogs, focused inputs and recent interactions', async (t) => {
  const { page, tab, project } = await fixture(t)
  await save(page, project, 0)
  const reader = await tab()
  await reader.evaluate(async () => {
    window.BroadcastChannel = undefined
    window.lib = await import('/library.js')
    await lib.init()
    window.pending = true
    lib.registerDraftGuard(() => pending)
    window.resume = () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    window.scans = 0
    const original = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'chapterIndex') scans++
      return original.apply(this, args)
    }
  })
  project.chapters[0].text = '异地修改'
  await save(page, project, 1)
  assert.equal(
    await reader.evaluate(async () => {
      resume()
      pending = false
      const dialog = document.createElement('dialog')
      document.body.append(dialog)
      dialog.showModal()
      resume()
      dialog.close()
      dialog.remove()
      for (const tag of ['input', 'textarea', 'div']) {
        const node = document.createElement(tag)
        if (tag === 'div') node.contentEditable = 'true'
        document.body.append(node)
        node.focus()
        resume()
        node.remove()
      }
      await store.readRevision()
      await store.readRevision()
      return scans
    }),
    0,
  )
  assert.equal(
    await reader.evaluate(async () => {
      resume()
      window.dispatchEvent(new Event('pointerdown'))
      await store.readRevision()
      await store.readRevision()
      return lib.current('p1').chapters[0].text
    }),
    '水声 0',
  )
  await reader.evaluate(() => resume())
  await reader.waitForFunction(() => lib.current('p1').chapters[0].text === '异地修改')
  project.chapters[0].deleted = Date.now()
  await save(page, project, 2)
  assert.deepEqual(
    await reader.evaluate(async () => {
      resume()
      for (let i = 0; i < 5; i++) await store.readRevision()
      return { scans, deleted: !!lib.current('p1').chapters[0].deleted }
    }),
    { scans: 2, deleted: false },
  )
})

test('Uncommitted drafts block exit and emergency exports use the latest queued version', async (t) => {
  const { page, project } = await fixture(t)
  await save(page, project, 0)
  await save(page, { ...project, id: 'private', private: true }, 1)
  const result = await page.evaluate(async () => {
    window.Worker = undefined
    const lib = await import('/library.js')
    await lib.init()
    lib.registerDraftGuard(() => true)
    const blocked = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    lib.registerDraftGuard(() => false)
    const transaction = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === 'readwrite') throw new DOMException('quota', 'QuotaExceededError')
      return transaction.apply(this, args)
    }
    lib.putText('p1', 'c1', '旧稿', 2)
    lib.putText('p1', 'c1', '最新稿', 3)
    lib.put({ ...lib.current('private'), name: '另一项目' })
    await lib.flush().catch(() => {})
    const saved = await store.unpack(await lib.emergencyBackup('p1'))
    const refused = await lib.emergencyBackup('private').catch((e) => e.message)
    return {
      blocked,
      ids: lib.pendingProjects().map((p) => p.id),
      text: saved.chapters.map((c) => c.text),
      refused,
    }
  })
  assert.deepEqual(result, {
    blocked: true,
    ids: ['p1', 'private'],
    text: ['最新稿', '水声 1', '水声 2'],
    refused: '私密项目不能下载备份',
  })
})

test('Remote deletion requires confirmation and rescue copies remain private', async (t) => {
  const { page, tab, project } = await fixture(t)
  project.clues = [{ id: 'q', title: '伏笔', note: '', chapterId: 'c2', quote: '' }]
  await save(page, project, 0)
  await page.evaluate(async () => {
    window.lib = await import('/library.js')
    await lib.init()
  })
  await (await tab()).evaluate(() => store.removeProject('p1', 1))
  const result = await page.evaluate(async () => {
    lib.putText('p1', 'c1', '已抢救', 3)
    await lib.flush().catch(() => {})
    let message
    await lib.resolveConflict((warning) => {
      message = warning
      return false
    })
    const pending = lib.pendingProjects()[0].chapters[0].text
    const copy = await lib.resolveConflict(() => true)
    return { message, pending, copy: store.validateProject(copy) }
  })
  assert.match(result.message, /2 章/)
  assert.equal(result.pending, '已抢救')
  assert.equal(result.copy.private, true)
  assert.equal(result.copy.clues.length, 0)
  assert.deepEqual(
    result.copy.chapters.map((c) => c.text),
    ['已抢救'],
  )
  assert.deepEqual((await load(page)).projects, [result.copy])
})
