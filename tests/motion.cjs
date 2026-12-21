const assert = require('node:assert/strict')
const runners = require('playwright')
const target = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname))
const names = process.argv.slice(2)
if (!names.length) names.push('chromium')
async function exercise(kind) {
  const browser = await runners[kind].launch({
    headless: true,
    timeout: 18000,
    ...(kind === 'chromium'
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {}),
  })
  const errors = []
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 890 },
      reducedMotion: 'no-preference',
    })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(6500)
    const q = (s) => p.locator(s)
    const hit = (name) => p.getByRole('button', { name, exact: true }).first().click()
    const toggle = (name) => p.getByRole('switch', { name, exact: true }).click()
    const until = (fn) => p.waitForFunction(fn)
    const body = () =>
      q('.ProseMirror').evaluate((el) => Array.from(el.children, (n) => n.textContent).join('\n'))
    await p.goto(target.href)
    await q('.ProseMirror').waitFor()
    console.log(kind, browser.version())
    const original = await body()
    const width = await q('.ProseMirror').evaluate((e) => e.clientWidth)
    await hit('动效与输入')
    await toggle('轻微文字浮现')
    await hit('专注')
    await toggle('段落聚焦')
    await toggle('打字机模式')
    await hit('完成')
    const line = q('.ProseMirror p').nth(7)
    await line.click()
    await p.keyboard.type('abcdef', { delay: 42 })
    await until(() => document.querySelector('.app').classList.contains('writing-quiet'))
    await until(() => document.querySelector('.oc-manuscript').classList.contains('custom-caret'))
    await p.waitForTimeout(395)
    assert.equal(await q('.ProseMirror').evaluate((e) => e.clientWidth), width)
    const point = await q('.wm-caret').evaluate((c) => {
      const r = c.getBoundingClientRect(),
        s = c.closest('.paper-scroll').getBoundingClientRect()
      return (r.y + r.height / 2 - s.top) / s.height
    })
    assert.ok(Math.abs(point - 0.46) < 0.08, 'Typewriter alignment ' + point)
    assert.equal(await q('.wm-focus').count(), 1)
    await p.mouse.move(50, 70)
    await until(() => !document.querySelector('.app').classList.contains('writing-quiet'))
    await p.keyboard.press('Shift+ArrowLeft')
    await until(() => !!document.querySelector('.selection-tools:not([hidden])'))
    const selected = await p.evaluate(() => getSelection().toString())
    assert.equal(selected, 'f')
    await hit('埋伏笔')
    assert.equal(await q('#rf-quote').inputValue(), 'f')
    await hit('取消')
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await until(() => document.documentElement.dataset.motion === 'reduced')
    await line.click()
    await p.keyboard.type('x')
    assert.equal(await q('.custom-caret').count(), 0)
    assert.equal(
      await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length),
      0,
    )
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await hit('动效与输入')
    await q('input[aria-label="动效强度"]').fill('30')
    await toggle('减少动态效果')
    await hit('完成')
    await hit('深色模式')
    await until(() => document.documentElement.dataset.theme === 'dark')
    await hit('章节目录')
    await until(() => !document.querySelector('.left-pane'))
    await hit('章节目录')
    await q('.left-pane').waitFor()
    await hit('动效与输入')
    assert.equal(await q('input[aria-label="动效强度"]').inputValue(), '30')
    await toggle('减少动态效果')
    await hit('完成')
    await q('button[aria-label="章节目录"]').evaluate((b) => {
      for (let n = 0; n < 4; n++) setTimeout(() => b.click(), n * 38)
    })
    await p.waitForTimeout(650)
    assert.equal(await q('.left-pane:not(.leaving)').count(), 1)
    await p.getByLabel('章节标题').focus()
    await p.keyboard.press('Enter')
    await p.keyboard.press('Control+Home')
    await p.keyboard.type('(')
    assert.ok((await body()).includes('()'), 'paired punctuation')
    await p.keyboard.press('Backspace')
    assert.ok(!(await body()).includes('()'), 'paired removal')
    const current = await body()
    assert.equal(current.length, original.length + 7)
    await until(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
    await p.reload()
    await q('.ProseMirror').waitFor()
    assert.equal(await body(), current)
    assert.equal(await q('html').getAttribute('data-theme'), 'dark')
    await hit('动效与输入')
    assert.equal(await q('input[aria-label="动效强度"]').inputValue(), '30')
    await hit('完成')
    await line.click()
    const burst = 'abcdefghijklmnopqrstuvwxyz'
    await p.keyboard.type(burst, { delay: 5 })
    await until(() => document.querySelector('.app').classList.contains('input-priority'))
    assert.ok((await body()).includes(burst))
    await until(() => !document.querySelector('.app').classList.contains('input-priority'))
    assert.equal(await q('.custom-caret').count(), 1)
    console.log(
      'Typewriter mode, focus, caret, typing pace, selection, pairing, themes, interruption, reduced motion and preference persistence passed',
    )
    await ctx.close()

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: kind !== 'firefox',
    })
    const t = await phone.newPage()
    t.setDefaultTimeout(6500)
    t.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => t.getByRole('button', { name, exact: true }).first()
    await t.goto(target.href)
    await button('动效与输入').tap()
    await button('快捷栏').tap()
    await t.getByLabel('标点与短语', { exact: true }).fill('。 ， ！ 缩进')
    await button('完成').tap()
    await t.locator('.ProseMirror p').first().tap()
    await button('！').tap()
    const active = () => t.evaluate(() => document.activeElement.classList.contains('ProseMirror'))
    assert.ok(await active(), 'mobile focus')
    assert.ok((await t.locator('.ProseMirror p').first().innerText()).includes('！'))
    await button('光标左移').tap()
    await button('。').tap()
    assert.ok((await t.locator('.ProseMirror p').first().innerText()).includes('。！'))
    await button('光标右移').tap()
    await button('输入栏撤销').tap()
    assert.ok(await active(), 'undo preserves focus')
    await t.setViewportSize({ width: 844, height: 390 })
    await t.waitForTimeout(250)
    assert.ok(await active(), 'landscape focus')
    await t.setViewportSize({ width: 390, height: 844 })
    await t.waitForFunction(
      () => {
        const selected = document.querySelector('.top nav .chosen')?.getBoundingClientRect()
        const rail = document.querySelector('.top nav .active-rail')?.getBoundingClientRect()
        return (
          selected &&
          rail &&
          selected.width > 0 &&
          ['left', 'right', 'top', 'bottom'].every((k) => Math.abs(selected[k] - rail[k]) <= 1)
        )
      },
      undefined,
      { timeout: 2400 },
    )
    await button('章节目录').tap()
    await t.locator('.chapter-row .entry').first().tap()
    await t.waitForFunction(() => document.querySelector('.page-title input')?.value === '无名信笺')
    await t.waitForFunction(() => !document.querySelector('.left-pane'))
    assert.deepEqual(errors, [])
    console.log('Touch controls, punctuation, caret, undo, orientation and navigation passed')
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const kind of names) {
    try {
      await exercise(kind)
    } catch (e) {
      process.exitCode = 1
      console.error(kind, e)
    }
  }
})()
