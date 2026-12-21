import { searchSession, type Reply, type Request, type SearchText } from './bookSearchModel.ts'

type Job = Exclude<Request, { kind: 'load' }>

// Keep a single copy of the book alive only for the lifetime of the dialog.
// If loading a worker is unavailable, process the same jobs locally, yielding
// between chapters. A superseded request never resolves with usable offsets.
export function bookSearchClient(chapters: SearchText[]) {
  const load: Request = { kind: 'load', chapters }
  let worker: Worker | undefined
  let lastSearch: Extract<Job, { kind: 'search' }> | undefined
  let local: ReturnType<typeof searchSession> | undefined
  let pending: { job: Job; resolve: (reply: Reply | undefined) => void } | undefined
  let closed = false
  function receive(reply: Reply | undefined) {
    if (!reply || !pending || reply.ticket !== pending.job.ticket) return
    const { resolve } = pending
    pending = undefined
    resolve(reply)
  }
  async function fallback() {
    if (local || closed) return
    worker?.terminate()
    worker = undefined
    local = searchSession()
    void local(load)
    const job = pending?.job
    if (job?.kind === 'replace' && lastSearch) {
      const result = await local(lastSearch)
      if (closed || job !== pending?.job) return
      if (result?.kind === 'error') return receive(result)
    }
    if (job) receive(await local(job))
  }
  try {
    worker = new Worker(new URL('./bookSearch.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Reply>) => receive(data)
    worker.onerror = (event) => {
      event.preventDefault()
      void fallback()
    }
    worker.onmessageerror = () => void fallback()
    worker.postMessage(load)
  } catch {
    void fallback()
  }
  return {
    run(job: Job) {
      if (closed) return Promise.resolve(undefined)
      if (job.kind === 'search') lastSearch = job
      pending?.resolve(undefined)
      return new Promise<Reply | undefined>((resolve) => {
        pending = { job, resolve }
        if (local) void local(job).then(receive)
        else {
          try {
            worker!.postMessage(job)
          } catch {
            void fallback()
          }
        }
      })
    },
    close() {
      closed = true
      pending?.resolve(undefined)
      pending = undefined
      worker?.terminate()
    },
  }
}
