import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, PanelsTopLeft, TriangleAlert } from 'lucide-react'
import type { Chapter, Episode } from './types'
import { locate, panelList } from './storyboard'

export type BoardTarget = { episode: string; panel?: string }

export function BoardLinks({
  episodes,
  at,
  open,
}: {
  episodes: Episode[]
  at: Chapter
  open: (target: BoardTarget) => void
}) {
  const list = useMemo(
    () => episodes.filter((ep) => ep.chapterId === at.id).map((ep) => ({ ep, panels: panelList(ep) })),
    [episodes, at.id],
  )
  const [alerts, flag] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!list.length || at.deferred) return
    let row = 0,
      panel = 0
    const issues = new Map<string, string>()
    // Prose input never waits for excerpt matching. Cancel on a fresh edit
    // and yield between slices when checking many adaptations of a chapter.
    function scan() {
      const start = performance.now()
      while (row < list.length) {
        const { ep, panels } = list[row]
        const x = panels[panel]
        if (x.source && !locate(at.text, x.source)) issues.set(ep.id, x.id)
        if (++panel === panels.length || issues.has(ep.id)) {
          row++
          panel = 0
        }
        if (performance.now() - start > 3) {
          timer = window.setTimeout(scan, 18)
          return
        }
      }
      flag(issues)
    }
    let timer = window.setTimeout(scan, 450)
    return () => window.clearTimeout(timer)
  }, [list, at.text, at.deferred])
  if (!list.length) return null
  return (
    <section>
      <div className="side-heading">
        <PanelsTopLeft size={16} />
        <b>本章分镜</b>
        <small>{list.length}</small>
      </div>
      {list.map(({ ep, panels }) => (
        <button className="clue" key={ep.id} onClick={() => open({ episode: ep.id, panel: alerts.get(ep.id) })}>
          <span className="truncate">{ep.title || '未命名分镜'}</span>
          <span className="grow" />
          {alerts.has(ep.id) ? (
            <>
              <TriangleAlert size={14} />
              <small>出处待核对</small>
            </>
          ) : (
            <small>{panels.length} 格</small>
          )}
          <ChevronRight size={15} />
        </button>
      ))}
    </section>
  )
}
