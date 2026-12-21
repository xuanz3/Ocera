// Standalone form in a disposable context. Build into memory without writing dist.
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
async function run() {
  const { build } = await import('vite')
  const root = path.resolve(__dirname, '..')
  const entry = path.join(root, 'src', 'profile-fixture.tsx')
  const bundle = await build({
    root,
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'fixture',
        resolveId(id) {
          if (id === entry) return entry
        },
        load(id) {
          if (id === entry)
            return `
import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ProfileFields} from './ProfileFields'
import './record.css'
import './style.css'
function Host(){
  const [rows,set]=useState([])
  return <form className="rf-editor" onSubmit={e=>{e.preventDefault();window.saves=(window.saves||0)+1}}>
  <ProfileFields value={rows} onChange={set}/><button type="submit">保存人物</button>
  <output hidden>{JSON.stringify(rows)}</output></form>
}
createRoot(document.getElementById('fixture')).render(<Host/>)
`
        },
      },
    ],
    build: { write: false, lib: { entry, name: 'Fixture', formats: ['iife'] } },
  })
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    const p = await browser.newPage({ viewport: { width: 320, height: 690 }, hasTouch: true })
    await p.route('**/*', (route) => route.abort())
    p.setDefaultTimeout(2500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.setContent('<main id="fixture" style="max-width:284px;margin:auto"></main>')
    await p.addStyleTag({ content: output.find((o) => o.fileName.endsWith('.css')).source })
    await p.addScriptTag({ content: output.find((o) => o.type === 'chunk').code })
    const click = (name) => p.getByRole('button', { name }).first().click()
    const rows = async () => JSON.parse(await p.locator('output').textContent())
    const fits = async () =>
      assert.ok(await p.locator('.pf').evaluate((el) => el.scrollWidth <= el.clientWidth))
    assert.equal(await p.locator('.pf-option').count(), 0)
    await click('人物档案')
    await fits()
    await click('短期目标')
    await p.locator('textarea').fill('寻找旧港的钟')
    await click('完成')
    await click('完整')
    await click('家庭与社会')
    await click('家族起源')
    await p.locator('textarea').fill('暮港')
    await click('完成')
    await click('快速')
    await p.getByLabel('搜索人物档案').fill('暮港')
    await p.keyboard.press('Enter')
    assert.equal(await p.locator('textarea').inputValue(), '暮港')
    await click('完成')
    await click('自定义')
    await p.getByLabel('分组名称').fill('航海履历')
    await p.getByLabel('字段名称').fill('第一次出海')
    await p.keyboard.press('Enter')
    await p.locator('textarea').fill('季风将至'.repeat(200))
    await click('完成')
    await fits()
    assert.equal((await rows()).length, 3)
    await click('家族起源')
    await p.locator('textarea').fill('')
    await click('完成')
    await click('人物档案')
    assert.equal(await p.evaluate(() => window.saves || 0), 0)
    await click('保存人物')
    assert.equal(await p.evaluate(() => window.saves), 1)
    assert.deepEqual(
      (await rows()).map((r) => r.label),
      ['短期目标', '第一次出海'],
    )
    assert.deepEqual(errors, [])
    console.log('Narrow profile editing, searching, custom groups and saving passed')
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
