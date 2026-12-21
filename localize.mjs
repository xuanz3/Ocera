// Translate UI literals at the source level, never text nodes from a manuscript or user fields.
import ts from 'typescript'
import { readFileSync } from 'node:fs'
const known = new Set(
  Object.keys(JSON.parse(readFileSync(new URL('./src/locales/en.json', import.meta.url), 'utf8'))),
)
const labels = new Set([
  'title',
  'label',
  'placeholder',
  'aria-label',
  'alt',
  'aria-description',
  'aria-valuetext',
])
export function localize(source, id, collect) {
  const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const edits = []
  const push = (start, end, code) => edits.push({ start, end, code })
  function lookup(key) {
    if (!/[\u3400-\u9fff]/.test(key)) return false
    collect?.(key)
    return known.has(key)
  }
  function literal(node) {
    if (ts.isConditionalExpression(node)) {
      literal(node.whenTrue)
      literal(node.whenFalse)
    } else if (ts.isStringLiteral(node) && lookup(node.text))
      push(node.getStart(file), node.end, '__ocT(' + node.getText(file) + ')')
  }
  function visit(node) {
    if (ts.isJsxText(node)) {
      const raw = node.text.trim()
      const value = raw.replace(/\s*\n\s*/g, ' ')
      if (value && lookup(value)) {
        const parent = node.parent
        const tag = parent.openingElement?.tagName?.getText(file)
        if (
          tag === 'option' &&
          !parent.openingElement.attributes.properties.some((p) => p.name?.text === 'value')
        )
          return
        const start = node.pos + node.text.indexOf(raw)
        push(start, start + raw.length, '{__ocT(' + JSON.stringify(value) + ')}')
      }
    } else if (ts.isJsxAttribute(node) && labels.has(node.name.text) && node.initializer) {
      const init = node.initializer
      if (ts.isStringLiteral(init) && lookup(init.text))
        push(init.getStart(file), init.end, '{__ocT(' + JSON.stringify(init.text) + ')}')
      else if (ts.isJsxExpression(init) && init.expression) literal(init.expression)
    } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent) && node.expression) {
      literal(node.expression)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (!edits.length) return source
  for (const { start, end, code } of edits.sort((a, b) => b.start - a.start))
    source = source.slice(0, start) + code + source.slice(end)
  return "import {t as __ocT} from './i18n'\n" + source
}
export const translationPlugin = {
  name: 'ocera-ui',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('.tsx') && id.includes('/src/')) return { code: localize(code, id), map: null }
  },
}
