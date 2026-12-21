// The default uses a new local development server, a temporary Vite cache and a
// clean headless profile. OCERA_URL may point to another local test build.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

async function verify(url) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1380, height: 862 } })
    ctx.setDefaultTimeout(7200)
    const page = await ctx.newPage()
    const errors = []
    const workers = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('worker', (worker) => workers.push(worker.url()))
    await page.goto(url)
    const editor = page.locator('.ProseMirror').first()
    await editor.waitFor()
    const read = () => editor.evaluate((node) => Array.from(node.children, (c) => c.textContent).join('\n'))
    const modal = page.locator('dialog[open]')
    const button = (name, root = modal) =>
      root.getByRole('button', { name, exact: typeof name === 'string' }).first()
    const open = async (query, target = '') => {
      await button('搜索全书', page).click()
      await modal.locator('input').first().fill(query)
      await modal.locator('input').last().fill(target)
      await modal.locator('.bs-context').first().waitFor()
    }
    const current = await read()
    await open('林雾', '北雾')
    assert.ok(
      workers.some((url) => /bookSearch[.-]/.test(url)),
      'search worker must start',
    )
    const group = modal.locator('.bs-results section').filter({ hasText: '雾港重逢' })
    assert.equal(await group.locator('.bs-context').count(), 3)
    await group.locator('.bs-context').nth(1).click()
    await modal.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => getSelection()?.toString() === '林雾')
    assert.equal(
      await page.evaluate(() => getSelection().anchorNode.parentElement.closest('p').textContent),
      '“林雾。”',
    )
    await open('林雾')
    await modal.locator('.bs-context').first().click()
    await page.waitForFunction(
      () =>
        getSelection()?.toString() === '林雾' &&
        getSelection().anchorNode.parentElement.closest('p').textContent.includes('旧书店'),
    )
    await open('林雾')
    await group.locator('.bs-context').last().click()
    await page.waitForFunction(
      () =>
        getSelection()?.toString() === '林雾' &&
        getSelection().anchorNode.parentElement.closest('p').textContent.includes('黄铜钥匙'),
    )
    assert.equal(await read(), current)
    console.log('Repeated matches located within and across chapters')

    await open('林雾', '新名$&')
    await modal.getByRole('checkbox', { name: '全选匹配' }).click()
    assert.ok(await button('预览替换').isDisabled())
    await group.getByRole('checkbox', { name: /选择整章/ }).click()
    await group.locator('.bs-row').first().getByRole('checkbox').click()
    await group.locator('.bs-row').last().getByRole('checkbox').click()
    await button('预览替换').click()
    await button('确认替换已选 1 处').waitFor()
    assert.equal(await modal.locator('ins').count(), 1)
    await modal.locator('input').last().fill('北雾')
    assert.equal(await button(/确认替换/).count(), 0)
    await button('预览替换').click()
    await button('确认替换已选 1 处').click()
    await modal.waitFor({ state: 'hidden' })
    assert.equal(await read(), current.replace('“林雾。”', '“北雾。”'))
    await button('章节历史', page).click()
    await button('恢复此版本').click()
    assert.equal(await read(), current)
    console.log('Selection, preview invalidation and snapshot recovery passed')

    await open('林雾', '北雾')
    await button('预览替换').click()
    await button(/确认替换全部/).click()
    assert.equal(await read(), current.replaceAll('林雾', '北雾'))
    await button('章节历史', page).click()
    await button('恢复此版本').click()
    assert.equal(await read(), current)
    console.log('Select-all replacement compatibility passed')

    await editor.focus()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(
      '\nWave wave waves ' + Array.from({ length: 42 }, (_, i) => '号' + i + '⁂').join(' '),
    )
    await open('Wave')
    await button('区分大小写').click()
    await modal.getByText('1 章 · 3 处匹配').waitFor()
    await button('整词匹配').click()
    await modal.getByText('1 章 · 2 处匹配').waitFor()
    await button('整词匹配').click()
    await modal.locator('input').first().fill('⁂')
    await modal.getByText('1 章 · 42 处匹配').waitFor()
    await page.setViewportSize({ width: 360, height: 730 })
    assert.equal(await modal.locator('.bs-context').count(), 32)
    await modal.getByRole('checkbox', { name: '全选匹配' }).click()
    await button('下一页').click()
    assert.equal(await modal.locator('.bs-context').count(), 10)
    await modal.locator('.bs-row').last().getByRole('checkbox').click()
    await button('预览替换').click()
    await button('确认替换已选 1 处').waitFor()
    assert.equal(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    const prior = await read()
    await button('确认替换已选 1 处').click()
    await modal.waitFor({ state: 'hidden' })
    assert.equal(await read(), prior.replace(/⁂(?=[^⁂]*$)/, ''))
    console.log('Whole words, case, paged selection, deletion and narrow layouts passed')

    await page.setViewportSize({ width: 1380, height: 862 })
    const second = await ctx.newPage()
    await second.goto(url)
    const other = second.locator('.ProseMirror').first()
    await other.waitFor()
    await open('Wave', 'Ocean')
    await button('预览替换').click()
    await button(/确认替换全部/).waitFor()
    const before = await read()
    await other.focus()
    await second.keyboard.insertText('其他窗口已改稿')
    await second.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
    await button(/确认替换全部/).click()
    await modal.getByRole('alert').waitFor()
    assert.equal(await read(), before)
    assert.deepEqual(errors, [])
    console.log('Stale replacements rejected after another window saved')
  } finally {
    await browser.close()
  }
}

async function main() {
  if (process.env.OCERA_URL) return verify(process.env.OCERA_URL)
  const { createServer } = await import('vite')
  const cacheDir = await mkdtemp(join(tmpdir(), 'ocera-search-test-'))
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
