// Isolated headless Chromium smoke test. Only the statistics component and invented
// numeric deltas are used. No production profile, remote server, account or real text.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const path = require('node:path')
const result = buildSync({
  stdin: {
    resolveDir: path.resolve(__dirname, '..'),
    loader: 'tsx',
    contents: `
  import {createRoot} from 'react-dom/client'
  import {useState} from 'react'
  import {StudioStats,Pace,recordWriting} from './src/StudioStats'
  window.delta=n=>recordWriting('privateProjectId','privateChapterId',n)
  function Test(){
    const [open,toggle]=useState(true)
    return <><Pace open={()=>toggle(true)}/>{open&&<StudioStats close={()=>toggle(false)}/>}</>
  }
  createRoot(document.querySelector('main')).render(<Test/>)
`,
  },
  bundle: true,
  write: false,
  outfile: 'bench.js',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const js = result.outputFiles.find((x) => x.path.endsWith('.js')).text
const css = result.outputFiles.find((x) => x.path.endsWith('.css')).text
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()
async function run() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  const errors = []
  try {
    async function page(width) {
      const p = await browser.newPage({ viewport: { width, height: 790 } })
      p.setDefaultTimeout(6500)
      p.on('pageerror', (err) => errors.push(err.message))
      await p.route('**/*', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<meta charset="utf-8"><main></main>' }),
      )
      await p.goto('http://localhost:5068/')
      await p.addStyleTag({ content: css })
      await p.addScriptTag({ content: js })
      await click(p, '冲刺与拼字')
      return p
    }
    const host = await page(1050)
    await click(host, '合作目标')
    await click(host, '创建房间')
    for (const width of [390, 730]) {
      const guest = await page(width)
      await click(host, '邀请同伴')
      const code = await host.getByLabel('邀请代码', { exact: true }).inputValue()
      await click(guest, '加入房间')
      await guest.getByLabel('粘贴房主的邀请代码').fill(code)
      await click(guest, '生成应答码')
      const answer = await guest.getByLabel('应答码', { exact: true }).inputValue()
      await host.getByLabel('粘贴对方的应答码').fill(answer)
      await click(host, '建立直连')
      await guest.getByText(/房主开始计时后/).waitFor()
      await host.getByText(width === 390 ? '座位 2' : '座位 3', { exact: true }).waitFor()
    }
    const pages = browser.contexts().map((c) => c.pages()[0])
    await click(host, '开始计时')
    for (const [index, p] of pages.entries()) {
      await click(p, '回到写作')
      await p.evaluate((index) => {
        window.delta((index + 1) * 50)
        window.delta(-10)
      }, index)
      await click(p, '创作统计与拼字')
    }
    for (const p of pages) await p.getByText(/团队 270 \/ 500 字/).waitFor()
    await click(host, '提前结束')
    for (const p of pages) {
      await p.locator('.st-big').filter({ hasText: '已结束' }).waitFor()
      assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage).includes('private'))))
    }
    await click(host, '今日与月历')
    assert.equal(await host.locator('.st-big').innerText(), '40')
    await click(host, '周月报')
    await click(host, '月报')
    await host.getByText('40 字', { exact: true }).waitFor()
    await host.reload()
    await host.addScriptTag({ content: js })
    assert.equal(await host.locator('.st-big').innerText(), '40')
    assert.deepEqual(errors, [])
    console.log('Three paired clients shared sprint progress and kept statistics local after reload')
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
