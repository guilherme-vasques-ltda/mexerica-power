// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { visibleModels } from '../../../electron/main/mexerica/engine/model-visibility.ts'

import { claim, evidence, expiresAt, makeProof, now, scenario } from './fixtures.test-data.ts'
import { resolveCapability } from './index.ts'

import type { CapabilityInput, CapabilityReason, CapabilityStatus, Operation } from './index.ts'

function assertVerdict(input: CapabilityInput, status: CapabilityStatus, reason: CapabilityReason) {
  const verdict = resolveCapability(input)

  assert.equal(verdict.status, status)
  assert.equal(verdict.reason, reason)
}

test('all public operations resolve only on the exact provider, channel, model and operation', () => {
  const operations: Operation[] = [
    'chat',
    'describe',
    'document',
    'transcribe',
    'speak',
    'live',
    'generate',
    'edit',
    'extend',
    'search',
    'classify',
    'embed',
    'batch',
    'tools',
  ]

  for (const operation of operations) {
    const input = scenario(operation)
    const observation = { ...input.observation, proofs: [makeProof(input.identity)] }

    assertVerdict({ ...input, observation }, 'yes', 'supported')
    for (const change of [
      { provider: 'provider-b' },
      { channel: 'api-b' },
      { model: 'model-b' },
      { operation: operation === 'chat' ? ('edit' as const) : ('chat' as const) },
    ]) {
      assertVerdict(
        { ...input, observation, identity: { ...input.identity, ...change } },
        'unknown',
        'publication-unknown',
      )
    }
  }
})

test('observation compares with the existing menu without changing the saved choice', () => {
  const saved = Object.freeze({ provider: 'provider-a', channel: 'api-a', model: 'model-a-old' })
  const legacyMenu = {
    showNew: true,
    available: [saved.model, 'model-specialist'],
    seen: [
      { id: saved.model, visible: false },
      { id: 'model-specialist', visible: true },
    ],
  }
  const before = { saved, categories: visibleModels(legacyMenu) }
  const specialist = scenario('generate')
  const selectedChat = scenario('chat')
  const partial = {
    ...selectedChat.observation,
    ids: { selected: saved.model },
    catalog: { completeness: 'partial', presence: 'absent', evidence: [evidence('catalog')] },
  } as const

  assertVerdict(
    { ...selectedChat, observation: partial, profile: undefined },
    'unknown',
    'publication-unknown',
  )
  assertVerdict(
    { ...selectedChat, observation: { ...partial, authorization: claim('authorization', 'no') } },
    'no',
    'account-denied',
  )
  assertVerdict(specialist, 'yes', 'supported')
  assertVerdict(
    { ...specialist, identity: { ...specialist.identity, operation: 'chat' } },
    'unknown',
    'publication-unknown',
  )
  assert.deepEqual({ saved, categories: visibleModels(legacyMenu) }, before)
  assert.equal(saved.model, 'model-a-old')
})

test('partial omission is not removal and complete omission does not broaden account access', () => {
  const input = scenario()
  const catalog = {
    completeness: 'partial',
    presence: 'absent',
    evidence: [evidence('catalog')],
  } as const
  const observation = { ...input.observation, catalog }

  assertVerdict({ ...input, observation }, 'yes', 'supported')
  assertVerdict(
    {
      ...input,
      observation: { ...observation, catalog: { ...catalog, completeness: 'complete' } },
    },
    'no',
    'unlisted',
  )
  assertVerdict(
    { ...input, observation: { ...observation, expiresAt: now } },
    'unknown',
    'account-unknown',
  )
  assertVerdict({ ...input, observation: { ...observation, revokedAt: now } }, 'no', 'revoked')
})

test('all hard denials beat missing evidence, conditions and consent', () => {
  const input = scenario('tools')
  const policy = { ...claim('policy', 'conditional'), consentRequired: true }

  assertVerdict(
    { ...input, profile: undefined, policy, choice: claim('choice', 'no') },
    'no',
    'choice-denied',
  )
  assertVerdict(
    { ...input, policy, implementation: claim('implementation', 'no') },
    'no',
    'implementation-denied',
  )
  assertVerdict(
    { ...input, policy, observation: { ...input.observation, advertised: claim('catalog', 'no') } },
    'no',
    'advertised-denied',
  )
  assertVerdict(
    { ...input, policy, profile: { ...input.profile, published: claim('publication', 'no') } },
    'no',
    'published-denied',
  )
})

