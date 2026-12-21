// Optional asset rebuild after editing Brand.tsx, independent of startup and typing.
// Render the shared vector artwork at 8x the target density, then average premultiplied pixels.
const fs = require('node:fs')
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const drawing = fs
  .readFileSync('src/Brand.tsx', 'utf8')
  .match(/<svg[\s\S]*?<\/svg>/)[0]
  .replaceAll('className=', 'class=')
  .replaceAll('fillRule=', 'fill-rule=')
const directory = 'public/brand'
fs.mkdirSync(directory, { recursive: true })
async function run() {
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  try {
    const page = await browser.newPage()
    await page.setContent(drawing)
    for (const tone of ['light', 'dark'])
      for (const square of [false, true]) {
        const width = square ? 30 : 126,
          height = square ? 30 : 36
        const file = directory + '/' + (square ? 'symbol' : 'header') + '-' + tone
        for (const scale of [1, 2, 3]) {
          const out = await page.evaluate(
            ({ width, height, square, tone, scale }) => {
              const svg = document.querySelector('svg').cloneNode(true)
              document.body.append(svg)
              svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
              svg.setAttribute('width', width)
              svg.setAttribute('height', height)
              svg.removeAttribute('aria-hidden')
              svg.setAttribute('aria-label', 'Ocera')
              svg.setAttribute('role', 'img')
              svg.querySelector('.ocera-emblem').setAttribute('fill', tone === 'dark' ? '#86dfcc' : '#116c62')
              svg.querySelector('.ocera-letters').setAttribute('fill', tone === 'dark' ? '#f4faf8' : '#112f30')
              if (square) {
                svg.setAttribute('viewBox', '0 0 640 640')
                svg.querySelector('.ocera-letters').remove()
              }
              const N = 8,
                w = width * scale,
                h = height * scale,
                canvas = document.createElement('canvas')
              canvas.width = w * N
              canvas.height = h * N
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              for (const path of svg.querySelectorAll('path')) {
                const m = path.getCTM()
                ctx.setTransform(new DOMMatrix().scale(scale * N).multiply(m))
                ctx.fillStyle = path.parentElement.getAttribute('fill')
                ctx.fill(new Path2D(path.getAttribute('d')), path.getAttribute('fill-rule') || 'nonzero')
              }
              const data = ctx.getImageData(0, 0, w * N, h * N).data
              const small = document.createElement('canvas')
              small.width = w
              small.height = h
              const dest = small.getContext('2d')
              const out = dest.createImageData(w, h)
              for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                  let r = 0,
                    g = 0,
                    b = 0,
                    a = 0
                  for (let dy = 0; dy < N; dy++)
                    for (let dx = 0; dx < N; dx++) {
                      const k = 4 * ((y * N + dy) * w * N + x * N + dx)
                      const alpha = data[k + 3]
                      r += data[k] * alpha
                      g += data[k + 1] * alpha
                      b += data[k + 2] * alpha
                      a += alpha
                    }
                  if (a) out.data.set([r / a, g / a, b / a, a / (N * N)], 4 * (y * w + x))
                }
              dest.putImageData(out, 0, 0)
              const edges = new Set(out.data.filter((_, i) => i % 4 === 3)).size
              svg.remove()
              svg.removeAttribute('width')
              svg.removeAttribute('height')
              return { svg: svg.outerHTML, png: small.toDataURL().split(',')[1], edges }
            },
            { width, height, square, tone, scale },
          )
          assert.ok(out.edges > 40)
          if (scale === 1) fs.writeFileSync(file + '.svg', out.svg + '\n')
          fs.writeFileSync(file + '-' + scale + 'x.png', Buffer.from(out.png, 'base64'))
          console.log(file, scale, out.edges)
        }
      }
  } finally {
    await browser.close()
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
