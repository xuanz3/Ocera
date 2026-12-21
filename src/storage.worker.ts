import { saveProject } from './storage'
import { applyJob, type Saved, type SaveJob, type SaveReply } from './storageJobs'

let base: Saved | undefined

// The library queue allows a single job in flight. Advance the comparison
// baseline only when IndexedDB confirms that every store has committed.
self.onmessage = async ({ data }: MessageEvent<SaveJob>) => {
  let reply: SaveReply
  try {
    const project = applyJob(data, base)
    const rev = await saveProject(project, data.rev, data.checkpoint, data.mark)
    base = { project, rev }
    reply = { rev }
  } catch (error) {
    reply =
      error instanceof Error
        ? { name: error.name, error: error.message }
        : { name: 'Error', error: '后台保存失败' }
  }
  self.postMessage(reply)
}
