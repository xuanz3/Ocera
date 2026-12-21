// Example: OCERA_URL=http://127.0.0.1:4190/ OCERA_BENCH_OUT=baseline.json node tests/latency.cjs
// Uses fresh temporary Chrome profiles. Optional JSON is written only under test-results/benchmarks.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const { writeFile, mkdir } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')

const url = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(
  ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname),
)
const launch = {
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
}
const samples = Number(process.env.OCERA_KEYS || 80)
const gap = Number(process.env.OCERA_INTERVAL_MS || 45)
assert.ok(Number.isInteger(samples) && samples >= 20 && samples <= 1000)
assert.ok(Number.isInteger(gap) && gap >= 10 && gap <= 1000)
const characters = 'qwertyuiopasdfghjklzxcvbnm'.repeat(Math.ceil(samples / 26)).slice(0, samples)
const chapters = Array.from({ length: 10 }, (_, i) => ({
  title: '第' + (i + 1) + '章 北海行记',
  text:
    Array.from({ length: 1000 }, (_, line) => {
      const sentence =
        '北风捎来一封信，远处的灯塔即将在雪中点亮。写信的人没有留下名字，只画了一条从渡口穿过森林的小路。'
      return ('航次' + (i + 1) + '，记录' + (line + 1) + '。' + sentence.repeat(3)).slice(0, 100)
    }).join('\n') + (i < 9 ? '\n' : ''),
}))
for (const c of chapters) assert.equal(c.text.replace(/\s/g, '').length, 100000)
const manuscript = Buffer.from(chapters.map((c) => c.title + '\n' + c.text).join(''), 'utf8')
const round = (v) => Math.round(v * 100) / 100
const percentile = (values, q) => round([...values].sort((a, b) => a - b)[Math.ceil(values.length * q) - 1])
const stats = (values) => ({
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  max: round(Math.max(...values)),
})
const button = (p, name) => p.getByRole('button', { name, exact: true })

async function files(page) {
  const direct = page.locator('[aria-label="导入与备份"]')
  if (await direct.isVisible()) await direct.click()
  else {
    await button(page, '我的书架').first().click()
    await button(page, '导入与备份').click()
  }
  const dialog = page.getByRole('dialog', { name: '导入与备份' })
  await dialog.waitFor()
  return dialog
}

// Installed before the app script for cold navigation, and just before the triggering
// UI action for TXT import and on-demand chapter opening. No observer runs while typing.
function watchEditor({ event, title } = {}) {
  window.benchOpen = null
  function start() {
    const from = event ? performance.now() : 0
    const observer = new MutationObserver(check)
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    })
    check()
    function check() {
      const editor = document.querySelector('.ProseMirror[contenteditable=true]')
      if (!editor?.firstChild || (title && editor.getAttribute('aria-label') !== title)) return
      observer.disconnect()
      const dom = performance.now() - from
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          window.benchOpen = { domMs: dom, twoFramesMs: performance.now() - from }
        }),
      )
    }
  }
  if (event) window.addEventListener(event, start, { once: true, capture: true })
  else start()
}

async function editorReady(page) {
  await page.waitForFunction(() => !!window.benchOpen)
  return page.evaluate(() => ({
    domMs: +window.benchOpen.domMs.toFixed(2),
    twoFramesMs: +window.benchOpen.twoFramesMs.toFixed(2),
  }))
}

// Browser-clock probes only. Keyboard events are trusted Playwright key presses,
// one keydown and one beforeinput per character, with no synthetic DOM input.
function beginProbe(calibrate) {
  const keys = [],
    timings = [],
    longTasks = []
  let drops = 0
  const appendEvents = (entries) => {
    for (const e of entries)
      if (e.name === 'keydown' || e.name === 'beforeinput')
        timings.push({
          name: e.name,
          at: e.startTime,
          duration: e.duration,
        })
  }
  const events = new PerformanceObserver((list, _, options) => {
    drops += options?.droppedEntriesCount || 0
    appendEvents(list.getEntries())
  })
  events.observe({ type: 'event', durationThreshold: 16 })
  const appendTasks = (entries) => {
    for (const e of entries) longTasks.push({ at: e.startTime, duration: e.duration })
  }
  const tasks = new PerformanceObserver((list) => appendTasks(list.getEntries()))
  tasks.observe({ type: 'longtask' })
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isTrusted) keys.push({ key: e.key, down: e.timeStamp })
    },
    options,
  )
  window.addEventListener(
    'beforeinput',
    (e) => {
      const now = performance.now()
      if (!e.isTrusted) return
      const item = keys.at(-1)
      item.text = e.data
      item.before = e.timeStamp
      item.begin = now
      requestAnimationFrame(() => {
        item.frame = performance.now()
      })
      if (calibrate && e.data === 'z') {
        // The sole intentional delay is in an independent blank calibration page.
        const end = performance.now() + 80
        while (performance.now() < end) {}
      }
    },
    options,
  )
  window.finishProbe = () => {
    controller.abort()
    appendEvents(events.takeRecords())
    appendTasks(tasks.takeRecords())
    events.disconnect()
    tasks.disconnect()
    return { keys, timings, longTasks, drops }
  }
}

