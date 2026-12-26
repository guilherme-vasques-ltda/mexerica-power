// Whether a request that already passed the signed channel may go on: a live session of the
// management area, and a live grant for its account. Checked on every request, in this order.
import { capabilitiesFor } from './contract'
import { findActiveOperator } from './operators'
import { findGestaoSession, touchGestaoSession } from './sessions'

import type { GestaoCapability } from './contract'
import type { ActiveOperator } from './operators'
import type { LiveGestaoSession } from './sessions'

export type GestaoDecision =
  | {
      ok: true
      session: LiveGestaoSession
      operator: ActiveOperator
      capabilities: GestaoCapability[]
    }
  | { ok: false; status: 401 | 403; reason: 'no-session' | 'no-grant' }

export type AuthorizeDeps = {
  findSession?: typeof findGestaoSession
  findOperator?: typeof findActiveOperator
  touchSession?: (id: string, now: Date) => Promise<unknown>
  clientIp?: string
}

export async function authorizeGestao(
  sessionToken: string | undefined,
  now: Date,
  deps: AuthorizeDeps = {},
): Promise<GestaoDecision> {
  const session = await (deps.findSession ?? findGestaoSession)(sessionToken, now, deps.clientIp)

  if (!session) return { ok: false, status: 401, reason: 'no-session' }
  const operator = await (deps.findOperator ?? findActiveOperator)(session.userId, now)

  if (!operator) return { ok: false, status: 403, reason: 'no-grant' }
  await (deps.touchSession ?? touchGestaoSession)(session.id, now)

  return { ok: true, session, operator, capabilities: capabilitiesFor(operator.role) }
}
