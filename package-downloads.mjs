import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const { version, files } = JSON.parse(readFileSync('./download/catalog.json', 'utf8'))
// A clean Workers build has no access to the maintainer's release directory.
const source = process.env.OCERA_RELEASE_DIR || join('download', 'packages', version)
const root = 'dist/downloads'
const dest = join(root, version)
const check = process.argv.includes('--check')
const input = check ? dest : source
if (!existsSync(input)) {
  throw Error('Missing release directory: ' + input)
}
if (!existsSync('dist/download/index.html')) throw Error('Build the web app first')
const hashes = []
const entries = Object.values(files).map(({ name, sha256, bytes }) => {
  if (!/^Ocera-[\w-]+\.(apk|zip)$/.test(name)) throw Error('Unsupported package name')
  const data = readFileSync(join(input, name))
  if (data.length !== bytes || createHash('sha256').update(data).digest('hex') !== sha256)
    throw Error('Invalid package: ' + name)
  hashes.push(sha256 + '  ' + name + '\n')
  return { name, data }
})
entries.push(
  { name: 'SHA256SUMS.txt', data: Buffer.from(hashes.join('')) },
  { name: 'NOTICE.txt', data: readFileSync('NOTICE.txt') },
)
if (!check) mkdirSync(dest, { recursive: true })
for (const { name, data } of entries) {
  const file = join(dest, name)
  if (check) {
    if (!readFileSync(file).equals(data)) throw Error('Download mismatch: ' + name)
  } else writeFileSync(file, data)
}
console.log('Ocera', version, '·', hashes.length, 'verified native downloads')
