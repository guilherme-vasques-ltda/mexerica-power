// The Agent's own requests while its plan waits for approval: the native tools, already narrowed to
// reads, and the connectors, whose proxies refuse a call that is not a known read. Keys and
// kubeconfigs are not handed out, since what is done with one leaves the server's sight.
import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { PLAN_FIRST_REFUSAL, inPlanFirst } from './lock'

import type { MiddlewareHandler } from 'hono'

const OPEN =
  /\/teams\/[^/]+\/(?:mcp-tools|mcp-servers\/[a-f\d]{24}|official-mcp\/[^/]+(?:\/[^/]+)?)$/iu

const refusal = () => new AppError(403, 'plan_first', PLAN_FIRST_REFUSAL)

export function planFirstGate(locked = inPlanFirst): MiddlewareHandler {
  return async (c, next) => {
    const sessionId = c.req.param('sessionId')

    if (!OPEN.test(c.req.path) && !fromSignedInApp(c) && sessionId && (await locked(sessionId)))
      throw refusal()
    await next()
  }
}

/** A read that hands no key out. */
export const planReads = (method: string, path: string): boolean =>
  (method === 'GET' || method === 'HEAD') && !/\/(?:token|credentials)$/u.test(path)

export async function assertPlanAllows(
  sessionId: string,
  reads: boolean,
  locked = inPlanFirst,
): Promise<void> {
  if (!reads && (await locked(sessionId))) throw refusal()
}
