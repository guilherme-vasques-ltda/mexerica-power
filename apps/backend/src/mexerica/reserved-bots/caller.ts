import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/berga/guard'

import { observerMayReach, projectBotOfSession, sameBoundary } from './boundary'

type Caller = Parameters<typeof isAgentCaller>[0]

/**
 * Who is calling, for the line around a reserved Bot: null for a person or an app; for an agent, the
 * conversation its credential was made for (see `asAgent`), or '' when it names none, which reaches
 * nothing inside a boundary.
 */
export function reservedObserver(c: Caller): string | null {
  const observer = c.get('reservedObserver')

  if (observer !== undefined) return observer
  if (!isAgentCaller(c)) return null

  return c.get('cliToken')?.botSessionId ?? ''
}

/** Whether the caller may reach a conversation the server has already resolved, to read it or to change it. */
export async function callerMayReach(
  c: Caller,
  sessionId: string | undefined,
  { reading = true } = {},
): Promise<boolean> {
  const observer = reservedObserver(c)

  return observer === null || !sessionId || observerMayReach(observer, sessionId, { reading })
}

/**
 * Whether the caller may put something into this conversation. Reading inside a boundary is the bar for
 * one outside it; for an agent inside, what it writes elsewhere has left, and only its owner lets it out.
 */
export async function callerMayWrite(c: Caller, sessionId: string): Promise<boolean> {
  const observer = reservedObserver(c)

  return observer === null || sameBoundary(observer, sessionId)
}

/** A project's Bot, and the work it opened, make no Bot or chat: it would be outside the project (MEP-1974). */
export async function refuseMakingOutsideProject(c: Caller): Promise<void> {
  if (await projectBotOfSession(reservedObserver(c) ?? ''))
    throw new AppError(
      403,
      'project_bot_stays',
      'A project’s Bot, and the work it opened, start new work with create_thread, which stays in the project.',
    )
}
