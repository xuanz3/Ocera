// Reproduce an unexpected renderer exit with an isolated, synthetic draft.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const url = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
async function test() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    console.log('Chrome', browser.version())
    const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true })
    context.setDefaultTimeout(10000)
    const page = await context.newPage()
    await page.goto(url.href)
    await page.locator('.ProseMirror').waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await context.setOffline(true)
    const btn = (p, name) => p.getByRole('button', { name, exact: true }).first()
    const doc = (p) =>
      p.locator('.ProseMirror').evaluate((el) => Array.from(el.children, (c) => c.textContent).join('\n'))
    const original = await doc(page)
    const title = '页签意外退出 · 副本'
    await page.getByLabel('章节标题').fill(title)
    await page.getByLabel('章节标题').press('Enter')
    await page.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
    const added = '存稿测试｜修订後の原稿｜검증 완료。'
    const guarded = await page.evaluate(async (text) => {
      document.execCommand('insertText', false, text)
      await Promise.resolve() // Allow ProseMirror's MutationObserver to reconcile browser input.
      // Force the check in the same turn, before either autosave timer fires.
      const e = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }, added)
    assert.equal(guarded, true, 'A new edit must trigger the close warning')
    const changed = await doc(page)
    assert.equal(changed, added + original)
    await page.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
    const probe = await context.newCDPSession(page)
    const crashed = page.waitForEvent('crash', { timeout: 7000 })
    void probe.send('Page.crash').catch(() => {})
    await crashed
    await page.close().catch(() => {})
    const fresh = await context.newPage()
    const r = await fresh.goto(url.href)
    assert.equal(r.fromServiceWorker(), true)
    await fresh.locator('.ProseMirror').waitFor()
    assert.equal(await doc(fresh), changed)
    assert.equal(await fresh.getByLabel('章节标题').inputValue(), title)
    console.log('Offline tablet drafts survived a renderer crash')
    await fresh.setViewportSize({ width: 1480, height: 870 })
    await btn(fresh, '世界观').click()
    await btn(fresh, '时间线').click()
    await fresh.locator('.oa-entry').filter({ hasText: '重回雾港' }).locator('.oa-source').click()
    await fresh.waitForFunction(() => getSelection()?.toString() === '一枚黄铜钥匙落进她的掌心')
    await fresh.keyboard.insertText('他没给她钥匙')
    await fresh.locator('.impact-btn').click()
    const modal = fresh.locator('dialog')
    assert.match(await modal.innerText(), /黄铜钥匙/)
    await modal.locator('summary').first().click()
    assert.match(await modal.innerText(), /旧日旅店/)
    await btn(fresh, '关闭').click()
    assert.match(await fresh.locator('.person-row').first().innerText(), /黄铜钥匙/)
    console.log('Timeline links selected original quotes and kept changed sources for review')
    await btn(fresh, '搜索全书').click()
    await modal.locator('input').first().fill('林雾')
    await modal.locator('input').last().fill('北雾')
    await btn(fresh, '预览替换').click()
    await modal.getByRole('button', { name: /确认替换全部/ }).click()
    assert.ok((await doc(fresh)).includes('北雾'))
    await btn(fresh, '章节历史').click()
    await btn(fresh, '恢复此版本').click()
    assert.equal(await doc(fresh), changed.replace('一枚黄铜钥匙落进她的掌心', '他没给她钥匙'))
    console.log('Replace preview and character-exact chapter rollback passed')
    await btn(fresh, '导入与备份').click()
    await modal.locator('input[type=file]').setInputFiles({
      name: 'broken.ocera',
      mimeType: 'application/json',
      buffer: Buffer.from('{"format":"Ocera"'),
    })
    await modal.getByRole('alert').waitFor()
    await btn(fresh, '关闭').click()
    const before = await doc(fresh)
    await fresh.reload()
    await fresh.locator('.ProseMirror').waitFor()
    assert.equal(await doc(fresh), before)
    console.log('Damaged backups rejected and original data preserved after reload')
  } finally {
    await browser.close()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
