// Run against the built local app. This never opens an existing user profile.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const url = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
async function test() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(9500)
    await page.goto(url.href)
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    const header = page.locator('.top .brand')
    await header.waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    const resources = await page.evaluate(async () => {
      const manifest = await (await fetch('/manifest.webmanifest')).json()
      return [
        ...manifest.icons,
        ...Array.from(document.querySelectorAll('link[rel*=icon]'), (n) => ({
          src: n.href,
          sizes: n.sizes.value,
        })),
        { src: '/mark.svg' },
        { src: '/letters.svg' },
      ]
    })
    await context.setOffline(true)
    await page.reload()
    await header.waitFor()
    const decoded = await page.evaluate(async (resources) => {
      for (const { src, sizes, purpose } of resources) {
        const image = new Image()
        image.src = src
        await image.decode()
        if (sizes && sizes !== 'any' && image.naturalWidth + 'x' + image.naturalHeight !== sizes)
          throw Error('Incorrect sizes for ' + src)
        if (purpose !== 'maskable' && !/\/icon-\d+\.png$/.test(src)) continue
        // Ensure the entire silhouette fits even when the OS masks it to a disk.
        const canvas = document.createElement('canvas')
        const n = (canvas.width = canvas.height = image.naturalWidth)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const { data } = ctx.getImageData(0, 0, n, n)
        let count = 0
        for (let idx = 0; idx < n * n; idx++) {
          if (data[idx * 4 + 3] !== 255) throw Error('App tile must be opaque')
          if (data[idx * 4] < 150) continue
          count++
          if (Math.hypot((idx % n) + 0.5 - n / 2, Math.floor(idx / n) + 0.5 - n / 2) > 0.4 * n)
            throw Error('Mask crops the mark')
        }
        if (count < n * n * 0.1) throw Error('Empty tile')
      }
      return true
    }, resources)
    assert.ok(decoded)
    for (const width of [1440, 1024, 761, 760, 390, 320]) {
      await page.setViewportSize({ width, height: 840 })
      assert.equal(await header.locator('.ocera-letters').isVisible(), width > 760)
      assert.ok(await header.locator('.ocera-emblem').isVisible())
      await page.waitForFunction(
        (variant) => {
          const img = document.querySelector('.brand .ocera-sampled.ready img')
          return img?.complete && img.naturalWidth > 0 && img.currentSrc.includes('/brand/' + variant + '-')
        },
        width > 760 ? 'header' : 'symbol',
      )
      assert.equal(await header.locator('.ocera-sampled').evaluate((el) => getComputedStyle(el).opacity), '1')
      const rect = await header.boundingBox()
      const nav = await page.locator('.top nav').boundingBox()
      assert.ok(rect.x + rect.width <= nav.x, 'Header overlaps at ' + width)
    }
    const color = () => header.locator('.ocera-emblem').evaluate((n) => getComputedStyle(n).fill)
    const initial = await color()
    await button('深色模式').click()
    await page.waitForFunction(
      (c) => getComputedStyle(document.querySelector('.ocera-emblem')).fill !== c,
      initial,
    )
    await header.click()
    await page.locator('.library-page').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.library-page').waitFor({ state: 'hidden' })
    const indicator = () =>
      header.evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el, '::after').content])
    assert.deepEqual(await indicator(), ['none', 'none'])
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await header.evaluate((el) => el === document.activeElement), true)
    assert.notEqual((await indicator())[1], 'none')
    await page.keyboard.press('Enter')
    await page.locator('.library-page').waitFor()
    await page.keyboard.press('Escape')
    assert.equal((await indicator())[0], 'none')
    console.log('Offline icons, cropping, headers, themes and library navigation passed')
  } finally {
    await browser.close()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
