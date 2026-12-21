// Build a new release next to the source checkout. Existing folders may hold production keys.
import { readFileSync, mkdirSync, copyFileSync, writeFileSync, readdirSync, chmodSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const output = resolve(process.argv[2] || '../Ocera-Cloudflare-' + version)
execFileSync(process.execPath, ['verify-release.mjs'], { stdio: 'inherit' })
execFileSync(process.execPath, ['package-downloads.mjs', '--check'], { stdio: 'inherit' })
mkdirSync(output, { mode: 0o700 })
const put = (source, target = source) => {
  mkdirSync(dirname(join(output, target)), { recursive: true })
  copyFileSync(source, join(output, target))
}
const files = {}
for (const path of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (path.isDirectory()) continue
  if (!path.isFile()) throw Error('Unsupported web resource')
  const file = join(path.parentPath, path.name)
  put(file)
  files[file] = createHash('sha256').update(readFileSync(file)).digest('hex')
}
for (const file of [
  'wrangler.jsonc',
  'NOTICE.txt',
  'download/catalog.json',
  'package-downloads.mjs',
  'cloudflare/worker.mjs',
  'cloudflare/storage.mjs',
  'cloudflare/preflight.mjs',
])
  put(file)
for (const name of ['accounts', 'errors', 'limits', 'records', 'schema', 'service', 'vault'])
  put('server/' + name + '.mjs')
for (const name of ['chapterCount', 'historyDiff', 'storage', 'storageJournal', 'types'])
  put('src/' + name + '.ts')
put('docs/cloudflare.md', 'Deployment.md')
put('cloudflare/publish.command', 'Deploy Ocera.command')
chmodSync(join(output, 'Deploy Ocera.command'), 0o700)
writeFileSync(join(output, 'web-files.json'), JSON.stringify(files, null, 2) + '\n')
writeFileSync(join(output, '.gitignore'), '.ocera-secrets*.json\n.dev.vars*\n.env*\n.wrangler/\ndist/\n')
console.log('Deployment directory:', output)
console.log('Keep .ocera-secrets.json private. Reuse the existing key for updates.')
