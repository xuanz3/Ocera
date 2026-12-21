// node --test tests/journal-browser.cjs. All source comes from memory,
// the draft and windows live in a new disposable profile, with no server.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { buildSync } = require('esbuild')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const compile = (contents) =>
  buildSync({
    stdin: { contents, resolveDir: resolve(__dirname, '../src'), loader: 'tsx' },
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    loader: { '.css': 'empty' },
  }).outputFiles[0].text
const code = compile(`export * from './storage'
export * from './draft'
export * from './library'
export * from './RecoveryPresence'
import {Recovery} from './Recovery'
import {createRoot} from 'react-dom/client'
export function show(){createRoot(document.getElementById('root')).render(<Recovery/>)}
`)
const worker = compile("import './storage.worker'")
let browser
before(async () => {
  const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  browser = await chromium.launch({ headless: true, ...launch })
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
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://ocera.invalid') {
      errors.push(url.origin)
      return route.abort()
    }
    return url.pathname === '/'
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' })
      : route.fulfill({ contentType: 'text/javascript', body: url.pathname === '/entry.js' ? code : worker })
  })
  async function tab(create = false) {
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('https://ocera.invalid/')
    await page.evaluate(async (first) => {
      // Stop the regular save timers and page close hooks in this synthetic
      // profile to reproduce abrupt termination after an IDB log write.
      const native = window.setTimeout
      window.setTimeout = (fn, delay, ...args) =>
        delay === 95 || delay === 320 ? 0 : native(fn, delay, ...args)
      for (const event of ['pagehide', 'beforeunload', 'focusout', 'visibilitychange'])
        window.addEventListener(event, (e) => e.stopImmediatePropagation(), true)
      window.app = await import('/entry.js')
      if (first) {
        const project = {
          id: 'p',
          name: '风景',
          modified: 1,
          books: [{ id: 'b', title: '江上' }],
          chapters: ['a', 'b'].map((id) => ({
            id,
            bookId: 'b',
            title: id,
            volume: '甲',
            text: id === 'a' ? '海'.repeat(100000) : '小河',
            time: '',
            outline: '',
            people: [],
            placeId: '',
            modified: 1,
          })),
          people: [],
          events: [],
          clues: [],
          relations: [],
          places: [],
        }
        await app.saveProject(project, 0)
      }
      await app.init()
      window.entries = async () => {
        const request = (req) =>
          new Promise((r, j) => {
            req.onsuccess = () => r(req.result)
            req.onerror = () => j(req.error)
          })
        const db = await request(indexedDB.open('ocera'))
        try {
          return await request(db.transaction('recovery').objectStore('recovery').getAll())
        } finally {
          db.close()
        }
      }
      window.draft = (text) => {
        const old = app.current('p').chapters[0].text
        app.stage('p', 'a', old + text, text.length, {
          from: old.length,
          to: old.length + text.length,
          rebuild: false,
        })
      }
      window.previews = async () => app.listRecovery(await app.activeOwners())
    }, create)
    return page
  }
  const page = await tab(true)
  return { page, tab }
}
test('Large chapters journal only changes and clear acknowledged edits after commit', async (t) => {
  const { page } = await fixture(t)
  const result = await page.evaluate(async () => {
    let text = app.current('p').chapters[0].text
    const start = performance.now()
    for (let i = 0; i < 48; i++) {
      const from = text.length
      text += '日'
      app.stage('p', 'a', text, 1, { from, to: from + 1, rebuild: false })
    }
    const elapsed = performance.now() - start
    const rows = await entries()
    const size = JSON.stringify(rows).length
    const journal = await app.listRecovery(new Set())
    const local = JSON.stringify(localStorage)
    const packed = await app.pack(app.current('p'))
    app.commitDraft()
    await app.flush()
    return {
      elapsed,
      count: rows.length,
      size,
      replayed: journal[0]?.text === text,
      leak: local.includes('日'.repeat(5)) || packed.includes('日'.repeat(5)),
      after: (await entries()).length,
      stored: (await app.loadAll()).projects[0].chapters[0].text === text,
    }
  })
  t.diagnostic(
    '48 edits, input handlers ' + result.elapsed.toFixed(1) + ' ms, log ' + result.size + ' characters',
  )
  assert.equal(result.count, 49)
  assert.ok(result.size < 5000)
  assert.equal(result.replayed, true)
  assert.equal(result.leak, false)
  assert.equal(result.after, 0)
  assert.equal(result.stored, true)
})

