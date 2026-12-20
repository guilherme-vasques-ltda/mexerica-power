import { isDeepStrictEqual } from 'node:util'

import {
  publishedProfile,
  resolveCapability,
  validateExecutionOptions,
  validateProof,
} from '../../../../shared/mexerica/model-profile/index.ts'

import type {
  CapabilityInput,
  ModelExecution,
  ModelIdentity,
} from '../../../../shared/mexerica/model-profile/index.ts'

export const GEMINI_NATIVE_REVISION = '1'

export type GeminiAccess = Omit<CapabilityInput, 'identity' | 'now' | 'request'> &
  Readonly<{
    eligible: { professional: boolean; adult: boolean; region: boolean }
    billing: { state: 'active'; project: string } | { state: 'free' | 'unknown' }
  }>

type AccessOptions = Readonly<{
  model: string
  access: (identity: ModelIdentity) => GeminiAccess | null
  content?: 'verified-public'
}>

function grantOf(access: GeminiAccess | null, requiresPaid: boolean) {
  if (!access || !eligibleAccess(access)) return null
  const account = access.observation?.access

  if (account?.type !== 'api-key' || !account.region?.trim()) return null
  const billing = access.billing
  const grant = {
    scope: access.scope,
    region: account.region,
    project: account.project,
    billing: billing.state,
  }

  if (billing.state === 'active' && billing.project.trim() && billing.project === account.project)
    return grant
  if (!requiresPaid && billing.state === 'free') return grant

  return null
}

function eligibleAccess({ scope, delivery, eligible }: GeminiAccess) {
  return (
    scope.target.kind === 'device' &&
    delivery.adapter === GEMINI_NATIVE_REVISION &&
    eligible.professional &&
    eligible.adult &&
    eligible.region
  )
}

function permit(
  options: AccessOptions,
  operation: 'chat' | 'tools',
  paid: boolean,
  system: boolean | undefined,
  returned?: string,
) {
  const identity = {
    provider: 'google',
    channel: 'generate-content',
    model: options.model,
    operation,
  }
  const input = options.access(identity)
  const grant = grantOf(input, paid)
  const published = publishedProfile(identity)

  if (!input || !grant || !published || published.published.status === 'no') return null
  const profile = input.profile ?? published
  const execution = profile.execution

  if (!isDeepStrictEqual(profile.identity, identity)) return null
  if (execution && !supports(execution, operation, system)) return null
  const observation = input.observation
  const now = new Date().toISOString()

  if (!hasNativeProof(input, identity, now)) return null
  const verdict = resolveCapability({
    ...input,
    identity,
    profile: { ...profile, published: published.published },
    observation:
      returned && observation
        ? { ...observation, ids: { ...observation.ids, returned } }
        : observation,
    now,
  })

  return verdict.status === 'yes' ? grant : null
}

function hasNativeProof(input: GeminiAccess, identity: ModelIdentity, now: string) {
  const context = { identity, scope: input.scope, delivery: input.delivery, now }

  return input.observation?.proofs?.some((candidate) => {
    const proof = validateProof(candidate, context)

    return proof.valid && proof.kind !== 'legacy-text-chat' && proof.outcome === 'supported'
  })
}

function supports(execution: ModelExecution, operation: 'chat' | 'tools', system?: boolean) {
  return (
    execution.streaming !== false &&
    !(system === true && execution.systemInstruction === 'unsupported') &&
    !(system === false && execution.systemInstruction === 'required') &&
    validateExecutionOptions({
      execution,
      features: operation === 'tools' ? ['local-functions'] : [],
    }).valid
  )
}

export function geminiAccess(options: AccessOptions, hasTools: boolean) {
  const requiresPaid = hasTools || options.content !== 'verified-public'
  let pinned: NonNullable<ReturnType<typeof grantOf>> | undefined
  const current = (returned?: string, system?: boolean) => {
    const grant = permit(options, 'chat', requiresPaid, system, returned)

    if (
      !grant ||
      (pinned && !isDeepStrictEqual(pinned, grant)) ||
      (hasTools && !isDeepStrictEqual(grant, permit(options, 'tools', true, system, returned)))
    )
      return null
    pinned ??= structuredClone(grant)
    const { team, credentialRevision, termsRevision } = pinned.scope

    return { team, credentialRevision, termsRevision }
  }

  return current
}
