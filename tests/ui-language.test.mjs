import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { localize } from '../localize.mjs'
test('Five locales cover static labels without translating manuscripts or unvalued options', () => {
  const keys = new Set()
  for (const file of readdirSync('src').filter((name) => name.endsWith('.tsx'))) {
    localize(readFileSync('src/' + file, 'utf8'), file, (key) => keys.add(key))
  }
  let baseline
  for (const language of ['en', 'ja', 'ko', 'zh-TW']) {
    const entries = JSON.parse(readFileSync('src/locales/' + language + '.json', 'utf8'))
    for (const key of keys) assert.ok(entries[key]?.trim(), language + ' missing ' + key)
    baseline ??= Object.keys(entries).sort()
    assert.deepEqual(Object.keys(entries).sort(), baseline)
  }
  const tsx = localize(
    '<div><option>写作</option><p>{chapter.text}</p><input value="写作"/><button>写作</button></div>',
    'test.tsx',
  )
  assert.match(tsx, /<option>写作<\/option><p>\{chapter.text\}<\/p><input value="写作"\/>/)
  assert.match(tsx, /<button>\{__ocT\("写作"\)\}<\/button>/)
})
