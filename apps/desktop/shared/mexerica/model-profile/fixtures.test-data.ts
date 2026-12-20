// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MODEL_PROFILE_SCHEMA_VERSION } from './index.ts'

import type {
  CapabilityClaim,
  CapabilityInput,
  CapabilityProof,
  Evidence,
  ModelIdentity,
  ModelObservation,
  ModelProfile,
  ObservationScope,
  Operation,
} from './index.ts'

export const observedAt = '2026-01-01T00:00:00Z'
export const now = '2026-01-02T00:00:00Z'
export const expiresAt = '2026-01-03T00:00:00Z'
export const scope: ObservationScope = {
  team: 'team-a',
  person: 'person-a',
  target: { kind: 'device', reference: 'device-a' },
  binding: 'binding-a',
  bindingRevision: '1',
  credentialRevision: '1',
  termsRevision: '1',
}
const delivery = { client: '1', server: '1', adapter: '1', session: 'session-a' }

export function evidence(kind: Evidence['kind']): Evidence {
  return { kind, reference: `fixture-${kind}`, observedAt }
}

export function claim(
  kind: Evidence['kind'],
  status: CapabilityClaim['status'] = 'yes',
): CapabilityClaim {
  return { status, evidence: [evidence(kind)] }
}

export function makeIdentity(operation: Operation = 'chat'): ModelIdentity {
  return { provider: 'provider-a', channel: 'api-a', model: 'model-a', operation }
}

export function makeProof(identity = makeIdentity()): CapabilityProof {
  return {
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    identity,
    scope,
    delivery,
    observedAt,
    expiresAt,
    kind: identity.operation === 'tools' ? 'tool-call' : 'operation',
    outcome: 'supported',
    cost: 'free',
    reference: 'receipt-a',
  }
}

export function scenario(operation: Operation = 'chat'): CapabilityInput & {
  profile: ModelProfile
  observation: ModelObservation
} {
  const identity = makeIdentity(operation)

  return {
    identity,
    scope,
    delivery,
    now,
    profile: {
      schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
      identity,
      revision: '1',
      displayName: 'Model A',
      reviewedAt: observedAt,
      published: claim('publication'),
    },
    observation: {
      schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
      identity,
      scope,
      observedAt,
      expiresAt,
      authorization: claim('authorization'),
    },
    implementation: claim('implementation'),
    policy: claim('policy'),
    choice: claim('choice'),
  }
}
