const { test } = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const { buildSync } = require('esbuild')
const { resolve } = require('node:path')
const built = buildSync({
  stdin: {
    contents: `import {createRoot} from 'react-dom/client'
import StoryReplay from './StoryReplay'
import {sample} from '../tests/replay-data.mjs'
import './style.css'
const root=createRoot(document.getElementById('root'))
const data=sample()
root.render(<StoryReplay {...data} close={()=>root.render(null)} jump={(id,quote)=>window.lastJump={id,quote}}/>)`,
    resolveDir: resolve(__dirname, '../src'),
    loader: 'tsx',
  },
  bundle: true,
  outdir: 'memory',
  write: false,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const text = (type) => built.outputFiles.find((file) => file.path.endsWith(type)).text
test('Narrow replay screens respect spoiler controls, navigation, pause and source links', async (t) => {
  const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await chromium.launch({ headless: true, ...launch })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><style>' +
        text('.css') +
        '</style><div id="root"></div><script type="module">' +
        text('.js') +
        '</script>',
    }),
  )
  await page.goto('https://ocera.invalid/')
  const panel = page.getByRole('dialog')
  const click = (name) => panel.getByRole('button', { name, exact: true }).first().click()
  await panel.waitFor()
  assert.equal(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true)
  assert.equal(await panel.getByRole('slider').getAttribute('max'), '2')
  assert.doesNotMatch(await panel.textContent(), /未来|卧底|已删事件/)
  await click('读者')
  await click('截至本章的状态')
  assert.doesNotMatch(await panel.textContent(), /隐瞒|隐藏|侦探|内部引句|真相|见证人/)
  await click('本章变化')
  await click('作者')
  await panel.getByLabel('人物视角').selectOption('w')
  assert.doesNotMatch(await panel.textContent(), /作者机密|内部引句|秘密字段/)
  await click('查看后续')
  assert.equal(await panel.getByRole('slider').getAttribute('max'), '4')
  await click('下一章')
  await click('回到当前章')
  await click('播放回放')
  await click('暂停回放')
  assert.equal(await panel.getByRole('slider').inputValue(), '1')
  await panel.getByLabel('回放作品').selectOption('empty')
  await panel.getByText('这部作品还没有可回放的章节。').waitFor()
  await panel.getByLabel('回放作品').selectOption('a')
  await click('作者')
  await click('回第二章原文')
  assert.deepEqual(await page.evaluate(() => window.lastJump), { id: 'c1', quote: '内部引句' })
  assert.deepEqual(errors, [])
})
