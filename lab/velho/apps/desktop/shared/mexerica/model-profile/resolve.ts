// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hasValidEvidence, normalizeEvidence } from './evidence.ts'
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
const unknownReason = {
  published: 'publication-unknown',
  advertised: 'advertised-unknown',
} as const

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

function matchingProfile({ identity, profile }: CapabilityInput) {
  if (
    profile?.schemaVersion === MODEL_PROFILE_SCHEMA_VERSION &&
    sameIdentity(identity, profile.identity)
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
  const withdrawals = profile?.withdrawals ?? []
  const reviewed = profile !== undefined && instant(profile.reviewedAt) <= now
  const active = reviewed ? withdrawals.filter((item) => instant(item.effectiveAt) <= now) : []
  const retired =
    (reviewed && profile.stage === 'retired') ||
    active.some((item) => item.region === undefined || item.region === region)

  return {
    retired,
    invalidDate: withdrawals.some((item) => !Number.isFinite(instant(item.effectiveAt))),
    unknownRegion: region === undefined && active.length > 0,
    evidence: active.length ? profile?.fieldSources?.withdrawals : undefined,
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

function canConsider(claim: CapabilityClaim | undefined, now: number): boolean {
  return (
    (claim?.status === 'yes' || claim?.status === 'conditional') &&
    (claim.consentRequired === undefined || typeof claim.consentRequired === 'boolean') &&
    hasValidEvidence(claim.evidence, now)
  )
}

function evaluateClaims(
  claims: Claims,
  legacy: boolean,
  missingProof: boolean,
  consentRequired: boolean,
  now: number,
): Decision {
  const incomplete = gates.find((gate) => {
    const claim = claims[gate]

    if (claim === undefined) return gate !== 'advertised' && !(gate === 'published' && legacy)

    return !canConsider(claim, now)
  })

  if (incomplete)
    return {
      status: 'unknown',
      reason:
        incomplete === 'published' || incomplete === 'advertised'
          ? unknownReason[incomplete]
          : `${incomplete}-unknown`,
    }
  if (missingProof) return { status: 'unknown', reason: 'proof-required' }

  const conditional = gates.find((gate) => claims[gate]?.status === 'conditional')

  if (consentRequired) return { status: 'conditional', reason: 'consent-required' }
  if (conditional) return { status: 'conditional', reason: `${conditional}-conditional` }

  return { status: 'yes', reason: claims.published ? 'supported' : 'legacy-text-proven' }
}

function revocation(scoped: ModelObservation | undefined, now: number) {
  const date = scoped?.revokedAt
  const timestamp = instant(date)

  return {
    revoked: scoped !== undefined && instant(scoped.observedAt) <= now && timestamp <= now,
    invalidDate: date !== undefined && !Number.isFinite(timestamp),
  }
}

function publication(
  matching: ModelProfile | undefined,
  current: ModelProfile | undefined,
): CapabilityClaim | undefined {
  if (matching) return current?.published ?? { status: 'unknown', evidence: [] }
}

function observationState(input: CapabilityInput) {
  const now = instant(input.now)
  const matching = matchingProfile(input)
  const profile = matching && instant(matching.reviewedAt) <= now ? matching : undefined
  const scoped = matchingObservation(input)
  const observation =
    scoped && isCurrent(scoped.observedAt, scoped.expiresAt, now) ? scoped : undefined
  const claims: Claims = {
    published: publication(matching, profile),
    account: observation?.authorization,
    implementation: input.implementation,
    policy: input.policy,
    choice: input.choice,
    advertised: observation?.advertised,
  }
  const withdrawn = retirement(matching, observation?.access?.region, now)
  const revoked = revocation(scoped, now)
  const consentRequired = gates.some((gate) => claims[gate]?.consentRequired === true)
  const evidence = [
    ...gates.map((gate) => claims[gate]?.evidence),
    observation?.catalog?.evidence,
    withdrawn.evidence,
    revoked.revoked && !observation ? scoped?.authorization.evidence : undefined,
  ].flatMap((source) => normalizeEvidence(source, now))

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
  const denial = hardDenial(claims, observation?.catalog, withdrawn.retired, revoked.revoked)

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
  if (revoked.invalidDate) return verdict({ status: 'unknown', reason: 'revocation-date-invalid' })
  if (withdrawn.invalidDate)
    return verdict({ status: 'unknown', reason: 'retirement-date-invalid' })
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
      now,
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
