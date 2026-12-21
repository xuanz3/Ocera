import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const file = '.ocera-secrets.json'
const info = statSync(file)
assert.ok(info.isFile() && (process.platform === 'win32' || !(info.mode & 0o077)), '请将密钥文件的权限设为 600')
const secrets = JSON.parse(readFileSync(file, 'utf8'))
assert.ok(Object.keys(secrets).sort().join(',') === 'OCERA_CREATOR_CODE,OCERA_STORAGE_KEY', '密钥配置项不符')
assert.ok(/^[0-9a-f]{64}$/i.test(secrets.OCERA_STORAGE_KEY), '存储密钥格式不正确')
const code = secrets.OCERA_CREATOR_CODE
assert.ok(
  typeof code === 'string' && code.length >= 8 && code.length <= 128 && code.trim() === code,
  '请检查邀请码格式',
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
    assert.ok(entry.isFile() && expected.has(path), '发现未列入清单的文件，请移出部署目录后重试 ' + path)
    const data = readFileSync(path)
    assert.ok(!data.includes(code) && !data.includes(secrets.OCERA_STORAGE_KEY), '请移除公开目录内的私密配置')
    assert.ok(
      createHash('sha256').update(data).digest('hex') === expected.get(path),
      '网页文件有变动，请重新生成部署包 ' + path,
    )
    expected.delete(path)
  }
}
verify('dist')
assert.ok(!expected.size, '部署文件不完整')
console.log('网页资源与密钥配置检查通过。')
