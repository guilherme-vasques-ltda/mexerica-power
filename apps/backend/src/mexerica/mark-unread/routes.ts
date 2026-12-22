import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { notifyBadgeChanged } from '@/lib/push/notify-entry'

import { markConversationUnread } from './service'

import type { Context } from 'hono'

type Env = { Variables: { userId: string } }

const body = z.object({
  messageId: z.string().min(1).max(200).optional(),
  teamId: z.string().optional(),
})

/** Apart from the read route, whose marker only ever moves forward. */
export function createMarkUnreadRoutes<E extends Env>(
  resolveTeam: (c: Context<E>, bodyTeamId?: string) => Promise<string | undefined>,
  deps = { mark: markConversationUnread, badgeChanged: notifyBadgeChanged },
) {
  const routes = new Hono<E>()

  routes.post('/conversations/:sessionId/unread', async (c) => {
    const parsed = body.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid request body')
    const userId = c.get('userId')
    const state = await deps.mark(
      c.req.param('sessionId'),
      userId,
      await resolveTeam(c, parsed.data.teamId),
      parsed.data.messageId,
    )

    if (!state) throw new AppError(404, 'not_found', 'Conversation not found')
    deps.badgeChanged(userId)

    return c.json(state)
  })

  return routes
}
