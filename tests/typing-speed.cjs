// Usage: OCERA_URL=http://127.0.0.1:4178/ node tests/typing-speed.cjs
// Only a new, temporary Chrome profile and a deterministic in-memory fixture are used.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const { setTimeout: wait } = require('node:timers/promises')
const os = require('node:os')
const target = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(
  ['http:', 'https:'].includes(target.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname),
)
const line = 72
const paragraphs = Array.from(
  { length: 145 },
  (_, i) =>
    '观测记录' +
    (i + 1) +
    '，' +
    '晨雾尚未散开，北岸的灯塔仍然亮着。帆船在港口外沿着潮水慢慢前行。'.repeat(3) +
    '青山𠮷野潮声👨‍👩‍👧‍👦新月e\u0301灯火',
)
const title = '第一章　连续退格测试'
const original = paragraphs.join('\n')
const prefix = paragraphs.slice(0, line + 1).join('\n')
const suffix = original.slice(prefix.length)
const graphemes = Array.from(
  new Intl.Segmenter('zh-CN', { granularity: 'grapheme' }).segment(prefix),
  (c) => c.segment,
)
const round = (x) => Math.round(x * 100) / 100
function summarize(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  assert.ok(sorted.length > 0, '没有可用采样')
  const p = (q) => round(sorted[Math.ceil(sorted.length * q) - 1])
  return { count: values.length, p50: p(0.5), p95: p(0.95), max: p(1) }
}
const intervals = (times) => times.slice(1).map((t, i) => t - times[i])
const body = (page) =>
  page.locator('.ProseMirror').evaluate((el) => Array.from(el.children, (p) => p.textContent).join('\n'))
