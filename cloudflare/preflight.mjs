import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const file = '.ocera-secrets.json'
const info = statSync(file)
assert.ok(
  info.isFile() && (process.platform === 'win32' || !(info.mode & 0o077)),
  'Set the permissions on the secrets file to 600',
)
const secrets = JSON.parse(readFileSync(file, 'utf8'))
assert.ok(
  Object.keys(secrets).sort().join(',') === 'OCERA_CREATOR_CODE,OCERA_STORAGE_KEY',
  'Unexpected entries in the secrets file',
)
assert.ok(/^[0-9a-f]{64}$/i.test(secrets.OCERA_STORAGE_KEY), 'Invalid storage key format')
const code = secrets.OCERA_CREATOR_CODE
assert.ok(
  typeof code === 'string' && code.length >= 8 && code.length <= 128 && code.trim() === code,
  'Check the invitation code format',
)
const expected = new Map(Object.entries(JSON.parse(readFileSync('web-files.json', 'utf8'))))
function verify(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      verify(path)
      continue
    }
    if (entry.name === '.DS_Store' && entry.isFile()) continue
    assert.ok(
      entry.isFile() && expected.has(path),
      'Move this unlisted file outside the deployment directory and retry: ' + path,
    )
    const data = readFileSync(path)
    assert.ok(
      !data.includes(code) && !data.includes(secrets.OCERA_STORAGE_KEY),
      'Remove secrets from the public directory',
    )
    assert.ok(
      createHash('sha256').update(data).digest('hex') === expected.get(path),
      'Rebuild the deployment package. This asset has changed: ' + path,
    )
    expected.delete(path)
  }
}
verify('dist')
assert.ok(!expected.size, 'Missing deployment files')
console.log('Web assets and secrets passed validation.')
