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
  assert.equal(drops, 0, 'Event Timing 缓冲发生丢弃，本轮不能估算快速键')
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
    assert.equal(matches.length, 1, 'Event Timing 时间戳未能唯一对应按键')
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
    assert.ok(slow.rafMs >= 79 && slow.rafMs > fastMedian + 40, 'rAF 探针未能分辨 80 ms 校准延迟')
    for (const field of ['keydownMs', 'beforeinputMs']) {
      assert.ok(slow[field] >= 76 && slow[field] > paintStats(fast, field).p50[1] + 32, '绘制计时校准失败')
    }
    assert.ok(data.longTasks.maxMs >= 79, '长任务探针校准失败')
    assert.ok(data.raw.every((k) => [k.keydownMs, k.beforeinputMs].every((v) => v == null || v % 8 === 0)))
    console.log(
      '独立校准通过，正常键 rAF P50 ' +
        fastMedian +
        ' ms，额外阻塞 80 ms 的键为 ' +
        slow.rafMs +
        ' ms，keydown 绘制报告 ' +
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
      throw Error('输入位置不在可见段落内')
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
  assert.ok(actual === expected, '可见章节正文校验失败，存在漏字或乱序')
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
    assert.ok(script?.includes('/assets/'), '请使用生产构建')
    await initial.waitForFunction(() => !!navigator.serviceWorker.controller)
    const body = await files(initial)
    await initial.evaluate(watchEditor, { event: 'change', title: chapters[0].title })
    await body
      .locator('input[type=file]')
      .setInputFiles({ name: '百万字基准.txt', mimeType: 'text/plain', buffer: manuscript })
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
          ' 第' +
          (chapter + 1) +
          '章第' +
          (line + 1) +
          '段，' +
          samples +
          ' 键，rAF P50 / P95 ' +
          data.rafMs.p50 +
          ' / ' +
          data.rafMs.p95 +
          ' ms，keydown 到绘制 P50 / P95 ' +
          JSON.stringify(data.keydownPaintMs.p50) +
          ' / ' +
          JSON.stringify(data.keydownPaintMs.p95) +
          ' ms，未上报 ' +
          data.keydownPaintMs.unreported +
          '，长任务 ' +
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
        '重开后备份校验失败，第 ' + (i + 1) + ' 章不一致',
      ),
    )
    assert.deepEqual(errors, [])
    console.log(name + ' 重开后 10 章备份逐字一致，无漏字。启动阶段 ms ' + JSON.stringify(startup))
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
      '10 章，各 1000 段 × 100 非空白字符，标题及换行另计。每处连续输入小写英文字母，不模拟真实手机或输入法。',
    startup:
      '每个视口独立冷启 Chrome 进程。冷启动为空白资料库的首次示例，TXT 从文件 change，已有百万字稿重开使用同一临时资料库及 SW，按需打开第六章从目录 click。domMs 到编辑器 DOM 出现，twoFramesMs 到第二个 rAF。每阶段单次观察。',
    raf: '捕获阶段 beforeinput 回调起点至下一次 requestAnimationFrame 回调内 performance.now()，仅绘制前代理，不是实际呈现。',
    paint:
      'PerformanceEventTiming，按时间戳一一匹配 keydown、beforeinput。门槛 16 ms，上报以 8 ms 舍入，按 ±4 ms 区间，未上报键按 [0,16] ms 保守计入。每个分位为全部按键上下界各自的最近秩，不对慢键子集求分位。校准失败或缓冲丢弃即停止。',
    tasks:
      'PerformanceLongTaskTiming，统计与首个 keydown 至最后一键 rAF 区间相交的 ≥50 ms 任务，后续任务另列。未启用 CPU 或网络节流。',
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
  const desktop = await bench('桌面', { viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
  const phone = await bench('手机视口', {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  console.log('Chrome ' + desktop.chrome + '，构建 ' + desktop.script)
  if (process.env.OCERA_BENCH_OUT) {
    const name = process.env.OCERA_BENCH_OUT
    assert.ok(name === path.basename(name) && name.endsWith('.json'), 'OCERA_BENCH_OUT 只接受 JSON 文件名')
    const dir = path.resolve(__dirname, '../test-results/benchmarks')
    await mkdir(dir, { recursive: true })
    const file = path.join(dir, name)
    await writeFile(file, JSON.stringify({ method, env, calibration, desktop, phone }, null, 2) + '\n')
    console.log('已保存 ' + file)
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
