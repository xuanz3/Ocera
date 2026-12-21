// Use only local test origins and fresh headless profiles. CDP drives the
// composition pipeline without changing the host's keyboard or IME settings.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

async function exercise(browser, url, automatic) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  try {
    ctx.setDefaultTimeout(5500)
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url)
    const editor = page.locator('.ProseMirror').first()
    await editor.waitFor()
    const read = () => editor.evaluate((el) => Array.from(el.children, (p) => p.textContent).join('\n'))
    const initial = await read()
    const picker = page.getByRole('combobox', { name: '搜索专名' })
    const manual = page.locator('.quick-words.manual')
    const suggestions = page.locator('.quick-words.suggestion')
    const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
    const press = (key) => page.keyboard.press(key)
    const type = (text) => page.keyboard.insertText(text)
    const undo = () => press('ControlOrMeta+z')
    const home = async () => {
      await editor.evaluate((el) => {
        el.focus()
        getSelection().collapse(el.firstElementChild.firstChild, 0)
        el.closest('.paper-scroll').scrollTop = 0
      })
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
    }
    async function open() {
      await press('ControlOrMeta+Shift+k')
      await picker.waitFor()
      assert.ok(await picker.evaluate((el) => document.activeElement === el))
    }
    async function confirm() {
      await press('Enter')
      await manual.waitFor({ state: 'hidden' })
      assert.ok(await editor.evaluate((el) => document.activeElement === el))
    }
    const cdp = await ctx.newCDPSession(page)
    const compose = (text) =>
      cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    const commit = (text) => cdp.send('Input.insertText', { text })
    // Wait longer than the 165 ms automatic suggestion delay before asserting absence.
    const noPop = async () => {
      await page.waitForTimeout(275)
      assert.equal(await page.locator('.quick-words').count(), 0)
    }
    if (!automatic) {
      await home()
      await open()
      const first = manual.getByRole('option').first()
      assert.equal(await first.getAttribute('aria-selected'), 'true')
      await press('ArrowDown')
      assert.equal(await manual.getByRole('option').nth(1).getAttribute('aria-selected'), 'true')
      await press('ArrowUp')
      await picker.fill('不存在的词')
      assert.equal(await manual.getByRole('option').count(), 0)
      await press('Enter')
      assert.ok(await picker.isVisible())
      await press('Escape')
      assert.equal(await read(), initial)
      assert.ok(await editor.evaluate((el) => document.activeElement === el))
      console.log('Shortcuts, candidate changes, empty results and cancellation preserved drafts')

      await type('林')
      await noPop()
      await open()
      assert.equal(await manual.getByRole('option').first().locator('b').innerText(), '林雾')
      await confirm()
      assert.equal(await read(), '林雾' + initial)
      await undo()
      assert.equal(await read(), '林' + initial)
      await press('ControlOrMeta+Shift+z')
      assert.equal(await read(), '林雾' + initial)
      await undo()
      await open()
      await picker.fill('守塔人')
      await confirm()
      assert.equal(await read(), '林沈屿' + initial, 'choosing another name must not erase the typed prefix')
      await undo()
      assert.equal(await read(), '林' + initial)
      await undo()
      assert.equal(await read(), initial)
      console.log('Manual completion preserves text and independent undo boundaries')

      await home()
      await open()
      assert.match(await manual.innerText(), /插入专名/)
      await compose('lin')
      await compose('林')
      // Composition Enter belongs to the input method, not the term picker.
      await picker.evaluate((el) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 229,
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
      )
      assert.ok(await manual.isVisible())
      assert.equal(await read(), initial)
      await commit('林雾')
      await confirm()
      assert.equal(await read(), '林雾' + initial)
      await undo()
      assert.equal(await read(), initial)
      console.log('Composition in term search required explicit confirmation')

      await home()
      await press('Shift+ArrowRight')
      await press('Shift+ArrowRight')
      assert.equal(await page.evaluate(() => getSelection().toString()), initial.slice(0, 2))
      // No wait here. The menu must adopt the latest native selection even
      // before the editor's asynchronous selectionchange has arrived.
      await open()
      assert.match(await manual.innerText(), /替换选文/)
      await picker.fill('雾港码头')
      await confirm()
      assert.equal(await read(), '雾港码头' + initial.slice(2))
      await undo()
      assert.equal(await read(), initial)
      console.log('Term replacement affected only the selection and undo restored it')
    } else {
      await button('动效与输入')
      const toggle = page.getByRole('switch', { name: '专名自动提示', exact: true })
      assert.equal(await toggle.getAttribute('aria-checked'), 'false')
      await toggle.click()
      await button('完成')
      await home()
      await type('林')
      await suggestions.waitFor()
      assert.ok(await editor.evaluate((el) => document.activeElement === el))
      await press('Enter')
      assert.equal(await read(), '林\n' + initial)
      await suggestions.waitFor({ state: 'hidden' })
      await type('沈')
      await suggestions.waitFor()
      await press('Tab')
      assert.equal(await read(), '林\n　　沈' + initial)
      await suggestions.waitFor({ state: 'hidden' })
      await press('Shift+Tab')
      assert.equal(await read(), '林\n沈' + initial)
      console.log('Automatic suggestions preserved focus and normal Enter and Tab behavior')

      await home()
      const before = await read()
      await type('许')
      await suggestions.waitFor()
      await suggestions.getByRole('option', { name: /许姨/ }).click()
      assert.equal(await read(), '许姨' + before)
      await undo()
      assert.equal(await read(), '许' + before)
      await noPop()
      console.log('Automatic selection completed once and undo preserved the prefix')

      await home()
      const source = await read()
      await compose('lin')
      await compose('林')
      await noPop()
      await commit('林')
      await suggestions.waitFor()
      assert.equal(await read(), '林' + source)
      await compose('wu')
      await noPop()
      await commit('雾')
      await noPop()
      assert.equal(await read(), '林雾' + source)
      await page.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
      await page.reload()
      await editor.waitFor()
      assert.equal(await read(), '林雾' + source)
      console.log('Composition paused suggestions and reopening preserved committed text')
    }
    assert.deepEqual(errors, [])
  } finally {
    await ctx.close()
  }
}

async function verify(url) {
  const origin = new URL(url)
  assert.ok(
    ['http:', 'https:'].includes(origin.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname),
  )
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    await exercise(browser, url, true)
    await exercise(browser, url, false)
  } finally {
    await browser.close()
  }
}
async function main() {
  if (process.env.OCERA_URL) return verify(process.env.OCERA_URL)
  const { createServer } = await import('vite')
  const cacheDir = await mkdtemp(join(tmpdir(), 'ocera-inline-test-'))
  let server
  try {
    server = await createServer({
      configFile: false,
      cacheDir,
      esbuild: { jsx: 'automatic' },
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await server.listen()
    await verify(server.resolvedUrls.local[0])
  } finally {
    await server?.close()
    await rm(cacheDir, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
