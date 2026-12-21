export const sections = [
  'map',
  'person',
  'place',
  'relation',
  'lore',
  'timeline',
  'clue',
  'day',
  'read',
  'cloud',
  'lang',
] as const
export type Tab = (typeof sections)[number]
export type Mode = 'write' | 'world' | 'shelf' | 'boards' | 'stats' | 'account'
export function path(mode: Mode, tab: Tab = 'map') {
  return (
    '#/' +
    mode +
    (mode === 'account' || mode === 'world'
      ? '/' + (mode === 'account' && tab === 'lang' ? 'language' : tab)
      : '')
  )
}
export function route(hash: string, book: boolean, previous = ''): { mode: Mode; tab: Tab } {
  const [, page, section] = hash.split('/')
  const tab = section as Tab
  if (page === 'account') return { mode: 'account', tab: section === 'language' ? 'lang' : 'cloud' }
  if (page === 'shelf' || page === 'stats' || (page === 'boards' && book)) return { mode: page, tab: 'map' }
  if (page === 'world' || (!page && ['world', 'timeline'].includes(previous)) || (!page && !book)) {
    return {
      mode: 'world',
      tab:
        sections.includes(tab) && tab !== 'lang' && tab !== 'cloud'
          ? tab
          : !page && previous === 'timeline'
            ? 'timeline'
            : 'map',
    }
  }
  return { mode: 'write', tab: 'map' }
}