test('Active drafts stay hidden until interruption and recover as private copies', async (t) => {
  const { page, tab } = await fixture(t)
  const second = await tab()
  await page.evaluate(async () => {
    draft('未提交的稿件')
    await entries()
  })
  assert.equal(await second.evaluate(async () => (await previews()).length), 0)
  await second.evaluate(async () => {
    app.putText('p', 'a', '另一窗口的新稿', 7)
    await app.flush()
  })
  await page.close({ runBeforeUnload: false })
  await second.evaluate(() => app.show())
  await second.getByRole('button', { name: /检查暂存稿/ }).click()
  const dialog = second.getByRole('dialog')
  await dialog.getByText('另一窗口的新稿', { exact: false }).first().waitFor()
  await dialog.getByText('未提交的稿件', { exact: false }).first().waitFor()
  assert.equal(await second.evaluate(async () => (await app.loadAll()).projects.length), 1)
  await dialog.getByRole('button', { name: '另存为私密副本' }).click()
  await dialog.waitFor({ state: 'detached' })
  const projects = await second.evaluate(async () => (await app.loadAll()).projects)
  const copy = projects.find((p) => p.id !== 'p')
  assert.equal(projects.find((p) => p.id === 'p').chapters[0].text, '另一窗口的新稿')
  assert.equal(copy.private, true)
  assert.equal(copy.chapters[0].text, '海'.repeat(100000) + '未提交的稿件')
  assert.equal(await second.evaluate(async () => (await entries()).length), 0)
})

test('Trash, restore and removal prevent late writes from reviving orphaned journals', async (t) => {
  const { page, tab } = await fixture(t)
  const second = await tab()
  await page.evaluate(async () => {
    draft('即将删除')
    await entries()
  })
  await second.evaluate(async () => {
    const p = app.current('p')
    app.put({ ...p, chapters: p.chapters.map((c) => (c.id === 'a' ? { ...c, deleted: Date.now() } : c)) })
    await app.flush()
    app.put(p)
    await app.flush()
  })
  const stale = await page.evaluate(async () => {
    const added = await app.appendJournal(
      { project: 'p', chapter: 'a', owner: app.owner, batch: 9 },
      { step: 1, start: 0, cut: 0, add: '旧稿', length: 100000 },
      { revision: 1, seed: '海'.repeat(100000), clean: true },
    )
    return { added, rows: (await entries()).length }
  })
  assert.deepEqual(stale, { added: false, rows: 0 })
  await second.evaluate(async () => {
    draft('待删除项目')
    await entries()
    await app.removeProject('p', await app.readRevision())
  })
  assert.equal(await page.evaluate(async () => (await entries()).length), 0)
})

test('Failed concurrent writes preserve journals until the conflict copy is saved', async (t) => {
  const { page, tab } = await fixture(t)
  const second = await tab()
  await page.evaluate(async () => {
    draft('保留')
    await entries()
  })
  await second.evaluate(async () => {
    app.putText('p', 'a', '已保存', 3)
    await app.flush()
  })
  await page.evaluate(async () => {
    app.commitDraft()
    await app.flush().catch(() => {})
  })
  assert.ok(await page.evaluate(async () => (await entries()).length > 0))
  const result = await page.evaluate(async () => {
    const cp = await app.resolveConflict()
    await app.ensureChapter(cp.id, 'b')
    app.stage(cp.id, 'a', '新甲', -100000)
    app.stage(cp.id, 'b', '新乙', 0)
    app.commitDraft()
    await app.flush()
    const projects = (await app.loadAll()).projects
    return {
      rows: (await entries()).length,
      first: projects.find((p) => p.id === 'p').chapters[0].text,
      second: projects.find((p) => p.id === cp.id).chapters.map((c) => c.text),
    }
  })
  assert.deepEqual(result, { rows: 0, first: '已保存', second: ['新甲', '新乙'] })
})