async function load(page) {
  await page.goto(target.href)
  await page.locator('.ProseMirror').waitFor()
  await page.getByRole('button', { name: '导入与备份', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导入与备份' })
  await dialog.locator('input[type=file]').setInputFiles({
    name: '连续退格测试.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(title + '\n' + original, 'utf8'),
  })
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(
    (t) => document.querySelector('.ProseMirror')?.getAttribute('aria-label') === t,
    title,
  )
  await page.evaluate(() => document.fonts.ready)
  assert.equal((await body(page)) === original, true, '导入的原始文本不一致')
}

async function placeCursor(page) {
  await page.locator('.ProseMirror').evaluate((editor, index) => {
    editor.focus({ preventScroll: true })
    const last = editor.children[index].lastChild
    const selection = getSelection()
    selection.collapse(last, last.length)
    const paper = editor.closest('.paper-scroll')
    const caret = selection.getRangeAt(0).getBoundingClientRect()
    paper.scrollTop += caret.top - paper.getBoundingClientRect().top - 125
  }, line)
  await wait(520)
}

// No synthetic DOM events: inspect the browser-generated trusted inputs. Read caret
// geometry once per four refresh callbacks, plus before and after each held key.
function instrument() {
  const down = [],
    up = [],
    frames = [],
    positions = []
  const paper = document.querySelector('.paper-scroll')
  function position() {
    const sel = getSelection()
    if (!sel.rangeCount || !sel.isCollapsed) return null
    const rect = sel.getRangeAt(0).getBoundingClientRect()
    if (!rect.height) return null
    const box = paper.getBoundingClientRect()
    return { top: rect.top - box.top, bottom: box.bottom - rect.bottom, scroll: paper.scrollTop }
  }
  const begin = position()
  const controller = new AbortController()
  function listen(e) {
    if (e.key !== 'Backspace') return
    const sample = { at: performance.now(), repeat: e.repeat, trusted: e.isTrusted }
    if (e.type === 'keydown') down.push(sample)
    else up.push(sample)
  }
  for (const name of ['keydown', 'keyup'])
    window.addEventListener(name, listen, { capture: true, signal: controller.signal })
  let next
  function sample() {
    if (down.length >= 2) {
      frames.push(performance.now())
      if (frames.length % 4 === 0 && !up.length) {
        const point = position()
        if (point) positions.push(point)
      }
    }
    if (!up.length) next = requestAnimationFrame(sample)
  }
  next = requestAnimationFrame(sample)
  window.readHold = () => {
    cancelAnimationFrame(next)
    controller.abort()
    return { down, up, frames, positions, begin, end: position() }
  }
}

async function hold(page, count, ms) {
  await placeCursor(page)
  await page.evaluate(instrument)
  try {
    // One uninterrupted key state. Repeated keyDown calls set CDP autoRepeat.
    // Only the final keyboard.up releases the key.
    await page.keyboard.down('Backspace')
    await wait(270)
    for (let i = 1; i < count; i++) {
      const start = performance.now()
      await page.keyboard.down('Backspace')
      await wait(Math.max(0, ms - (performance.now() - start)))
    }
  } finally {
    await page.keyboard.up('Backspace')
  }
  const expected = graphemes.slice(0, -count).join('') + suffix
  const atRelease = await body(page)
  await wait(800)
  const atRest = await body(page)
  const { down, up, frames, positions, begin, end } = await page.evaluate(() => window.readHold())
  assert.equal(down.length, count, 'keydown 数量不正确')
  assert.equal(up.length, 1, '未收到唯一的 keyup')
  assert.equal(down[0].repeat, false)
  assert.ok(
    down.slice(1).every((e) => e.repeat),
    '长按事件缺少 repeat 标记',
  )
  assert.ok(
    [...down, ...up].every((e) => e.trusted),
    '存在非浏览器产生的键盘事件',
  )
  if (atRelease !== expected) {
    let index = 0
    while (index < expected.length && atRelease[index] === expected[index]) index++
    console.log(
      '首个不一致位置',
      index,
      '预期/实际长度',
      expected.length,
      atRelease.length,
      '初始位置',
      begin,
      '结束位置',
      end,
    )
    console.log(
      '预期',
      JSON.stringify(expected.slice(index - 18, index + 18)),
      '实际',
      JSON.stringify(atRelease.slice(index - 18, index + 18)),
    )
    assert.fail('每次退格应删除一个字素或一个段落边界')
  }
  assert.equal(atRest === atRelease, true, '松键后仍发生删除')
  assert.ok(begin && end && positions.length, '无法测量光标位置')
  const samples = positions.map((p) => Math.min(p.top, p.bottom))
  const gaps = intervals(frames)
  const result = {
    requestedRepeatMs: ms,
    keydown: down.length,
    repeats: down.length - 1,
    keyup: up.length,
    actualRepeatMs: summarize(intervals(down.slice(1).map((d) => d.at))),
    rafIntervalMs: summarize(gaps),
    over25ms: gaps.filter((v) => v > 25).length,
    caretSamples: positions.length,
    minClearancePx: round(Math.min(...samples)),
    settledTopPx: round(end.top),
    settledBottomPx: round(end.bottom),
    upwardScrollPx: round(begin.scroll - end.scroll),
    exactAtRelease: true,
    unchangedAfter800ms: true,
  }
  await page.keyboard.press('Control+z')
  await wait(110)
  result.ctrlZ = (await body(page)) === original
  if (!result.ctrlZ && process.platform === 'darwin' && (await body(page)) === expected) {
    await page.keyboard.press('Meta+z')
    await wait(110)
    result.metaZ = (await body(page)) === original
  }
  console.log(JSON.stringify(result))
  assert.equal((await body(page)) === original, true, '一次撤销未能恢复完整原文')
  assert.ok(result.minClearancePx >= 0, '长按过程中观察到光标移出可见区域')
  assert.ok(end.top >= 50 && end.bottom >= 50, '停键后光标未回到距边缘至少 50 CSS px 的安全区')
  assert.ok(begin.scroll > end.scroll, '向上退格跨行后滚动位置未跟随')
  return result
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  const errors = []
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
      locale: 'zh-CN',
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await load(page)
    const baseline = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const times = []
          function collect() {
            times.push(performance.now())
            if (times.length >= 45) resolve(times)
            else requestAnimationFrame(collect)
          }
          requestAnimationFrame(collect)
        }),
    )
    console.log(
      JSON.stringify({
        browser: browser.version(),
        host: os.platform(),
        cpu: os.cpus()[0].model,
        viewport: page.viewportSize(),
        build: await page.locator('script[type=module]').first().getAttribute('src'),
        idleRafMs: summarize(intervals(baseline)),
      }),
    )
    console.log(
      'Chrome 无头模式，Playwright 驱动受信任键盘重复事件，初始等待 270 ms。rAF 间距是从第二次 keydown 到松键后首帧的主线程回调间隔，每四帧采一次光标。脚本调度和布局采样均有开销，无法据此判定物理键盘重复频率、屏幕刷新率或实际绘制耗时。',
    )
    const results = []
    for (const [count, ms] of [
      [96, 33],
      [155, 16],
      [205, 9],
    ])
      results.push(await hold(page, count, ms))
    await page.keyboard.press('Control+s')
    await page.locator('.toast').filter({ hasText: '已保存到本机' }).waitFor()
    await page.reload()
    await page.locator('.ProseMirror').waitFor()
    assert.equal((await body(page)) === original, true, '刷新后正文与原稿不一致')
    assert.deepEqual(errors, [])
    assert.ok(
      results.every((r) => r.ctrlZ),
      '此环境未通过 Ctrl+Z，请查看各轮的 ctrlZ 和 metaZ 结果',
    )
    console.log('通过　三轮连续长按、松键、逐字撤销、重新加载后完整性校验')
  } finally {
    await browser.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
