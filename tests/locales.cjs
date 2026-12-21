const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.OCERA_URL || 'http://127.0.0.1:4178/'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
const dict = (lang) => (lang === 'zh-CN' ? {} : require('../src/locales/' + lang + '.json'))
const languages = ['en', 'ja', 'ko', 'zh-TW', 'zh-CN']
async function check(engine) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
  const errors = []
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' })
    p.on('pageerror', (e) => errors.push(e))
    p.setDefaultTimeout(6500)
    const editor = p.locator('.primary-writer .ProseMirror')
    await p.goto(url)
    await editor.waitFor()
    let current = 'zh-CN'
    const word = '创作空间 — 世界地图 — Shared 🐋'
    await editor.click()
    await p.keyboard.insertText(word)
    const before = await editor.innerText()
    assert.ok(before.includes(word))
    const b = (name) => p.getByRole('button', { name: dict(current)[name] || name, exact: true }).first()
    for (const lang of languages) {
      if (lang !== 'zh-CN') assert.deepEqual(Object.keys(dict(lang)), Object.keys(dict('en')))
      await p.setViewportSize({ width: 1440, height: 920 })
      await b('账号与设置').click()
      await b('界面语言').click()
      const langButton = p.locator('.sp-panel [lang="' + lang + '"]')
      await langButton.click()
      if (lang === 'ko') {
        await p.locator('.sp-panel select').selectOption('rtl')
        await p.locator('.sp-panel input[type=checkbox]').check()
      } else if (lang === 'zh-TW') {
        await p.locator('.sp-panel select').selectOption('auto')
        await p.locator('.sp-panel input[type=checkbox]').uncheck()
      }
      await Promise.all([p.waitForEvent('load'), b('应用并重新打开').click()])
      current = lang
      await b('写作').click()
      await editor.waitFor()
      assert.equal(await p.locator('html').getAttribute('lang'), lang)
      assert.equal(await editor.getAttribute('dir'), lang === 'ko' ? 'rtl' : 'auto')
      assert.equal(await p.locator('html').getAttribute('data-lite'), lang === 'ko' ? 'true' : null)
      assert.equal(await editor.innerText(), before)
      await editor.click()
      await p.keyboard.insertText('abcdefg')
      await b('撤销').click()
      assert.equal(await editor.innerText(), before)
      await b('查找和替换').click()
      await p.locator('input[aria-label="' + (dict(lang)['查找本章'] || '查找本章') + '"]').fill('世界地图')
      await b('下一处').click()
      await b('关闭查找').click()
      await p.setViewportSize({ width: 320, height: 750 })
      await p.waitForTimeout(175)
      assert.ok(
        await p.locator('.top').evaluate((el) => el.scrollWidth - el.clientWidth <= 2),
        lang + ' header',
      )
      await b('世界观').click()
      await p.locator('.sp-main').waitFor()
      for (const page of ['世界地图', '人物脉络', '日常模拟', '剧情助手', '账号与同步', '界面语言']) {
        if (page === '账号与同步') await b('账号与设置').click()
        await b(page).click()
        await p.waitForTimeout(110)
        const width = await p.locator('.sp-main').evaluate((el) => el.scrollWidth - el.clientWidth)
        assert.ok(width <= 2, lang + ' ' + page + ' ' + width)
      }
      await p.keyboard.press('Escape')
      console.log(engine.name(), lang, '320px, locale, persistence, find, undo, direction OK')
    }
    // No model or network is needed to verify explicit opt-in and the excerpt limit.
    let calls = 0
    await p.route('http://127.0.0.1:11434/api/generate', async (r) => {
      calls++
      assert.ok(
        r
          .request()
          .postDataJSON()
          .prompt.endsWith(await p.locator('.sp-main blockquote').textContent()),
      )
      await r.fulfill({
        json: { response: '测试模型回复' },
        headers: { 'Access-Control-Allow-Origin': new URL(url).origin },
      })
    })
    await b('世界观').click()
    await b('剧情助手').click()
    await p.locator('.sp-main summary').click()
    await p.getByPlaceholder('模型名').fill('test')
    assert.equal(calls, 0)
    await b('确认发送并分析').click()
    await p.getByText('测试模型回复', { exact: true }).waitFor()
    assert.equal(calls, 1)
    await p.keyboard.press('Escape')
    assert.equal(await editor.innerText(), before)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const e of [chromium, webkit]) await check(e)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