test('identity conflicts do not promote and dated aliases never overwrite selection', () => {
  const input = scenario()
  const observation = {
    ...input.observation,
    ids: { selected: 'older-choice', sent: 'model-alias', returned: 'model-a' },
  }
  const profile = { ...input.profile, aliases: [{ id: 'model-alias', validUntil: expiresAt }] }

  assertVerdict({ ...input, observation, profile }, 'yes', 'supported')
  assertVerdict(
    {
      ...input,
      observation,
      profile: { ...profile, aliases: [{ id: 'model-alias', validUntil: now }] },
    },
    'unknown',
    'identity-conflict',
  )
  assertVerdict(
    {
      ...input,
      observation: { ...observation, ids: { ...observation.ids, returned: 'different-model' } },
      profile,
    },
    'unknown',
    'identity-conflict',
  )
  assert.equal(observation.ids.selected, 'older-choice')
})

test('a regional withdrawal is effective at its instant and unknown region cannot bypass it', () => {
  const input = scenario()
  const profile = { ...input.profile, withdrawals: [{ effectiveAt: now, region: 'region-a' }] }
  const access = { type: 'api-key', region: 'region-a' } as const

  assertVerdict({ ...input, profile }, 'unknown', 'retirement-region-unknown')
  assertVerdict(
    { ...input, profile, observation: { ...input.observation, access } },
    'no',
    'retired',
  )
  assertVerdict(
    {
      ...input,
      profile,
      observation: { ...input.observation, access: { ...access, region: 'region-b' } },
    },
    'yes',
    'supported',
  )
})

test('legacy text proof is explicit, scoped and never enables tools, media or a forbidden choice', () => {
  const input = scenario()
  const proof = { ...makeProof(), kind: 'legacy-text-chat' } as const
  const observation = { ...input.observation, proofs: [proof] }
  const withoutProfile = { ...input, observation, profile: undefined }

  assertVerdict(withoutProfile, 'unknown', 'publication-unknown')
  assertVerdict({ ...withoutProfile, request: 'text-only' }, 'yes', 'legacy-text-proven')
  assertVerdict(
    { ...withoutProfile, request: 'text-only', scope: { ...input.scope, credentialRevision: '2' } },
    'unknown',
    'publication-unknown',
  )
  assertVerdict(
    { ...withoutProfile, request: 'text-only', choice: claim('choice', 'no') },
    'no',
    'choice-denied',
  )
  assertVerdict(
    {
      ...withoutProfile,
      identity: { ...input.identity, operation: 'describe' },
      request: 'text-only',
    },
    'unknown',
    'publication-unknown',
  )
})

test('tools require a scoped successful call proof rather than discovery or key verification', () => {
  const input = scenario('tools')
  const advertised = claim('catalog')
  const matching = makeProof(input.identity)
  const probe = { ...input.observation, advertised }

  assertVerdict({ ...input, observation: probe }, 'unknown', 'proof-required')
  assertVerdict(
    { ...input, observation: { ...probe, proofs: [{ ...matching, outcome: 'inconclusive' }] } },
    'unknown',
    'proof-required',
  )
  assertVerdict(
    {
      ...input,
      observation: { ...probe, proofs: [matching, { ...matching, outcome: 'unsupported' }] },
    },
    'no',
    'proof-denied',
  )
  assertVerdict(
    {
      ...input,
      observation: { ...probe, proofs: [matching] },
      delivery: { ...input.delivery, adapter: '2' },
    },
    'unknown',
    'proof-required',
  )
  assertVerdict(
    {
      ...input,
      observation: { ...probe, proofs: [matching] },
      policy: { ...claim('policy'), consentRequired: true },
    },
    'conditional',
    'consent-required',
  )
})

test('an alternative must be independently available and stays advisory', () => {
  const input = scenario()
  const alternative = scenario('describe')
  const denied = { ...input, implementation: claim('implementation', 'no') }
  const verdict = resolveCapability({ ...denied, alternative })

  assert.equal(verdict.status, 'no')
  assert.equal(verdict.identity, input.identity)
  assert.equal(verdict.alternative, alternative.identity)
  assert.equal(
    resolveCapability({ ...denied, alternative: { ...alternative, policy: claim('policy', 'no') } })
      .alternative,
    undefined,
  )
})
