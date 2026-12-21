export type Hunk = { start: number; before: string; after: string }

// Offsets are UTF-16 for String.slice. Keep either half of a surrogate pair
// with its partner, even if two different emoji have the same high surrogate.
export function changedSpan(oldText: string, text: string): Hunk {
  if (oldText === text) return { start: 0, before: '', after: '' }
  let start = 0,
    a = oldText.length,
    b = text.length
  while (start < a && start < b && oldText.charCodeAt(start) === text.charCodeAt(start)) start++
  while (a > start && b > start && oldText.charCodeAt(a - 1) === text.charCodeAt(b - 1)) {
    a--
    b--
  }
  if (start && /[\ud800-\udbff]/.test(oldText[start - 1])) start--
  if (a < oldText.length && /[\udc00-\udfff]/.test(oldText[a])) {
    a++
    b++
  }
  return { start, before: oldText.slice(start, a), after: text.slice(start, b) }
}

// Small changes within one paragraph often have an unchanged phrase between
// them. Only split at unambiguous anchors so a local restore cannot drift.
function refine(change: Hunk): Hunk[] {
  const { before, after, start } = change
  if (Math.min(before.length, after.length) < 3 || Math.max(before.length, after.length) > 4096) return [change]
  const left = Array.from(before),
    right = Array.from(after)
  function anchors(chars: string[]) {
    const map = new Map<string, number>()
    for (let i = 0; i + 3 <= chars.length; i++) {
      const phrase = chars.slice(i, i + 3).join('')
      map.set(phrase, map.has(phrase) ? -1 : i)
    }
    return map
  }
  const a = anchors(left),
    b = anchors(right)
  const pieces: Hunk[] = []
  let x = 0,
    y = 0,
    offset = start
  function gap(i: number, j: number) {
    const text = right.slice(y, j).join('')
    const span = changedSpan(left.slice(x, i).join(''), text)
    if (span.before || span.after) pieces.push({ ...span, start: offset + span.start })
    offset += text.length
  }
  for (const [phrase, j] of b) {
    const i = a.get(phrase) ?? -1
    if (i < x || j < y) continue
    gap(i, j)
    offset += phrase.length
    x = i + 3
    y = j + 3
  }
  gap(left.length, right.length)
  return pieces
}

// A bounded paragraph LCS. For longer chapters use unique aligned lines as
// anchors, grouping ambiguous paragraphs instead of misplacing a restoration.
export function differences(oldText: string, text: string) {
  const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) || []
  const old = lines(oldText),
    now = lines(text)
  const result: Hunk[] = []
  let from = 0,
    to = 0,
    offset = 0
  function boundary(i: number, j: number) {
    if (i < from || j < to) return
    if (i !== from || j !== to) {
      const chunk = now.slice(to, j).join('')
      const change = changedSpan(old.slice(from, i).join(''), chunk)
      if (change.before || change.after) result.push({ ...change, start: offset + change.start })
      offset += chunk.length
    }
    offset += now[j]?.length ?? 0
    from = i + 1
    to = j + 1
  }
  if (old.length * now.length <= 250000 && old.length && now.length) {
    const width = now.length + 1
    const counts = new Uint32Array((old.length + 1) * width)
    for (let i = old.length - 1; i >= 0; i--)
      for (let j = now.length - 1; j >= 0; j--) {
        const k = i * width + j
        counts[k] = old[i] === now[j] ? 1 + counts[k + width + 1] : Math.max(counts[k + 1], counts[k + width])
      }
    let i = 0,
      j = 0
    while (i < old.length && j < now.length) {
      const k = i * width + j
      if (old[i] === now[j]) boundary(i++, j++)
      else if (counts[k + width] >= counts[k + 1]) i++
      else j++
    }
  } else {
    const unique = new Map<string, number>()
    old.forEach((line, i) => unique.set(line, unique.has(line) ? -1 : i))
    now.forEach((line, j) => boundary(unique.get(line) ?? -1, j))
  }
  boundary(old.length, now.length)
  return result.flatMap(refine)
}

export function restoreHunk(text: string, hunk: Hunk) {
  if (text.slice(hunk.start, hunk.start + hunk.after.length) !== hunk.after)
    throw Error('当前稿已变化，请重新打开历史。')
  return text.slice(0, hunk.start) + hunk.before + text.slice(hunk.start + hunk.after.length)
}
