// Held messages (MEP-1558), mounted at /teams/:teamId/mexerica-home/held-messages: each person sees
// the ones of their own conversations and decides them. Only in a signed-in app: a Bot, a run or a
// CLI token neither reads nor releases what was held to keep it from the Bot.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { PENDING_TEXT_CHARS } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { fromSignedInApp } from '../owner-typed'

import { decideHeldMessage } from './decide'
import { listHeldMessages } from './store'

import type { HeldMessage } from './store'

/** What the team's sign-in leaves on the request. */
type HeldVariables = {
  userId: string
  teamId: string
  sessionId?: string
  cliToken?: unknown
  agentRun?: unknown
}

const REPLY_CHARS = 1_000
const written = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0, 'Write something')

const decisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run') }).strict(),
  z.object({ action: z.literal('read') }).strict(),
  z.object({ action: z.literal('edit'), text: written(PENDING_TEXT_CHARS) }).strict(),
  z.object({ action: z.literal('reply'), text: written(REPLY_CHARS) }).strict(),
])

export function presentHeldMessage(row: HeldMessage) {
  return {
    id: row._id.toHexString(),
    sessionId: row.sessionId,
    triggerId: row.triggerId,
    triggerName: row.triggerName,
    ...(row.source ? { source: row.source } : {}),
    ...(row.event ? { event: row.event } : {}),
    excerpt: row.excerpt ?? '',
    // As much as a conversation takes of one message.
    text: (row.text ?? '').slice(0, PENDING_TEXT_CHARS),
    state: row.state === 'read' ? ('read' as const) : ('held' as const),
    heldAt: row.heldAt.toISOString(),
  }
}

export function createHeldMessageRoutes() {
  const app = new Hono<{ Variables: HeldVariables }>()
  const owner = (c: { get: (key: 'userId' | 'teamId') => string }) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
  })
  const heldId = (value: string) => {
    if (!ObjectId.isValid(value)) throw new AppError(404, 'not_found', 'Held message not found')

    return new ObjectId(value)
  }

  app.use('*', async (c, next) => {
    if (!fromSignedInApp(c))
      throw new AppError(403, 'forbidden', 'Held messages are decided in the signed-in app')
    await next()
  })

  app.get('/', async (c) =>
    c.json({ messages: (await listHeldMessages(owner(c), new Date())).map(presentHeldMessage) }),
  )

  app.post(
    '/:heldId/decision',
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'The message is too large')
      },
    }),
    zv('json', decisionSchema),
    async (c) =>
      c.json({
        ok: true,
        state: await decideHeldMessage(
          owner(c),
          heldId(c.req.param('heldId')),
          c.req.valid('json'),
        ),
      }),
  )

  return app
}