function paintStats(keys, field) {
  // Report bounds over ALL physical keys, including short events Chrome omits.
  // Observed values are rounded to 8 ms; include 12..20 ms for an observed 16.
  const durations = keys.map((k) => k[field])
  const reported = durations.filter((d) => d != null)
  const low = durations.map((d) => (d == null ? 0 : Math.max(0, d - 4)))
  const high = durations.map((d) => (d == null ? 16 : d + 4))
  const bounds = (q) => [percentile(low, q), percentile(high, q)]
  return {
    total: keys.length,
    reported: reported.length,
    unreported: keys.length - reported.length,
    p50: bounds(0.5),
    p95: bounds(0.95),
    max: bounds(1),
  }
}

async function probe(page, text, calibrate = false) {
  await page.evaluate(beginProbe, calibrate)
  for (const ch of text) {
    const start = performance.now()
    await page.keyboard.press(ch)
    await pause(Math.max(0, (calibrate ? 100 : gap) - (performance.now() - start)))
  }
  await page.waitForFunction(() => !!window.finishProbe)
  // Allow paint delivery and observer batching before reading the final entries.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await pause(400)
  const { keys, timings, longTasks, drops } = await page.evaluate(() => window.finishProbe())
  assert.equal(drops, 0, 'Event Timing dropped entries. Cannot estimate fast keys for this run.')
  assert.equal(keys.length, text.length)
  assert.equal(keys.map((k) => k.key).join(''), text)
  assert.equal(keys.map((k) => k.text).join(''), text)
  for (const k of keys) {
    assert.ok(Number.isFinite(k.frame) && k.frame >= k.begin)
    k.rafMs = round(k.frame - k.begin)
  }
  for (const e of timings) {
    const stamp = e.name === 'keydown' ? 'down' : 'before'
    const matches = keys.filter((k) => Math.abs(k[stamp] - e.at) < 0.25)
    assert.equal(matches.length, 1, 'Expected exactly one keystroke per Event Timing timestamp')
    assert.equal(matches[0][e.name + 'Ms'], undefined)
    matches[0][e.name + 'Ms'] = e.duration
  }
  const start = keys[0].down
  const end = keys.at(-1).frame
  const activeTasks = longTasks.filter((t) => t.at < end && t.at + t.duration > start)
  return {
    count: keys.length,
    spanMs: round(end - start),
    observedSpacingMs: stats(keys.slice(1).map((k, i) => k.down - keys[i].down)),
    rafMs: stats(keys.map((k) => k.rafMs)),
    keydownPaintMs: paintStats(keys, 'keydownMs'),
    beforeinputPaintMs: paintStats(keys, 'beforeinputMs'),
    longTasks: {
      count: activeTasks.length,
      totalMs: round(activeTasks.reduce((n, t) => n + t.duration, 0)),
      maxMs: round(Math.max(0, ...activeTasks.map((t) => t.duration))),
      tasks: activeTasks,
    },
    trailingLongTasks: longTasks.filter((t) => t.at >= end),
    raw: keys,
  }
}

