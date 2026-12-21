import type { Chapter } from './types.ts'

const counts = new WeakMap<Chapter, { text: string; words: number }>()

export function isLoaded(chapter: Chapter) {
  return chapter.deferred === undefined
}

// Count Unicode code points, including punctuation but excluding whitespace.
// Removing the high surrogate of a pair avoids allocating an array per code point.
function words(text: string) {
  return text.replace(/\s/g, '').replace(/[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, '').length
}

export function countEdit(previousText: string, previousWords: number, nextText: string) {
  if (previousText === nextText) return previousWords
  let start = 0
  let oldEnd = previousText.length
  let newEnd = nextText.length
  const common = Math.min(oldEnd, newEnd)
  while (start < common && previousText.charCodeAt(start) === nextText.charCodeAt(start)) start++
  while (
    oldEnd > start &&
    newEnd > start &&
    previousText.charCodeAt(oldEnd - 1) === nextText.charCodeAt(newEnd - 1)
  ) {
    oldEnd--
    newEnd--
  }
  // If an emoji changes only one code unit, include the rest of the pair.
  if (start && /[\uD800-\uDBFF]/.test(previousText[start - 1])) start--
  if (oldEnd < previousText.length && /[\uDC00-\uDFFF]/.test(previousText[oldEnd])) {
    oldEnd++
    newEnd++
  }
  return previousWords - words(previousText.slice(start, oldEnd)) + words(nextText.slice(start, newEnd))
}

export function rememberWords(chapter: Chapter, count: number) {
  counts.set(chapter, { text: chapter.text, words: count })
  return count
}

export function chapterWords(chapter: Chapter) {
  if (chapter.deferred) return chapter.deferred.words
  const cached = counts.get(chapter)
  if (cached?.text === chapter.text) return cached.words
  return rememberWords(chapter, words(chapter.text))
}
