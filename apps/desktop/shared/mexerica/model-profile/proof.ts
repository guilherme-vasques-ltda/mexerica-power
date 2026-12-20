// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { record } from '../json-shape.ts'

import { MODEL_PROFILE_SCHEMA_VERSION } from './types.ts'

import type {
  CapabilityInput,
  CapabilityProof,
  DeliveryVersion,
  Evidence,
  ModelIdentity,
  ObservationScope,
  Operation,
} from './types.ts'

const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u

export function instant(value: unknown): number {
  if (typeof value !== 'string' || !instantPattern.test(value)) return Number.NaN
  const timestamp = Date.parse(value)
  const canonical = value.length === 20 ? value.replace(/Z$/u, '.000Z') : value

  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === canonical
    ? timestamp
    : Number.NaN
}

export function isCurrent(observedAt: unknown, expiresAt: unknown, now: number): boolean {
  return instant(observedAt) <= now && now < instant(expiresAt)
}

export function sameIdentity(expected: ModelIdentity, actual: unknown): boolean {
  const identity = record(actual)

  return (
    expected.provider === identity?.provider &&
    expected.channel === identity.channel &&
    expected.model === identity.model &&
    expected.operation === identity.operation
  )
}

export function samePrincipal(expected: ObservationScope, scope: Record<string, unknown>): boolean {
  const target = record(scope.target)

  return (
    expected.team === scope.team &&
    expected.person === scope.person &&
    expected.target.kind === target?.kind &&
    expected.target.reference === target.reference
  )
}

export function sameScope(expected: ObservationScope, actual: unknown): boolean {
  const scope = record(actual)

  return (
    scope !== null &&
    samePrincipal(expected, scope) &&
    expected.binding === scope.binding &&
    expected.bindingRevision === scope.bindingRevision &&
    expected.credentialRevision === scope.credentialRevision &&
    expected.termsRevision === scope.termsRevision
  )
}

function sameDelivery(expected: DeliveryVersion, actual: unknown): boolean {
  const delivery = record(actual)

  return (
    expected.client === delivery?.client &&
    expected.server === delivery.server &&
    expected.adapter === delivery.adapter &&
    expected.session === delivery.session
  )
}

export type ProofContext = Pick<CapabilityInput, 'identity' | 'scope' | 'delivery' | 'now'> &
  Readonly<{ retired?: boolean; revoked?: boolean }>

export type ProofValidation =
  | Readonly<{
      valid: true
      kind: 'operation' | 'legacy-text-chat' | 'tool-call'
      outcome: 'supported' | 'unsupported'
      evidence: Evidence
    }>
  | Readonly<{
      valid: false
      reason:
        | 'invalid-proof'
        | 'identity-mismatch'
        | 'scope-mismatch'
        | 'delivery-mismatch'
        | 'not-current'
        | 'retired'
        | 'revoked'
        | 'operation-mismatch'
        | 'consent-required'
        | 'inconclusive'
    }>

type InvalidReason = Extract<ProofValidation, { valid: false }>['reason']

function scopeError(
  proof: Record<string, unknown>,
  context: ProofContext,
): InvalidReason | undefined {
  if (context.retired) return 'retired'
  if (context.revoked) return 'revoked'
  if (!sameIdentity(context.identity, proof.identity)) return 'identity-mismatch'
  if (!sameScope(context.scope, proof.scope)) return 'scope-mismatch'
  if (!sameDelivery(context.delivery, proof.delivery)) return 'delivery-mismatch'
  if (!isCurrent(proof.observedAt, proof.expiresAt, instant(context.now))) return 'not-current'
}

function matchingKind(kind: unknown, operation: Operation): kind is CapabilityProof['kind'] {
  if (operation === 'tools') return kind === 'tool-call'

  return kind === 'operation' || (operation === 'chat' && kind === 'legacy-text-chat')
}

function allowedCost({ cost, consent }: Record<string, unknown>): boolean {
  return consent !== 'refused' && (cost === 'free' || (cost === 'paid' && consent === 'granted'))
}

export function validateProof(value: unknown, context: ProofContext): ProofValidation {
  const proof = record(value)

  if (
    proof?.schemaVersion !== MODEL_PROFILE_SCHEMA_VERSION ||
    typeof proof.reference !== 'string' ||
    !/^[A-Za-z0-9_.:/-]{1,128}$/u.test(proof.reference)
  )
    return { valid: false, reason: 'invalid-proof' }
  const reason = scopeError(proof, context)
  const { kind, outcome } = proof

  if (reason) return { valid: false, reason }
  if (!matchingKind(kind, context.identity.operation))
    return { valid: false, reason: 'operation-mismatch' }
  if (!allowedCost(proof)) return { valid: false, reason: 'consent-required' }
  if (outcome === 'inconclusive') return { valid: false, reason: 'inconclusive' }
  if (outcome !== 'supported' && outcome !== 'unsupported')
    return { valid: false, reason: 'invalid-proof' }

  return {
    valid: true,
    kind,
    outcome,
    evidence: { kind: 'proof', reference: proof.reference, observedAt: proof.observedAt as string },
  }
}