async function calibrate() {
  const browser = await chromium.launch(launch)
  try {
    const page = await browser.newPage()
    await page.setContent('<input id="calibration">')
    await page.locator('input').focus()
    const data = await probe(page, 'abcdefzghijk', true)
    const slow = data.raw.find((k) => k.key === 'z')
    const fast = data.raw.filter((k) => k.key !== 'z')
    const fastMedian = percentile(
      fast.map((k) => k.rafMs),
      0.5,
    )
    assert.ok(
      slow.rafMs >= 79 && slow.rafMs > fastMedian + 40,
      'The rAF probe missed the 80 ms calibration delay',
    )
    for (const field of ['keydownMs', 'beforeinputMs']) {
      assert.ok(
        slow[field] >= 76 && slow[field] > paintStats(fast, field).p50[1] + 32,
        'Paint timing calibration failed',
      )
    }
    assert.ok(data.longTasks.maxMs >= 79, 'Long task calibration failed')
    assert.ok(data.raw.every((k) => [k.keydownMs, k.beforeinputMs].every((v) => v == null || v % 8 === 0)))
    console.log(
      'Calibration passed. Normal rAF P50 ' +
        fastMedian +
        ' ms, with 80 ms of additional work ' +
        slow.rafMs +
        ' ms, keydown paint report ' +
        slow.keydownMs +
        ' ms',
    )
    return data
  } finally {
    await browser.close()
  }
}

async function caret(page, line) {
  await page.locator('.ProseMirror').evaluate((el, line) => {
    const paragraph = el.children[line]
    paragraph.scrollIntoView({ block: 'center', behavior: 'instant' })
    el.focus({ preventScroll: true })
    document.getSelection().collapse(paragraph.firstChild, 5)
  }, line)
  await pause(220)
  return page.evaluate((line) => {
    const selection = document.getSelection()
    const r = selection.getRangeAt(0).getBoundingClientRect()
    const box = document.querySelector('.paper-scroll').getBoundingClientRect()
    const p = document.querySelector('.ProseMirror').children[line]
    if (
      !p.contains(selection.focusNode) ||
      selection.focusOffset !== 5 ||
      r.top < box.top ||
      r.bottom > box.bottom ||
      r.height === 0
    )
      throw Error('The input position is outside the visible paragraphs')
    return {
      paragraph: line + 1,
      top: Math.round(r.top),
      scrollTop: Math.round(document.querySelector('.paper-scroll').scrollTop),
    }
  }, line)
}

async function verify(page, expected) {
  const actual = await page
    .locator('.ProseMirror')
    .evaluate((e) => Array.from(e.children, (p) => p.textContent).join('\n'))
  assert.ok(actual === expected, 'The visible chapter contains missing or reordered characters')
}

