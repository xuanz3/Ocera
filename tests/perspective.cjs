// Compile the component and a synthetic form in memory. No application data,
// dev server, build folder or existing browser session is used.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { build } = require('esbuild')

async function main() {
  const bundle = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {useState} from 'react'
      import {createRoot} from 'react-dom/client'
      import './src/style.css'
      import './src/record.css'
      import {KnowledgeFields} from './src/KnowledgeFields.tsx'
      const p={
        books:[{id:'a',title:'海风'},{id:'b',title:'潮汐'}],
        chapters:[{id:'a1',bookId:'a',title:'起风了'},{id:'a2',bookId:'a',title:'旧船',deleted:1},{id:'b1',bookId:'b',title:'退潮以后'.repeat(20)}],
        people:[{id:'lin',name:'林'}]
      }
      function Fixture(){
        const [value,set]=useState()
        const [source,link]=useState('a1')
        return <div className="dialog-body">
        <form className="rf-editor" onSubmit={e=>{e.preventDefault();window.submits++}}>
          <KnowledgeFields p={p} chapterId={source} value={value} onChange={set}/>
          <button type="button" onClick={()=>link('')}>解除关联</button>
        </form><output>{JSON.stringify(value)??'default'}</output></div>
      }
      window.submits=0
      createRoot(document.getElementById('root')).render(<Fixture/>)
    `,
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    outdir: 'memory',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    const page = await browser.newPage({ viewport: { width: 340, height: 820 } })
    page.setDefaultTimeout(3800)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.setContent('<div id="root"></div>')
    await page.addStyleTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.css')).text })
    await page.addScriptTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.js')).text })
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const value = () => page.locator('output').textContent()
    const field = (name) => page.getByLabel(name, { exact: true })
    await page.locator('summary').click()
    assert.equal(await value(), 'default')
    await click('按对象')
    assert.deepEqual(JSON.parse(await value()), [{ personId: '', chapterId: 'a1' }])
    assert.equal(await field('获知章节 1').locator('option').count(), 2)
    await click('添加知情者')
    assert.equal(await field('知情者 2').inputValue(), 'lin')
    assert.ok(
      await field('知情者 2')
        .locator('option')
        .first()
        .evaluate((option) => option.disabled),
    )
    await field('获知章节 2').selectOption('b1')
    const rules = await value()
    assert.deepEqual(JSON.parse(rules), [
      { personId: '', chapterId: 'a1' },
      { personId: 'lin', chapterId: 'b1' },
    ])
    await click('仅作者')
    assert.equal(await value(), '[]')
    await click('按对象')
    assert.equal(await value(), rules)
    for (const width of [340, 768]) {
      await page.setViewportSize({ width, height: 820 })
      assert.equal(await page.locator('.oc-knowledge').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    }
    await click('移除获知记录 2')
    await click('移除获知记录 1')
    assert.equal(await value(), '[]')
    await click('默认')
    await click('解除关联')
    await click('按对象')
    assert.equal(await value(), '[]')
    await page.getByLabel('首次获知章节').selectOption('b1')
    assert.deepEqual(JSON.parse(await value()), [{ personId: '', chapterId: 'b1' }])
    assert.equal(await page.locator('form').count(), 1)
    assert.equal(await page.evaluate(() => window.submits), 0)
    assert.deepEqual(errors, [])
    console.log('Knowledge rules passed on narrow screens and across books')
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
