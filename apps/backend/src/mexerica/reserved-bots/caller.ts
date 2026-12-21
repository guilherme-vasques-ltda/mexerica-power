import { isAgentCaller } from '@/mexerica/berga/guard'

import { observerMayReach } from './boundary'

type Caller = Parameters<typeof isAgentCaller>[0]

/**
 * Who is calling, for the line around a reserved Bot: null for a person or an app; for an agent, the
 * Bot its token is bound to, or '' when it names none (a run), which reaches nothing inside a boundary.
 */
export function reservedObserver(c: Caller): string | null {
  if (!isAgentCaller(c)) return null

  return c.get('cliToken')?.botSessionId ?? ''
}

/** Whether the caller may reach a conversation the server has already resolved. */
export async function callerMayReach(c: Caller, sessionId: string | undefined): Promise<boolean> {
  const observer = reservedObserver(c)

  return observer === null || !sessionId || observerMayReach(observer, sessionId)
}
