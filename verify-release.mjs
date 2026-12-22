import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const read = (file) => readFileSync(file, 'utf8')
const { version } = JSON.parse(read('package.json'))
const native = JSON.parse(read('download/catalog.json')).version
const lock = JSON.parse(read('package-lock.json'))
assert.equal(lock.version, version)
assert.equal(lock.packages[''].version, version)
assert.ok(read('NOTICE.txt').startsWith('Ocera ' + version + ' '))
assert.ok(read('CHANGELOG.md').includes('## ' + version + ' '))
assert.ok(read('native/android/AndroidManifest.xml').includes('android:versionName="' + native + '"'))
assert.ok(
  read('native/apple/build.sh').includes('CFBundleShortVersionString</key><string>' + native + '</string>'),
)
assert.equal(read('dist/' + version + '.html'), read('dist/index.html'))

// Read the generated manifest as data, without evaluating any bundled script.
const manifest = read('dist/sw.js').match(/^const assets = new Map\((.+)\)$/m)
assert.ok(manifest, 'Missing offline manifest')
const entries = JSON.parse(manifest[1])
const expected = new Map(entries)
assert.equal(expected.size, entries.length, 'Duplicate offline resource')
assert.ok(expected.has('/index.html') && expected.has('/' + version + '.html'))

// Walk the actual output tree. This also catches unexpected files left by earlier builds.
function verify(directory, prefix) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    const url = prefix + encodeURIComponent(entry.name)
    assert.ok(!url.startsWith('/images/'), 'Unexpected built-in sample artwork: ' + file)
    if (entry.isDirectory()) {
      verify(file, url + '/')
      continue
    }
    assert.ok(entry.isFile(), 'Unsupported entry ' + file)
    if (url === '/sw.js' || url === '/_headers' || url.startsWith('/downloads/')) continue
    assert.ok(expected.has(url), 'Unlisted resource ' + file)
    const digest = createHash('sha256').update(readFileSync(file)).digest('base64')
    assert.equal(expected.get(url), 'sha256-' + digest, 'Changed resource ' + file)
    expected.delete(url)
  }
}
verify('dist', '/')
assert.equal(expected.size, 0, 'Missing files ' + [...expected.keys()].join(', '))
console.log('Ocera %s · %d offline resources verified', version, entries.length)
