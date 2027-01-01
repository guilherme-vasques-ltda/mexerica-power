import { AppError } from '@/lib/errors'
import { mayReadChrome, REFUSED_READ } from '@/mexerica/chrome-extension/model-lock'
import { CHROME_MODEL_REFUSED } from '@/mexerica/chrome-extension/model-refusal'
import { callerMayReach, callerMayWrite, reservedObserver } from '@/mexerica/reserved-bots/caller'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * An agent never opens a conversation inside a reserved boundary it is not part of. People and the
 * apps pass untouched. Call it with the id of the conversation the route has resolved.
 */
export async function refuseAgentIntoReserved(
  c: Parameters<typeof callerMayReach>[0],
  sessionId: string | undefined,
  { reading = true } = {},
): Promise<void> {
  if (!(await callerMayReach(c, sessionId, { reading })))
    throw new AppError(404, 'not_found', 'Conversation not found')
}

/** An agent writes only on its own side of the line: from inside, anything put elsewhere has left. */
export async function refuseAgentAcrossReserved(
  c: Parameters<typeof callerMayWrite>[0],
  ...sessionIds: string[]
): Promise<void> {
  for (const sessionId of sessionIds)
    if (!(await callerMayWrite(c, sessionId)))
      throw new AppError(404, 'not_found', 'Conversation not found')
}

export const reservedRouteGuard: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const sessionId = c.req.param('sessionId')

  await refuseAgentIntoReserved(c, sessionId, { reading: /^(?:GET|HEAD)$/u.test(c.req.method) })
  if (c.req.method === 'GET' && !(await mayReadChrome(reservedObserver(c) ?? '', [sessionId])))
    throw new AppError(409, CHROME_MODEL_REFUSED, REFUSED_READ)
  await next()
}
