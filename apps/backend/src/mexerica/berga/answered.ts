// Whether the answer to a call that went outside got back to the Agent. It dies with the server the
// call went through, which may not be the one that runs the turn: that one goes on and ends well.
import { AsyncLocalStorage } from 'node:async_hooks'

import { createMiddleware } from 'hono/factory'

import { logError } from '@/lib/observability'

type Note = () => Promise<unknown>

const requests = new AsyncLocalStorage<Note[]>()

/** Runs `note` once the answer to the request in hand has left whole. */
export const onceAnswered = (note: Note) => requests.getStore()?.push(note)

/**
 * On each route an Agent's call to the outside comes through. Notes only after the last byte, and
 * never when the caller hung up first. A request the server makes to itself counts as the Agent's.
 */
export const notesAnswer = createMiddleware(async (c, next) => {
  if (requests.getStore()) return next()
  const notes: Note[] = []
  const answered = () => {
    for (const note of notes)
      note().catch((error: unknown) => {
        logError('berga.dispatch.answer_record_failed', error)
      })
  }

  await requests.run(notes, next)
  if (!c.res.body) {
    answered()

    return
  }
  // A call still at work is answered as a stream, and may go out after this.
  c.res = new Response(c.res.body.pipeThrough(new TransformStream({ flush: answered })), c.res)
})
