import { searchSession, type Request } from './bookSearchModel.ts'

const handle = searchSession()
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const reply = await handle(data)
  if (reply) self.postMessage(reply)
}
