import type { Book, Project } from './types.ts'

export type Term = {
  name: string
  kind: string
  description: string
  profile?: 'person' | 'place'
  id?: string
  index?: number
}
export function dictionary(p: Project, b?: Book): Term[] {
  const all: Term[] = []
  for (const person of p.people) {
    const names = [person.name, ...(person.aliases || '').split(/[,，、\s]+/)].filter(Boolean)
    for (const name of new Set(names))
      all.push({
        name,
        kind: name === person.name ? '人物' : '别名',
        profile: 'person',
        id: person.id,
        description: [name === person.name ? '' : person.name, person.role, person.bio]
          .filter(Boolean)
          .join(' · '),
      })
  }
  for (const t of p.places)
    all.push({ name: t.name, kind: '地点', profile: 'place', id: t.id, description: t.bio })
  b?.terms?.forEach((t, index) => all.push({ ...t, index }))
  return all
}
export type FormatOptions = { spaces: boolean; blank: boolean; marks: boolean; indent: boolean }
export function formatProse(text: string, opts: FormatOptions) {
  let blank = false
  const result: string[] = []
  for (let s of text.split('\n')) {
    if (opts.spaces)
      s = s
        .replace(/[ \t\u3000]+$/gu, '')
        .replace(/(?<=[\p{Script=Han}，。！？])[ \t\u3000]+(?=[\p{Script=Han}，。！？])/gu, '')
    if (opts.blank && !s.trim() && blank) continue
    blank = !s.trim()
    if (opts.marks)
      s = s
        .replace(
          /(?<=\p{Script=Han})[,!?;:](?=[\p{Script=Han}”」』\s]|$)/gu,
          (c) => '，！？；：'[',!?;:'.indexOf(c)],
        )
        .replace(/(?<=\p{Script=Han})\.{3,6}(?=[\p{Script=Han}”」』\s]|$)/gu, '……')
        .replace(/(?<=\p{Script=Han})\.(?=[\p{Script=Han}”」』\s]|$)/gu, '。')
    if (opts.indent && /^[ \t\u3000]*[“‘「『《\p{Script=Han}]/u.test(s)) s = '　　' + s.trimStart()
    result.push(s)
  }
  return result.join('\n')
}
export type Issue = { at: number; source: string; suggestion?: string; reason: string }
const fixes: Record<string, string> = {
  迫不急待: '迫不及待',
  再接再励: '再接再厉',
  一愁莫展: '一筹莫展',
  不径而走: '不胫而走',
  既使: '即使',
  凑和: '凑合',
  一如继往: '一如既往',
  不知所错: '不知所措',
  默守成规: '墨守成规',
  名符其实: '名副其实',
  走头无路: '走投无路',
  震憾: '震撼',
  按步就班: '按部就班',
  穿流不息: '川流不息',
  一副画: '一幅画',
}
export function proof(text: string) {
  const issues: Issue[] = []
  const inspect = (pattern: RegExp, reason: string, fix: (s: string) => string) => {
    for (const m of text.matchAll(pattern)) {
      const suggestion = fix(m[0])
      if (m[0] !== suggestion) issues.push({ at: m.index!, source: m[0], reason, suggestion })
      if (issues.length >= 400) break
    }
  }
  inspect(new RegExp(Object.keys(fixes).join('|'), 'gu'), '常见误写', (s) => fixes[s])
  inspect(/([的了在是和把被])\1+|([，、。；：])\2+/gu, '可能重复', (s) => s[0])
  inspect(
    /(?<=\p{Script=Han})[,!?;:](?=[\p{Script=Han}”」』\s]|$)/gu,
    '中文标点',
    (s) => '，！？；：'[',!?;:'.indexOf(s)],
  )
  for (const pair of ['“”', '‘’', '「」', '『』', '（）', '《》', '【】']) {
    const missing: number[] = []
    let pos = 0
    while (pos < text.length && issues.length < 400) {
      const c = text[pos]
      if (c === pair[0]) missing.push(pos)
      if (c === pair[1] && missing.pop() === undefined)
        issues.push({ at: pos, source: c, reason: '缺少左符号 ' + pair[0] })
      pos++
    }
    for (const at of missing.slice(0, 50)) issues.push({ at, source: pair[0], reason: '未找到 ' + pair[1] })
  }
  return issues.sort((a, b) => a.at - b.at).slice(0, 100)
}
export function revise(text: string, changes: Issue[]) {
  let tail = text
  for (const item of changes.slice().sort((a, b) => b.at - a.at)) {
    if (item.suggestion === undefined || !tail.startsWith(item.source, item.at)) continue
    tail = tail.slice(0, item.at) + item.suggestion + tail.slice(item.at + item.source.length)
  }
  return tail
}
export function renamed(p: Project, from: string, to: string, ids: Set<string>) {
  const swap = (s: string) => (from ? s.replaceAll(from, () => to) : s)
  return {
    ...p,
    chapters: p.chapters.map((c) =>
      ids.has(c.id) && !c.deleted && !c.deferred
        ? { ...c, text: swap(c.text), outline: swap(c.outline), title: swap(c.title), modified: Date.now() }
        : c,
    ),
    events: p.events.map((e) => (ids.has(e.chapterId) ? { ...e, quote: swap(e.quote) } : e)),
    clues: p.clues.map((e) => (ids.has(e.chapterId) ? { ...e, quote: swap(e.quote) } : e)),
  }
}
