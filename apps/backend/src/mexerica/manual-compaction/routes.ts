import { Hono } from 'hono'
import { stream } from 'hono/streaming'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { askRenewal, renewalSession } from './agreement'
import { compactionTargets, compactSession } from './service'

import type { Context } from 'hono'

type CompactionEnv = { Variables: { userId: string } }

/** A summary can take minutes; blanks ahead of the JSON keep proxies from closing the request. */
const KEEP_ALIVE_MS = 10_000

const live = { targets: compactionTargets, compact: compactSession, keepAliveMs: KEEP_ALIVE_MS }

/** The answers the person gave, by the session each names; any other body answers nothing. */
async function agreements(c: Context): Promise<Map<string, string>> {
  const body: unknown = await c.req.json().catch(() => null)
  const renew = body && typeof body === 'object' && 'renew' in body ? body.renew : undefined
  const tokens = Array.isArray(renew) ? renew.filter((token) => typeof token === 'string') : []

  return new Map(
    tokens.flatMap((token): [string, string][] => {
      const sessionId = renewalSession(token)

      return sessionId ? [[sessionId, token]] : []
    }),
  )
}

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
    const agreed = await agreements(c)
    const targets = await deps.targets(
      conversation,
      userId,
      agreed.size > 0 ? [...agreed.keys()] : undefined,
    )

    c.header('content-type', 'application/json')
    c.header('cache-control', 'no-store')
    c.header('x-accel-buffering', 'no')

    return stream(c, async (out) => {
      const timer = setInterval(() => void out.write(' ').catch(() => {}), deps.keepAliveMs)

      try {
        const results = await Promise.all(
          targets.map(async (target) => {
            const { sessionId, title } = target
            const result = await deps
              .compact(target, agreed.get(sessionId))
              .catch(() => 'failed' as const)

            // Sent back in `renew` as the yes to this very session.
            return result === 'confirm'
              ? { sessionId, title, result, renewal: askRenewal(target) }
              : { sessionId, title, result }
          }),
        )

        await out.write(JSON.stringify({ results }))
      } finally {
        clearInterval(timer)
      }
    })
  })

  return routes
}
