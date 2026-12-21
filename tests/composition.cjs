// CDP drives the browser's composition pipeline without a platform candidate UI.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
async function run() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    for (const touch of [false, true]) {
      const ctx = await browser.newContext({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 960 },
        isMobile: touch,
        hasTouch: touch,
        locale: 'zh-CN',
      })
      const p = await ctx.newPage()
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(8000)
      await p.goto(url.href)
      const editor = p.locator('.ProseMirror')
      await editor.waitFor()
      const body = () => editor.evaluate((e) => Array.from(e.children, (n) => n.textContent).join('\n'))
      const source = await body()
      await p.waitForFunction(() => !!navigator.serviceWorker.controller)
      await ctx.setOffline(true)
      await p.getByRole('button', { name: '动效与输入', exact: true }).first().click()
      for (const name of ['轻微文字浮现', '专注', '段落聚焦', '打字机模式', '完成']) {
        await p
          .getByRole(['专注', '完成'].includes(name) ? 'button' : 'switch', { name, exact: true })
          .first()
          .click()
      }
      const cdp = await ctx.newCDPSession(p)
      await editor.evaluate((e) => {
        e.focus()
        document.getSelection().collapse(e.firstElementChild.firstChild, 0)
        window.overlaps = 0
        e.addEventListener('compositionupdate', () => {
          if (e.closest('.custom-caret')) window.overlaps++
        })
      })
      let expected = ''
      for (let i = 0; i < 150; i++) {
        const [raw, text] = [
          ['linwu', '林雾'],
          ['ふね', '船が'],
          ['해', '해풍'],
        ][i % 3]
        for (const value of [raw.slice(0, 1), raw, text]) {
          await cdp.send('Input.imeSetComposition', {
            text: value,
            selectionStart: value.length,
            selectionEnd: value.length,
          })
        }
        if (i % 50 === 0) await p.waitForTimeout(370)
        await cdp.send('Input.insertText', { text })
        expected += text
        if (i % 15 === 14) {
          await cdp.send('Input.insertText', { text: '。' })
          expected += '。'
          assert.equal(await body(), expected + source)
        }
      }
      await p.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
      assert.equal(await p.evaluate(() => window.overlaps), 0)
      assert.equal(await body(), expected + source)
      await p.reload()
      await editor.waitFor()
      assert.equal(await body(), expected + source)
      assert.deepEqual(errors, [])
      console.log(
        touch ? 'Touch viewport' : 'Desktop',
        '150 CJK compositions, three autosave intervals and offline reload passed',
        expected.length,
        '个新增字符',
      )
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
