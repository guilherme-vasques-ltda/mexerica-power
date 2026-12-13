// Decides whether a request to the management area may go on: both Access proofs must hold and the
// operator must have a live grant. The answer never says which check failed beyond 401 or 403.
import { verifyOperatorProof, verifyServiceProof } from './access-proof'
import { capabilitiesFor } from './contract'
import { findActiveOperator } from './operators'

import type { AccessKeys } from './access-proof'
import type { GestaoCapability } from './contract'
import type { ActiveOperator } from './operators'
import type { GestaoAccessSettings } from '@/config/mexerica-gestao'

export type GestaoDecision =
  | { ok: true; operator: ActiveOperator; capabilities: GestaoCapability[] }
  | { ok: false; status: 401 | 403; reason: string }

export type GestaoProofs = { operator?: string; service?: string }

type Deps = {
  keys?: AccessKeys
  now?: Date
  findOperator?: typeof findActiveOperator
}

export async function authorizeGestao(
  proofs: GestaoProofs,
  settings: GestaoAccessSettings | null,
  deps: Deps = {},
): Promise<GestaoDecision> {
  if (!settings) return { ok: false, status: 403, reason: 'not-configured' }
  const now = deps.now ?? new Date()
  const service = await verifyServiceProof(proofs.service, settings, deps.keys, now)

  if (!service.ok) return { ok: false, status: 403, reason: `service-${service.reason}` }
  const identity = await verifyOperatorProof(proofs.operator, settings, deps.keys, now)

  if (!identity.ok) return { ok: false, status: 401, reason: `operator-${identity.reason}` }
  const operator = await (deps.findOperator ?? findActiveOperator)(identity.value, now)

  if (!operator) return { ok: false, status: 403, reason: 'no-grant' }

  return { ok: true, operator, capabilities: capabilitiesFor(operator.role) }
}

export const allows = (decision: GestaoDecision, capability: GestaoCapability) =>
  decision.ok && decision.capabilities.includes(capability)