test('Aborted saves remain previewable and retries commit journal and text together', async (t) => {
  const { page } = await fixture(t)
  const result = await page.evaluate(async () => {
    draft('保留前稿')
    const [header] = await entries()
    const p = app.current('p')
    const next = {
      ...p,
      chapters: p.chapters.map((c) => (c.id === 'a' ? { ...c, text: c.text + '保留前稿' } : c)),
    }
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args)
      if (this.name === 'projects') request.addEventListener('success', () => this.transaction.abort())
      return request
    }
    let rejected = false
    try {
      await app.saveProject(next, 1, undefined, header)
    } catch {
      rejected = true
    } finally {
      IDBObjectStore.prototype.put = original
    }
    const pending = await app.listRecovery(new Set())
    const version = await app.readRevision()
    app.commitDraft()
    await app.flush()
    return {
      rejected,
      version,
      canRead: pending[0]?.text.endsWith('保留前稿'),
      after: (await entries()).length,
      stored: (await app.loadAll()).projects[0].chapters[0].text.endsWith('保留前稿'),
    }
  })
  assert.deepEqual(result, { rejected: true, version: 1, canRead: true, after: 0, stored: true })
})

test('Discarding one draft leaves recovery data from other windows intact', async (t) => {
  const { page, tab } = await fixture(t)
  const second = await tab()
  await page.evaluate(async () => {
    draft('第一稿')
    await entries()
  })
  await second.evaluate(async () => {
    draft('第二稿')
    await entries()
  })
  await Promise.all([page.close(), second.close()])
  const reopened = await tab()
  await reopened.evaluate(() => app.show())
  await reopened.getByRole('button', { name: '检查暂存稿（2）' }).click()
  await reopened.getByRole('button', { name: '清除暂存', exact: true }).click()
  assert.equal(await reopened.evaluate(async () => (await previews()).length), 2)
  await reopened.getByRole('button', { name: '确认清除暂存稿' }).click()
  await reopened.getByRole('button', { name: '检查暂存稿（1）' }).waitFor()
  const remaining = await reopened.evaluate(async () => (await previews())[0].text)
  assert.ok(remaining.endsWith('第一稿'))
  assert.equal(await reopened.evaluate(async () => (await app.loadAll()).projects.length), 1)
})

test('Version 3 migration preserves projects, references and snapshots', async (t) => {
  const { page, tab } = await fixture(t)
  const saved = await page.evaluate(() => app.loadAll())
  await page.close()
  const next = await tab()
  // Use a second database name in the same disposable context to stage a
  // true v3 layout, then redirect the imported storage module to that fixture.
  await next.evaluate(async ({ projects, rev }) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('old-ocera', 3)
      req.onupgradeneeded = () => {
        const db = req.result
        const { chapters, ...header } = projects[0]
        db.createObjectStore('projects', { keyPath: 'id' }).put({
          ...header,
          chapterIds: chapters.map((c) => c.id),
        })
        db.createObjectStore('meta').put(rev, 'revision')
        db.createObjectStore('history').put([{ text: '曾经', title: '过去', date: 2 }], ['p', 'a'])
        db.createObjectStore('attachments', { keyPath: ['projectId', 'slot'] })
        const bodies = db.createObjectStore('chapters', { keyPath: ['projectId', 'chapter.id'] })
        const index = db.createObjectStore('chapterIndex', { keyPath: ['projectId', 'chapter.id'] })
        for (const chapter of chapters) {
          const row = { projectId: 'p', chapter, bodyRev: rev }
          bodies.put(row)
          index.put({
            ...row,
            chapter: {
              ...chapter,
              text: '',
              deferred: { projectId: 'p', id: chapter.id, words: chapter.text.length, revision: rev },
            },
          })
        }
      }
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
    const open = indexedDB.open.bind(indexedDB)
    indexedDB.open = (name, version) => open(name === 'ocera' ? 'old-ocera' : name, version)
    window.upgraded = await import('/entry.js?migration')
  }, saved)
  assert.deepEqual(await next.evaluate(() => upgraded.loadAll()), saved)
  assert.equal(await next.evaluate(async () => (await upgraded.getHistory('p', 'a'))[0].text), '曾经')
  assert.deepEqual(await next.evaluate(() => upgraded.listRecovery(new Set())), [])
})