async function bench(name, options) {
  const errors = []
  const started = performance.now()
  const browser = await chromium.launch(launch)
  try {
    const context = await browser.newContext({ ...options, locale: 'zh-CN', acceptDownloads: true })
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
    await context.addInitScript(watchEditor)
    const initial = await context.newPage()
    const response = await initial.goto(url.href, { waitUntil: 'commit' })
    assert.equal(response.status(), 200)
    const coldShell = await editorReady(initial)
    const launchToShellMs = round(performance.now() - started)
    const script = await initial.evaluate(() => document.querySelector('script[type=module]')?.src)
    assert.ok(script?.includes('/assets/'), 'Use a production build')
    await initial.waitForFunction(() => !!navigator.serviceWorker.controller)
    const body = await files(initial)
    await initial.evaluate(watchEditor, { event: 'change', title: chapters[0].title })
    await body
      .locator('input[type=file]')
      .setInputFiles({ name: 'Million-character benchmark.txt', mimeType: 'text/plain', buffer: manuscript })
    const txtImport = await editorReady(initial)
    await verify(initial, chapters[0].text)
    await initial.close()
    const page = await context.newPage()
    const reopened = await page.goto(url.href, { waitUntil: 'commit' })
    const storedFirstChapter = await editorReady(page)
    await verify(page, chapters[0].text)
    const startup = {
      coldShell,
      launchToShellMs,
      txtImport,
      storedFirstChapter,
      fromSW: reopened.fromServiceWorker(),
    }
    const expected = chapters.map((c) => ({ ...c }))
    const runs = []
    for (const [chapter, line] of [
      [0, 0],
      [0, 500],
      [5, 500],
    ]) {
      if (chapter) {
        if (!(await page.locator('.chapter-row .entry').first().isVisible()))
          await button(page, '章节目录').click()
        const entry = page.locator('.chapter-row .entry').nth(chapter)
        await entry.scrollIntoViewIfNeeded()
        await page.evaluate(watchEditor, { event: 'click', title: expected[chapter].title })
        await entry.click()
        startup.onDemandChapter6 = await editorReady(page)
        await verify(page, expected[chapter].text)
      }
      const position = await caret(page, line)
      const data = await probe(page, characters)
      const lines = expected[chapter].text.split('\n')
      lines[line] = lines[line].slice(0, 5) + characters + lines[line].slice(5)
      expected[chapter].text = lines.join('\n')
      await verify(page, expected[chapter].text)
      runs.push({ chapter: chapter + 1, position, ...data })
      console.log(
        name +
          ' chapter ' +
          (chapter + 1) +
          ', paragraph ' +
          (line + 1) +
          ', ' +
          samples +
          ' keystrokes, rAF P50 / P95 ' +
          data.rafMs.p50 +
          ' / ' +
          data.rafMs.p95 +
          ' ms, keydown to paint P50 / P95 ' +
          JSON.stringify(data.keydownPaintMs.p50) +
          ' / ' +
          JSON.stringify(data.keydownPaintMs.p95) +
          ' ms, unreported ' +
          data.keydownPaintMs.unreported +
          ', long tasks ' +
          data.longTasks.count,
      )
    }
    await page.keyboard.press('Control+s')
    await page.locator('.toast').filter({ hasText: '已保存到本机' }).waitFor()
    await page.reload()
    await editorReady(page)
    await verify(page, expected[5].text)
    const dlg = await files(page)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dlg.getByRole('button', { name: /下载项目备份/ }).click(),
    ])
    const chunks = []
    for await (const chunk of await download.createReadStream()) chunks.push(chunk)
    const saved = JSON.parse(Buffer.concat(chunks).toString('utf8')).project.chapters
    assert.equal(saved.length, expected.length)
    expected.forEach((c, i) =>
      assert.ok(
        c.title === saved[i].title && c.text === saved[i].text,
        'Backup verification failed after reopening chapter ' + (i + 1),
      ),
    )
    assert.deepEqual(errors, [])
    console.log(name + ' reopened all ten chapters without data loss. Startup in ms ' + JSON.stringify(startup))
    return {
      name,
      chrome: browser.version(),
      script,
      options,
      startup,
      runs,
      verifiedCharacters: samples * runs.length,
      lostCharacters: 0,
    }
  } finally {
    await browser.close()
  }
}

async function run() {
  const method = {
    manuscript:
      '10 chapters of 1000 paragraphs with 100 non-space characters each, excluding headings and newlines. Each run types lowercase English letters. Physical devices and IMEs are outside this benchmark.',
    startup:
      'Each viewport uses a fresh Chrome process. Measure the first example in an empty library, TXT import from the file change event, reopening the same temporary library with its service worker, and chapter six from a click in the outline. Record editor DOM readiness and the second animation frame once per stage.',
    raf: 'Time from the capturing beforeinput handler to performance.now() in the next animation frame. This measures work before the frame is displayed.',
    paint:
      'Match keydown and beforeinput events by timestamp. Event Timing reports durations above the 16 ms threshold in 8 ms increments. Use ±4 ms for reported events and [0,16] ms for others. Compute nearest-rank percentiles for both bounds across all keys. Abort if calibration fails or entries are dropped.',
    tasks:
      'Count long tasks of at least 50 ms that overlap the first keydown through the final animation callback. Report later tasks separately. CPU and network throttling are disabled.',
  }
  const env = {
    url: url.href,
    date: new Date().toISOString(),
    platform: os.platform(),
    arch: os.arch(),
    cpu: os.cpus()[0]?.model,
    cores: os.cpus().length,
    node: process.version,
    samplesPerLocation: samples,
    targetIntervalMs: gap,
  }
  console.log(JSON.stringify({ method, env }, null, 2))
  const calibration = await calibrate()
  const desktop = await bench('Desktop', { viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
  const phone = await bench('Mobile viewport', {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  console.log('Chrome ' + desktop.chrome + ', build ' + desktop.script)
  if (process.env.OCERA_BENCH_OUT) {
    const name = process.env.OCERA_BENCH_OUT
    assert.ok(name === path.basename(name) && name.endsWith('.json'), 'OCERA_BENCH_OUT must be a JSON filename')
    const dir = path.resolve(__dirname, '../test-results/benchmarks')
    await mkdir(dir, { recursive: true })
    const file = path.join(dir, name)
    await writeFile(file, JSON.stringify({ method, env, calibration, desktop, phone }, null, 2) + '\n')
    console.log('Saved ' + file)
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
