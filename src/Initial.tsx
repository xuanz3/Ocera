// Keep a whole grapheme for names that start with a combining mark or emoji sequence.
const characters = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined

export function nameInitial(name: string) {
  const text = name.trim()
  return characters?.segment(text).containing(0)?.segment ?? Array.from(text)[0] ?? ''
}

export function Initial({ name, className }: { name: string; className: string }) {
  const first = nameInitial(name)
  const code = first.codePointAt(0) || 0
  return (
    <span aria-hidden="true" className={className + ' name-initial'} data-ink={(code ^ (code >> 4)) % 4}>
      {first}
    </span>
  )
}
