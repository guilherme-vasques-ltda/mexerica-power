// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  instant,
  isCurrent,
  sameIdentity,
  samePrincipal,
  sameScope,
  validateProof,
} from './proof.ts'
import { MODEL_PROFILE_SCHEMA_VERSION } from './types.ts'

import type {
  CapabilityClaim,
  CapabilityInput,
  EffectiveCapability,
  Evidence,
  ModelObservation,
  ModelProfile,
  ResolveCapabilityInput,
} from './types.ts'

const required = ['account', 'implementation', 'policy', 'choice'] as const
const gates = ['published', ...required, 'advertised'] as const

type Gate = (typeof gates)[number]
type Claims = Record<Gate, CapabilityClaim | undefined>
type Decision = Pick<EffectiveCapability, 'status' | 'reason'>

function matchesId(input: CapabilityInput, id: string, now: number): boolean {
  return (
    id === input.identity.model ||
    (input.profile?.aliases?.some(
      (alias) =>
        alias.id === id &&
        (alias.validFrom === undefined || instant(alias.validFrom) <= now) &&
        (alias.validUntil === undefined || now < instant(alias.validUntil)),
    ) ??
      false)
  )
}

function hasIdentityConflict(
  input: CapabilityInput,
  observation: ModelObservation | undefined,
  now: number,
): boolean {
  const { sent, returned } = observation?.ids ?? {}

  return [sent, returned].some((id) => id !== undefined && !matchesId(input, id, now))
}

function distinctEvidence(entries: readonly Evidence[]): Evidence[] {
  const seen = new Set<string>()

  return entries.flatMap(({ kind, reference, observedAt }) => {
    const key = JSON.stringify([kind, reference, observedAt])

    if (seen.has(key)) return []
    seen.add(key)

    return [{ kind, reference, observedAt }]
  })
}

function matchingProfile({ identity, profile }: CapabilityInput, now: number) {
  if (
    profile?.schemaVersion === MODEL_PROFILE_SCHEMA_VERSION &&
    sameIdentity(identity, profile.identity) &&
    instant(profile.reviewedAt) <= now
  )
    return profile
}

function matchingObservation({ identity, scope, observation }: CapabilityInput) {
  if (
    observation?.schemaVersion === MODEL_PROFILE_SCHEMA_VERSION &&
    sameIdentity(identity, observation.identity) &&
    sameScope(scope, observation.scope)
  )
    return observation
}

function retirement(profile: ModelProfile | undefined, region: string | undefined, now: number) {
  const withdrawals = profile?.withdrawals?.filter((item) => instant(item.effectiveAt) <= now) ?? []
  const retired =
    profile?.stage === 'retired' ||
    withdrawals.some((item) => item.region === undefined || item.region === region)

  return {
    retired,
    unknownRegion: region === undefined && withdrawals.length > 0,
    evidence: withdrawals.length ? (profile?.fieldSources?.withdrawals ?? []) : [],
  }
}

function hardDenial(
  claims: Claims,
  catalog: ModelObservation['catalog'],
  retired: boolean,
  revoked: boolean,
): Decision | undefined {
  const denied = gates.find((gate) => claims[gate]?.status === 'no')

  if (retired) return { status: 'no', reason: 'retired' }
  if (revoked) return { status: 'no', reason: 'revoked' }
  if (denied) return { status: 'no', reason: `${denied}-denied` }
  if (catalog?.completeness === 'complete' && catalog.presence === 'absent')
    return { status: 'no', reason: 'unlisted' }
}

function missing(claim: CapabilityClaim | undefined): boolean {
  return !claim || claim.status === 'unknown' || (claim.status === 'yes' && !claim.evidence.length)
}

function evaluateClaims(
  claims: Claims,
  legacy: boolean,
  missingProof: boolean,
  consentRequired: boolean,
): Decision {
  if (missing(claims.published) && !legacy)
    return { status: 'unknown', reason: 'publication-unknown' }

  const unknown = required.find((gate) => missing(claims[gate]))

  if (unknown) return { status: 'unknown', reason: `${unknown}-unknown` }
  if (missingProof) return { status: 'unknown', reason: 'proof-required' }

  const conditional = gates.find((gate) => claims[gate]?.status === 'conditional')

  if (consentRequired) return { status: 'conditional', reason: 'consent-required' }
  if (conditional) return { status: 'conditional', reason: `${conditional}-conditional` }

  return { status: 'yes', reason: missing(claims.published) ? 'legacy-text-proven' : 'supported' }
}

function observationState(input: CapabilityInput) {
  const now = instant(input.now)
  const profile = matchingProfile(input, now)
  const scoped = matchingObservation(input)
  const observation =
    scoped && isCurrent(scoped.observedAt, scoped.expiresAt, now) ? scoped : undefined
  const claims: Claims = {
    published: profile?.published,
    account: observation?.authorization,
    implementation: input.implementation,
    policy: input.policy,
    choice: input.choice,
    advertised: observation?.advertised,
  }
  const withdrawn = retirement(profile, observation?.access?.region, now)
  const revoked =
    scoped !== undefined && instant(scoped.observedAt) <= now && instant(scoped.revokedAt) <= now
  const consentRequired = gates.some((gate) => claims[gate]?.consentRequired === true)
  const evidence = [
    ...gates.flatMap((gate) => claims[gate]?.evidence ?? []),
    ...(observation?.catalog?.evidence ?? []),
    ...withdrawn.evidence,
    ...(revoked && !observation ? scoped.authorization.evidence : []),
  ]

  return { now, profile, observation, claims, withdrawn, revoked, consentRequired, evidence }
}

function resolve(input: CapabilityInput): EffectiveCapability {
  const { identity, delivery } = input
  const { now, profile, observation, claims, withdrawn, revoked, consentRequired, evidence } =
    observationState(input)
  const verdict = (decision: Decision): EffectiveCapability => ({
    identity,
    delivery,
    ...decision,
    evidence: distinctEvidence(evidence),
    consentRequired,
  })
  const denial = hardDenial(claims, observation?.catalog, withdrawn.retired, revoked)

  if (denial) return verdict(denial)

  const proofs = (observation?.proofs ?? [])
    .map((proof) => validateProof(proof, input))
    .filter((proof) => proof.valid)
    .filter((proof) => proof.kind !== 'legacy-text-chat' || input.request === 'text-only')
  const negative = proofs.filter((proof) => proof.outcome === 'unsupported')

  if (negative.length) {
    evidence.push(...negative.map((proof) => proof.evidence))

    return verdict({ status: 'no', reason: 'proof-denied' })
  }
  if (hasIdentityConflict({ ...input, profile }, observation, now))
    return verdict({ status: 'unknown', reason: 'identity-conflict' })
  if (withdrawn.unknownRegion)
    return verdict({ status: 'unknown', reason: 'retirement-region-unknown' })

  const legacy = proofs.some((proof) => proof.kind === 'legacy-text-chat')

  evidence.push(...proofs.map((proof) => proof.evidence))

  return verdict(
    evaluateClaims(
      claims,
      legacy,
      identity.operation === 'tools' && !proofs.length,
      consentRequired,
    ),
  )
}

export function resolveCapability(input: ResolveCapabilityInput): EffectiveCapability {
  const capability = resolve(input)
  const alternative = input.alternative

  if (
    capability.status === 'yes' ||
    !alternative ||
    !samePrincipal(input.scope, alternative.scope) ||
    sameIdentity(input.identity, alternative.identity) ||
    resolve({ ...alternative, now: input.now }).status !== 'yes'
  )
    return capability

  return { ...capability, alternative: alternative.identity }
}
