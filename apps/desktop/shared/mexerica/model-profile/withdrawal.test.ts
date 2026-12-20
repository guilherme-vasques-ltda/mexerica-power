// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { scenario } from './fixtures.test-data.ts'
import { publishedProfile, resolveCapability } from './index.ts'

import type { CapabilityInput, CapabilityReason, CapabilityStatus, ModelIdentity } from './index.ts'

function assertVerdict(input: CapabilityInput, status: CapabilityStatus, reason: CapabilityReason) {
  const verdict = resolveCapability(input)

  assert.equal(verdict.status, status)
  assert.equal(verdict.reason, reason)
}

const opus45: ModelIdentity = {
  provider: 'anthropic',
  channel: 'messages',
  operation: 'chat',
  model: 'claude-opus-4-5-20251101',
}
const opus45Alias = 'claude-opus-4-5'
const opus45Cutoff = '2027-01-22T00:00:00Z'
const beforeOpus45Cutoff = '2027-01-21T23:59:59.999Z'

test('both Claude Opus 4.5 IDs retire at the exact cutoff without account data', () => {
  const { scope, delivery } = scenario()

  for (const model of [opus45.model, opus45Alias]) {
    const identity = Object.freeze({ ...opus45, model })
    const profile = publishedProfile(identity)
    const input = { identity, profile, scope, delivery }

    assert.ok(profile)
    assert.equal(profile.identity, identity)
    assert.deepEqual(profile.withdrawals, [{ effectiveAt: opus45Cutoff }])
    assertVerdict({ ...input, now: beforeOpus45Cutoff }, 'unknown', 'account-unknown')
    assertVerdict({ ...input, now: opus45Cutoff }, 'no', 'retired')

    const after = resolveCapability({ ...input, now: '2027-01-22T00:00:00.001Z' })

    assert.equal(after.status, 'no')
    assert.equal(after.reason, 'retired')
    assert.equal(after.identity, identity)
    assert.ok(
      after.evidence.some(
        ({ kind, reference }) =>
          kind === 'publication' &&
          reference === 'https://platform.claude.com/docs/en/about-claude/model-deprecations',
      ),
    )
  }
})

test('Claude Opus 4.5 exposes its snapshot as canonical without rewriting either selection', () => {
  const input = scenario()

  for (const [model, other] of [
    [opus45Alias, opus45.model],
    [opus45.model, opus45Alias],
  ]) {
    const identity = Object.freeze({ ...opus45, model })
    const profile = publishedProfile(identity)
    const observation = {
      ...input.observation,
      identity,
      expiresAt: '2027-01-23T00:00:00Z',
      ids: { selected: model, sent: model, returned: other },
    }
    const candidate = { ...input, identity, profile, observation }
    const before = resolveCapability({ ...candidate, now: beforeOpus45Cutoff })

    assert.equal(profile?.canonicalModel, 'claude-opus-4-5-20251101')
    assert.equal(before.status, 'conditional')
    assert.equal(before.reason, 'published-conditional')
    assert.equal(before.identity, identity)
    assertVerdict({ ...candidate, now: opus45Cutoff }, 'no', 'retired')
  }
})

test('Claude Opus 4.5 metadata stays off other operations, gateways and unknown IDs', () => {
  const { scope, delivery } = scenario()
  const cases: [Partial<ModelIdentity>, CapabilityStatus | undefined][] = [
    [{ operation: 'describe' }, 'conditional'],
    [{ operation: 'tools' }, 'conditional'],
    [{ channel: 'batch', operation: 'batch' }, 'conditional'],
    [{ channel: 'batch' }, undefined],
    [{ channel: 'vertex' }, undefined],
    [{ provider: 'bedrock' }, undefined],
    [{ provider: 'openrouter' }, undefined],
    [{ provider: 'concentrate' }, undefined],
    [{ model: 'claude-opus-4-5-20251102' }, undefined],
    [{ model: 'claude-opus-4-6' }, 'yes'],
  ]

  for (const model of [opus45.model, opus45Alias]) {
    for (const [change, status] of cases) {
      const identity = { ...opus45, model, ...change }
      const profile = publishedProfile(identity)

      assert.equal(profile?.published.status, status)
      assert.equal(profile?.canonicalModel, undefined)
      assert.equal(profile?.aliases, undefined)
      assert.equal(profile?.withdrawals, undefined)
      assertVerdict(
        { identity, profile, scope, delivery, now: opus45Cutoff },
        'unknown',
        status ? 'account-unknown' : 'publication-unknown',
      )
    }
  }
})
