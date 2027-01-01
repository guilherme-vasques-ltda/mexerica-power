// Whether the answer to a call that went outside got back to the Agent. It dies with the server the
// call went through, which may not be the one that runs the turn: that one goes on and ends well. It
// is lost too when the connection drops, though the server stays up.
import { AsyncLocalStorage } from 'node:async_hooks'

import { createMiddleware } from 'hono/factory'

import { logError } from '@/lib/observability'

type Note = () => Promise<unknown>
type Waiting = { answered: Note[]; dropped: Note[]; gone: boolean }

const requests = new AsyncLocalStorage<Waiting>()

const run = (notes: Note[]) => {
  for (const note of notes)
    note().catch((error: unknown) => {
      logError('berga.dispatch.answer_record_failed', error)
    })
}

/** Runs `answered` once the answer to the request in hand left whole, and `dropped` if its caller is gone. */
export function onceAnswered(answered: Note, dropped: Note) {
  const request = requests.getStore()

  request?.answered.push(answered)
  request?.dropped.push(dropped)
  if (request?.gone) run([dropped])
}

/**
 * On each route an Agent's call to the outside comes through. Notes only after the last byte, and
 * never when the caller hung up first. A request the server makes to itself counts as the Agent's.
 */
export const notesAnswer = createMiddleware(async (c, next) => {
  if (requests.getStore()) return next()
  const { signal } = c.req.raw
  const request: Waiting = { answered: [], dropped: [], gone: signal.aborted }
  const answered = () => {
    run(request.answered)
  }

  signal.addEventListener('abort', () => {
    request.gone = true
    run(request.dropped)
  })
  await requests.run(request, next)
  if (!c.res.body) {
    answered()

    return
  }
  // A call still at work is answered as a stream, and may go out after this.
  c.res = new Response(c.res.body.pipeThrough(new TransformStream({ flush: answered })), c.res)
})
