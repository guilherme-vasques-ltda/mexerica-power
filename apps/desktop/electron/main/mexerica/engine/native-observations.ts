import {
  MODEL_PROFILE_SCHEMA_VERSION,
  resolveCapability,
  publishedProfile,
  validateProof,
} from '../../../../shared/mexerica/model-profile/index.ts'

import type {
  CapabilityClaim,
  CapabilityProof,
  DeliveryVersion,
  ModelIdentity,
  ObservationScope,
} from '../../../../shared/mexerica/model-profile/index.ts'
import type { NativeProviderSource, NativeScope } from './native-provider-selection.ts'
import type { proveNativeTool } from './native-tool-proof.ts'
import type { Identity } from './profile.ts'
import type { Turn } from './turn.ts'

type Observe = NonNullable<NativeProviderSource['observe']>
type Observation = NonNullable<ReturnType<Observe>>
type Result = NonNullable<Awaited<ReturnType<typeof proveNativeTool>>>
type Target = Pick<ModelIdentity, 'provider' | 'channel' | 'model'>
type Grant = { termsRevision: string; region?: string; project?: string }
const expiry = 30 * 60_000

export function nativeScope(
  local: Identity,
  turn: Pick<Turn, 'conversation'>,
  access: Pick<NonNullable<Turn['access']>, 'team' | 'chat' | 'instanceId' | 'sessionEpoch'>,
  bindingRevision: string,
  adapterRevision: string,
): NativeScope {
  const { team, chat, instanceId, sessionEpoch } = access

  return Object.freeze({
    ...local,
    team,
    chat,
    instanceId,
    sessionEpoch,
    bindingRevision,
    conversation: turn.conversation,
    adapterRevision,
  })
}

export function authorizedObservation(
  source: NativeProviderSource,
  context: NativeScope,
  identity: ModelIdentity,
) {
  const access = source.observe?.(context, identity)
  const profile = publishedProfile(identity)

  if (!access || !profile) return
  const { scope, delivery, observation } = access
  const now = new Date().toISOString()

  if (
    scope.person !== context.owner ||
    scope.team !== context.team ||
    scope.target.kind !== 'device' ||
    scope.target.reference !== context.device ||
    scope.binding !== context.instanceId ||
    scope.bindingRevision !== context.bindingRevision ||
    scope.credentialRevision !== context.bindingRevision ||
    !scope.termsRevision.trim() ||
    delivery.adapter !== context.adapterRevision ||
    delivery.session !== context.conversation ||
    observation?.access?.type !== 'api-key' ||
    !observation.proofs?.some((candidate) => {
      const proof = validateProof(candidate, { identity, scope, delivery, now })

      return proof.valid && proof.kind !== 'legacy-text-chat' && proof.outcome === 'supported'
    })
  )
    return
  const result = resolveCapability({ ...access, identity, now, profile })

  if (result.status === 'yes') return access
}

function key(scope: NativeScope, identity: Target) {
  return JSON.stringify([
    scope.owner,
    scope.server,
    scope.device,
    scope.team,
    scope.chat,
    scope.instanceId,
    scope.bindingRevision,
    scope.conversation,
    scope.sessionEpoch,
    scope.adapterRevision,
    identity.provider,
    identity.channel,
    identity.model,
  ])
}

function observation(
  context: NativeScope,
  identity: ModelIdentity,
  grant: Grant,
  result: Result,
  expiresAt: string,
): Observation {
  const { reference, observedAt } = result
  const scope: ObservationScope = {
    person: context.owner,
    target: { kind: 'device', reference: context.device },
    team: context.team,
    binding: context.instanceId,
    bindingRevision: context.bindingRevision,
    credentialRevision: context.bindingRevision,
    termsRevision: grant.termsRevision,
  }
  const delivery: DeliveryVersion = {
    client: 'desktop',
    adapter: context.adapterRevision,
    session: context.conversation,
  }
  const claim = (kind: CapabilityClaim['evidence'][number]['kind']): CapabilityClaim => ({
    status: 'yes',
    evidence: [{ kind, reference, observedAt }],
  })
  const proof: CapabilityProof = {
    identity,
    scope,
    delivery,
    observedAt,
    expiresAt,
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    kind: identity.operation === 'tools' ? 'tool-call' : 'operation',
    outcome: 'supported',
    cost: 'paid',
    consent: 'granted',
    reference,
  }

  return {
    scope,
    delivery,
    implementation: claim('implementation'),
    policy: claim('policy'),
    choice: claim('choice'),
    observation: {
      identity,
      scope,
      observedAt,
      expiresAt,
      schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
      ids: { sent: identity.model, returned: result.model },
      authorization: claim('authorization'),
      access: {
        type: 'api-key',
        ...(grant.region && { region: grant.region }),
        ...(grant.project && { project: grant.project }),
      },
      proofs: [proof],
    },
  }
}

export function nativeObservations() {
  const entries = new Map<string, { expiresAt: string; chat: Observation; tools: Observation }>()

  return {
    observe: ((scope, identity) => {
      const item = entries.get(key(scope, identity))

      if (!item || !['chat', 'tools'].includes(identity.operation)) return
      if (item.expiresAt <= new Date().toISOString()) {
        entries.delete(key(scope, identity))

        return
      }

      return structuredClone(identity.operation === 'chat' ? item.chat : item.tools)
    }) satisfies Observe,
    record(scope: NativeScope, identity: Target, grant: Grant, result: Result) {
      if (!scope.sessionEpoch || identity.model !== result.model) return false
      const now = new Date().toISOString()
      const expiresAt = new Date(Date.parse(result.observedAt) + expiry).toISOString()
      const chatId = { ...identity, operation: 'chat' } as const
      const toolsId = { ...identity, operation: 'tools' } as const
      const chat = observation(scope, chatId, grant, result, expiresAt)
      const tools = observation(scope, toolsId, grant, result, expiresAt)

      if (
        resolveCapability({ ...chat, identity: chatId, now, profile: publishedProfile(chatId) })
          .status !== 'yes' ||
        resolveCapability({ ...tools, identity: toolsId, now, profile: publishedProfile(toolsId) })
          .status !== 'yes'
      )
        return false
      for (const [id, item] of entries) if (item.expiresAt <= now) entries.delete(id)
      if (entries.size >= 128 && !entries.has(key(scope, identity))) return false
      entries.set(key(scope, identity), { expiresAt, chat, tools })

      return true
    },
    clear() {
      entries.clear()
    },
  }
}
