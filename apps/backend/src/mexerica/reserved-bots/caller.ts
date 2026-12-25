import { isAgentCaller } from '@/mexerica/berga/guard'

import { observerMayReach, sameBoundary } from './boundary'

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

/** Whether the caller may reach a conversation the server has already resolved. */
export async function callerMayReach(c: Caller, sessionId: string | undefined): Promise<boolean> {
  const observer = reservedObserver(c)

  return observer === null || !sessionId || observerMayReach(observer, sessionId)
}

/**
 * Whether the caller may put something into this conversation. Reading inside a boundary is the bar for
 * one outside it; for an agent inside, what it writes elsewhere has left, and only its owner lets it out.
 */
export async function callerMayWrite(c: Caller, sessionId: string): Promise<boolean> {
  const observer = reservedObserver(c)

  return observer === null || sameBoundary(observer, sessionId)
}
