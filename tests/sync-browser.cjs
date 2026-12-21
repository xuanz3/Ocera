// Run directly with node --test tests/sync-browser.cjs. Two isolated Chrome
// processes, real WebRTC, all application modules served from memory.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const { resolve } = require('node:path')
const dir = resolve(__dirname, '../src')
function bundle(contents) {
  return buildSync({
    stdin: { contents, resolveDir: dir, loader: 'tsx' },
    bundle: true,
    format: 'esm',
    write: false,
    target: 'es2022',
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text
}
const entry = bundle(`export * from './library'
export * from './syncPeer'
export * from './storage'
import {createRoot} from 'react-dom/client'
import {Sync} from './Sync'
import {Versions} from './ChapterTools'
import {current} from './library'
const root=createRoot(document.getElementById('root'))
export function historyDialog(){const p=current('demo');root.render(<Versions p={p} bookId="b" at={p.chapters[0]} list={p.chapters} go={()=>{}} close={()=>root.render(null)}/>)}
export function show(){root.render(<Sync p={current('demo')} close={()=>root.render(null)}/>)}`)
const worker = bundle("import './storage.worker.ts'")
async function device(t) {
  const executable = process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' }
  const browser = await chromium.launch({ headless: true, ...executable })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(async () => {
    await browser.close()
    assert.deepEqual(errors, [])
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://ocera.invalid') {
      errors.push(url.origin)
      return route.abort()
    }
    if (url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' })
    return route.fulfill({
      contentType: 'text/javascript',
      body: url.pathname === '/entry.js' ? entry : worker,
    })
  })
  page.setDefaultTimeout(15000)
  await page.goto('https://ocera.invalid/')
  await page.evaluate(async () => {
    window.app = await import('/entry.js')
    const project = {
      id: 'demo',
      name: '观海',
      modified: 1,
      books: [
        {
          id: 'b',
          title: '海',
          notes: '笔记',
          volumeNotes: { 上卷: '停泊' },
          synopsis: '梗概',
          terms: [{ name: '舟', kind: '名词', description: '船' }],
        },
      ],
      chapters: ['a', 'b'].map((id) => ({
        id,
        bookId: 'b',
        title: id,
        volume: '上卷',
        time: '',
        outline: '',
        people: [],
        placeId: '',
        modified: 1,
        text: id.repeat(75000),
      })),
      people: [],
      places: [],
      events: [],
      relations: [],
      clues: [],
    }
    await app.saveProject(project, 0)
    await app.init()
    window.sizes = []
    const send = RTCDataChannel.prototype.send
    RTCDataChannel.prototype.send = function (packet) {
      if (typeof packet === 'string' && packet.startsWith('{')) sizes.push(JSON.parse(packet).size)
      return send.call(this, packet)
    }
    app.show()
  })
  return page
}
const button = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function connect(a, b) {
  await button(a, '发起当前项目同步')
  const offer = await a.getByLabel('邀请代码', { exact: true }).inputValue()
  await button(b, '接收新副本')
  await b.getByLabel('粘贴发起设备的邀请代码').fill(offer)
  await button(b, '生成应答码')
  const answer = await b.getByLabel('应答码', { exact: true }).inputValue()
  await a.getByLabel('粘贴另一台设备的应答码').fill(answer)
  await button(a, '连接两台设备')
  await Promise.all([a, b].map((page) => page.locator('output').waitFor()))
  assert.equal(await a.locator('output').textContent(), await b.locator('output').textContent())
  await button(a, '两端一致，确认同步')
  assert.equal(await a.evaluate(() => sizes.length), 0)
  await button(b, '两端一致，确认同步')
  await version([a, b], 1)
  for (const page of [a, b]) await button(page, '继续写作')
  return b.evaluate(async () => (await app.loadAll()).projects.find((p) => p.id !== 'demo').id)
}
const version = (pages, n) =>
  Promise.all(pages.map((page) => page.waitForFunction((n) => app.getSync().version === n, n)))
const edit = (page, id, text) =>
  page.evaluate(
    async ([id, text]) => {
      app.putText(id, 'a', text, text.length)
      await app.flush()
    },
    [id, text],
  )
const body = (page, id) =>
  page.evaluate(async (id) => (await app.loadAll()).projects.find((p) => p.id === id).chapters[0].text, id)
test('Two devices sync independent copies and preserve conflicts after closing the dialog', async (t) => {
  const [a, b] = await Promise.all([device(t), device(t)])
  const copy = await connect(a, b)
  assert.notEqual(copy, 'demo')
  assert.equal(await body(b, copy), 'a'.repeat(75000))
  await b.evaluate(() => document.body.appendChild(document.createElement('textarea')).focus())
  await edit(a, 'demo', '初稿')
  await b.waitForFunction(() => app.getSync().message.includes('等待本机结束输入'))
  assert.equal(await body(b, copy), 'a'.repeat(75000))
  await b.evaluate(() => document.activeElement.blur())
  await version([a, b], 2)
  assert.equal(await body(b, copy), '初稿')
  assert.equal(await body(b, 'demo'), 'a'.repeat(75000))
  const sizes = await a.evaluate(() => sizes)
  assert.ok(sizes[0] > 150000 && sizes[1] < 2000)
  await edit(b, copy, '来自另一端')
  await version([a, b], 3)
  assert.equal(await body(a, 'demo'), '来自另一端')
  await Promise.all([edit(a, 'demo', '台式机修改'), edit(b, copy, '笔记本修改')])
  await Promise.all([a, b].map((p) => p.waitForFunction(() => app.getSync().phase === 'error')))
  assert.equal(await body(a, 'demo'), '台式机修改')
  assert.equal(await body(b, copy), '笔记本修改')
})
test('Private projects stop sending updates and connections can close explicitly', async (t) => {
  const [a, b] = await Promise.all([device(t), device(t)])
  const id = await connect(a, b)
  await a.evaluate(async () => {
    app.put({ ...app.current('demo'), private: true })
    await app.flush()
  })
  await a.waitForFunction(() => app.getSync().phase === 'error')
  assert.equal(await a.evaluate(() => sizes.length), 1)
  assert.equal(await body(b, id), 'a'.repeat(75000))
  await b.evaluate(() => app.stopSync())
  assert.equal(await b.evaluate(() => app.getSync().phase), 'idle')
})
test('Burst edits and large deletions snapshot earlier drafts and preserve book extensions', async (t) => {
  const a = await device(t)
  const result = await a.evaluate(async () => {
    const start = app.current('demo').chapters[0].text
    for (const n of [200, 400, 600]) {
      app.putText('demo', 'a', start + '霞'.repeat(n), start.length + n)
      await app.flush()
    }
    const old = (await app.getHistory('demo', 'a'))[0].text
    app.putText('demo', 'a', start + '霞'.repeat(500), start.length + 500)
    await app.flush()
    const dropped = (await app.getHistory('demo', 'a'))[0].text
    const p = await app.unpack(await app.pack(app.current('demo')))
    return { delta: old.length - start.length, prior: dropped.length - start.length, book: p.books[0] }
  })
  assert.equal(result.delta, 400)
  assert.equal(result.prior, 600)
  assert.equal(result.book.volumeNotes['上卷'], '停泊')
  assert.equal(result.book.terms[0].description, '船')
})

test('History navigation restores a passage and keeps the previous full draft', async (t) => {
  const page = await device(t)
  const before = '日出\n海鸟盘旋\n旧船'
  const now = '日落\n海鸟盘旋\n新船'
  await edit(page, 'demo', before)
  await page.evaluate(async (text) => {
    app.putText('demo', 'a', text, 8, 'a')
    await app.flush()
    app.historyDialog()
  }, now)
  await button(page, '下一处')
  assert.equal(await page.locator('.revision mark').first().innerText(), '旧')
  await button(page, '仅恢复此处')
  await page.evaluate(() => app.flush())
  assert.equal(await body(page, 'demo'), '日落\n海鸟盘旋\n旧船')
  assert.equal(await page.evaluate(async () => (await app.getHistory('demo', 'a'))[0].text), now)
})
