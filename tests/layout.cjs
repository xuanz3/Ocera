// All layout checks use isolated profiles with the local demo. No author data is read.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const home = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(home.hostname))
const engines = process.argv.slice(2)
const widths = [1440, 1120, 1024, 768, 680, 390, 320]

// Check geometry directly so a text label slipping below an icon also fails on a scrollable page.
function measure(mode) {
  const errors = []
  const q = (selector, root = document) => root.querySelector(selector)
  const rect = (node) => node.getBoundingClientRect()
  const middle = (r) => r.top + r.height / 2
  function within(label, a, b, tolerance = 1.5) {
    if (Math.abs(a - b) > tolerance) errors.push(label + ' (' + a + ' vs ' + b + ')')
  }
  function fits(element) {
    if (element.scrollWidth > element.clientWidth + 1)
      errors.push(element.className + ' overflow ' + (element.scrollWidth - element.clientWidth))
  }
  fits(document.documentElement)
  fits(q('.app'))
  if (mode === 'write') {
    for (const row of document.querySelectorAll('.rail-tabs,.type-actions,dialog[open]')) fits(row)
    for (const button of document.querySelectorAll('.type-actions button')) {
      if (rect(button).height > 64) errors.push('stacked button ' + button.textContent)
    }
    return errors
  }
  fits(q('.sp-main'))
  const nav = rect(q('.top nav'))
  for (const child of q('.top nav').children) {
    const bounds = rect(child)
    if (bounds.width && (bounds.left < nav.left - 1 || bounds.right > nav.right + 1))
      errors.push('navigation indicator or button extends beyond the segment')
  }
  const active = rect(q('.sp-nav [aria-current=page]'))
  if (active.left < -1 || active.right > innerWidth + 1) errors.push('active tab is out of view')
  const field = q('.sp-main .query-field'),
    frame = rect(field)
  fits(field)
  let end = frame.left
  for (const child of field.children) {
    const r = rect(child)
    within(child.tagName + ' search alignment', middle(frame), middle(r))
    if (r.left < end - 1 || r.right > frame.right + 1 || r.top < frame.top - 1 || r.bottom > frame.bottom + 1)
      errors.push('search contents collide or escape the field')
    end = r.right
  }
  const input = getComputedStyle(q('input', field))
  if (parseFloat(input.borderTopWidth) || input.boxShadow !== 'none' || input.outlineStyle !== 'none')
    errors.push('second input frame')
  if (mode === 'person') {
    const cards = [...document.querySelectorAll('.oa-person')]
    const lines = new Map()
    for (const card of cards) {
      fits(card)
      const box = rect(card)
      const foot = rect(q('.oa-chapter-links', card))
      if (lines.has(box.top)) {
        const line = lines.get(box.top)
        within('card baseline', line.bottom, box.bottom)
        within('chapter divider', line.footer, foot.top)
      } else lines.set(box.top, { bottom: box.bottom, footer: foot.top })
    }
    if (
      cards.length < 3 ||
      (innerWidth >= 1400 && lines.size !== 1) ||
      (innerWidth < 500 && lines.size !== cards.length)
    )
      errors.push('card columns')
  }
  if (mode === 'timeline') {
    const sort = rect(q('.oa-sort select')),
      icon = rect(q('.oa-sort svg'))
    if (icon.width) within('sort icon', middle(sort), middle(icon))
    for (const control of document.querySelectorAll('.oa-filters select,.oa-filters button')) {
      const box = rect(control)
      within('filter height', box.height, frame.height)
      if (innerWidth >= 1400) within('filter alignment', middle(box), middle(frame))
      if (box.left < 0 || box.right > innerWidth) errors.push('filter clipped')
    }
    if (rect(q('.oa-timeline')).top < rect(q('.oa-tools')).bottom) errors.push('toolbar covers entry')
  }
  if (mode === 'read') {
    const a = rect(q('.reading-column')),
      b = rect(q('.chapter-checks'))
    if (innerWidth >= 1024) within('reading columns', a.top, b.top)
    if (innerWidth < 500 && b.top < a.bottom) errors.push('stacked reading sections overlap')
  }
  return errors
}

async function run(engine) {
  const browser = await engine.launch(
    engine === chromium
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {},
  )
  const errors = []
  try {
    for (const dark of [true, false]) {
      const lang = dark ? 'zh-CN' : 'en'
      const page = await browser.newPage({
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        viewport: { width: 1440, height: 850 },
      })
      page.setDefaultTimeout(4500)
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.addInitScript(
        ({ lang, dark }) => {
          localStorage.setItem('ocera:locale', lang)
          localStorage.setItem('ocera:style', JSON.stringify({ dark }))
          if (dark) localStorage.setItem('ocera:chapter:mist-demoharbor', 'ch1')
        },
        { lang, dark },
      )
      await page.goto(home.href)
      await page.locator('.app .top').waitFor()
      for (const width of widths) {
        await page.setViewportSize({ width, height: 820 })
        for (const mode of ['person', 'timeline', 'read', 'write']) {
          const label = [engine.name(), lang, width, mode].join(' ')
          const check = async () => {
            await page.evaluate(
              () =>
                new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
            )
            const found = await page.evaluate(measure, mode)
            for (const issue of found) errors.push(label + ' ' + issue)
          }
          await page.evaluate(
            (route) => {
              location.hash = '#/' + route
            },
            mode === 'write' ? mode : 'world/' + mode,
          )
          if (mode === 'write') {
            await page.locator('.toolbar .type-button').click()
            await page.locator('.type-actions').waitFor()
            await check()
            await page.keyboard.press('Escape')
            await page.locator('.type-actions').waitFor({ state: 'hidden' })
            continue
          }
          const field = page.locator('.page-' + mode + ' .query-field')
          const input = field.locator('input')
          await input.focus()
          await check()
          await input.fill('zz-no-hit-未找到')
          const clear = field.locator('button')
          await clear.waitFor()
          if (mode === 'read') await page.locator('.check-list [role=status]').waitFor()
          const offCenter = await field.evaluate((f) =>
            [...f.children].some((n) => {
              const a = n.getBoundingClientRect(),
                b = f.getBoundingClientRect()
              return Math.abs(a.top + a.bottom - b.top - b.bottom) > 3
            }),
          )
          if (offCenter) errors.push(label + ' clear button alignment')
          await clear.click()
          assert.equal(await input.inputValue(), '', label)
          assert.ok(await input.evaluate((n) => document.activeElement === n), label + ' lost search focus')
          if (mode === 'read') await page.locator('.check-list .sp-row').first().waitFor()
          if (mode === 'timeline') {
            await page.locator('.oa-sort select').selectOption('book')
            await page.locator('.oa-replay').click()
            const usable = await page.locator('.sr-views select').evaluate((n) => {
              const style = getComputedStyle(n)
              return n.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
            })
            if (usable < 42) errors.push(label + ' replay selector inner width ' + usable)
            await page.keyboard.press('Escape')
            await page.locator('.sr-views').waitFor({ state: 'hidden' })
          }
        }
      }
      await page.close()
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'layout OK', widths.join(', '), 'zh-CN dark + en light')
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const name of engines.length ? engines : ['chromium']) {
    assert.ok(['chromium', 'webkit'].includes(name))
    await run(name === 'webkit' ? webkit : chromium)
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
