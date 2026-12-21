import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// Keep this check separate from the interface dictionaries and multilingual
// manuscript fixtures, which intentionally contain non-English text.
test('GitHub documentation and contributor templates stay in English', () => {
  const files = [
    'README.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'CHANGELOG.md',
    'NOTICE.txt',
    'docs/operations.md',
    'docs/sync.md',
    'native/README.md',
    'tests/stats-README.md',
    '.github/ISSUE_TEMPLATE/bug.yml',
    '.github/pull_request_template.md',
    '.github/workflows/verify.yml',
  ]
  if (existsSync('wrangler.jsonc')) files.push('docs/cloudflare.md')
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (const [i, line] of lines.entries()) {
      assert.doesNotMatch(
        line,
        /[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]/u,
        file + ':' + (i + 1),
      )
    }
  }
})

test('The README includes both themes for each screenshot', () => {
  const readme = readFileSync('README.md', 'utf8')
  for (const view of ['writing', 'planet', 'people']) {
    for (const suffix of ['', '-dark']) {
      const path = 'docs/screenshots/' + view + suffix + '.jpg'
      assert.ok(readme.includes('"' + path + '"'), 'Missing README reference to ' + path)
      assert.ok(existsSync(path), 'Missing screenshot ' + path)
    }
  }
})
