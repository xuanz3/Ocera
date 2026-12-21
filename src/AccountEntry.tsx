import { useSyncExternalStore } from 'react'
import { CircleUserRound } from 'lucide-react'
import { local } from './library'
import type { Dashboard } from './hubClient'

export const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() || 'O'
export function cacheAvatar(board?: Dashboard) {
  const appearance = board ? JSON.stringify([board.me.id, initial(board.me.name), board.author.color]) : ''
  local.write('author-icon', appearance)
  window.dispatchEvent(new Event('ocera-profile'))
}
function subscribe(update: () => void) {
  window.addEventListener('storage', update)
  window.addEventListener('ocera-profile', update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener('ocera-profile', update)
  }
}
function snapshot() {
  if (!local.read('hub-key')) return ''
  try {
    const [id] = JSON.parse(local.read('author-icon', '[]'))
    if (id && id === local.read('hub-id')) return local.read('author-icon')
  } catch {
    /* A damaged UI preference must not prevent editing. */
  }
  return ''
}
export function AccountEntry({ active, open }: { active: boolean; open: () => void }) {
  const value = useSyncExternalStore(subscribe, snapshot)
  const [, letter, color] = value ? JSON.parse(value) : []
  return (
    <button
      className={'icon account-entry' + (active ? ' on' : '')}
      title="账号与设置"
      aria-label="账号与设置"
      aria-pressed={active}
      onClick={open}
    >
      {typeof letter === 'string' ? (
        <span className="author-avatar" data-tone={color}>
          {letter}
        </span>
      ) : (
        <CircleUserRound size={18} />
      )}
    </button>
  )
}
