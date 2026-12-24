import { Hono } from 'hono'
import { stream } from 'hono/streaming'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { compactionTargets, compactSession } from './service'

import type { Context } from 'hono'

type CompactionEnv = { Variables: { userId: string } }

/** A summary can take minutes; blanks ahead of the JSON keep proxies from closing the request. */
const KEEP_ALIVE_MS = 10_000

const live = { targets: compactionTargets, compact: compactSession, keepAliveMs: KEEP_ALIVE_MS }

export function createManualCompactionRoutes<E extends CompactionEnv>(
  caller: {
    resolveTeam: (c: Context<E>) => Promise<string | undefined>
    isAgent: (c: Context<E>) => boolean
  },
  deps: typeof live = live,
) {
  const routes = new Hono<E>()

  routes.post('/conversations/:sessionId/compact', async (c) => {
    const userId = c.get('userId')

    if (caller.isAgent(c))
      throw new AppError(403, 'compaction_not_owner', 'Only a person can compact a session')
    const conversation = await getReadableConversation(
      c.req.param('sessionId'),
      userId,
      await caller.resolveTeam(c),
    )

    // Not the plain `not_found` a server without this route answers.
    if (!conversation) throw new AppError(404, 'conversation_not_found', 'Conversation not found')
    const targets = await deps.targets(conversation, userId)

    c.header('content-type', 'application/json')
    c.header('cache-control', 'no-store')
    c.header('x-accel-buffering', 'no')

    return stream(c, async (out) => {
      const timer = setInterval(() => void out.write(' ').catch(() => {}), deps.keepAliveMs)

      try {
        const results = await Promise.all(
          targets.map(async (target) => ({
            sessionId: target.sessionId,
            title: target.title,
            result: await deps.compact(target).catch(() => 'failed' as const),
          })),
        )

        await out.write(JSON.stringify({ results }))
      } finally {
        clearInterval(timer)
      }
    })
  })

  return routes
}
