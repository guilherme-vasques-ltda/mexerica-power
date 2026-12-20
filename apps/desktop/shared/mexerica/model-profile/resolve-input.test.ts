// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { evidence, expiresAt, makeProof, now, scenario } from './fixtures.test-data.ts'
import { resolveCapability } from './index.ts'

import type { CapabilityClaim } from './index.ts'

const input = scenario()
const proof = { ...makeProof(), kind: 'legacy-text-chat' } as const
const observation = { ...input.observation, proofs: [proof] }
const withProof = { ...input, request: 'text-only', observation } as const

test('invalid withdrawal and revocation dates never enable a legacy or published capability', () => {
  for (const malformed of ['not-a-date', '2026-02-31T00:00:00Z', null] as string[]) {
    const withdrawal = { ...input.profile, withdrawals: [{ effectiveAt: malformed }] }
    const revocation = { ...observation, revokedAt: malformed }

    assert.equal(
      resolveCapability({ ...withProof, profile: withdrawal }).reason,
      'retirement-date-invalid',
    )
    assert.equal(
      resolveCapability({ ...withProof, observation: revocation }).reason,
      'revocation-date-invalid',
    )
    assert.equal(
      resolveCapability({ ...withProof, observation: revocation, profile: undefined }).status,
      'unknown',
    )
  }
  assert.equal(
    resolveCapability({ ...withProof, observation: { ...observation, revokedAt: now } }).status,
    'no',
  )
  assert.equal(
    resolveCapability({
      ...withProof,
      profile: { ...input.profile, withdrawals: [{ effectiveAt: expiresAt }] },
    }).status,
    'yes',
  )
})

function inputsWithClaim(claim: CapabilityClaim) {
  return [
    { ...withProof, profile: { ...input.profile, published: claim } },
    { ...withProof, observation: { ...observation, authorization: claim } },
    { ...withProof, implementation: claim },
    { ...withProof, policy: claim },
    { ...withProof, choice: claim },
    { ...withProof, observation: { ...observation, advertised: claim } },
  ]
}

test('explicit unknown and unrecognized statuses in any gate differ from omitted publication', () => {
  for (const status of ['unknown', 'unexpected', undefined]) {
    const claim = { status, evidence: [evidence('policy')] } as CapabilityClaim

    for (const candidate of inputsWithClaim(claim)) {
      assert.equal(resolveCapability(candidate).status, 'unknown')
    }
  }
  assert.equal(resolveCapability({ ...withProof, profile: undefined }).reason, 'legacy-text-proven')
  assert.equal(
    resolveCapability({ ...withProof, profile: { ...input.profile, reviewedAt: expiresAt } })
      .reason,
    'publication-unknown',
  )
})

test('a malformed consent requirement in any gate cannot grant access', () => {
  for (const consentRequired of ['yes', 1, null, {}, 'false', 0]) {
    const claim = {
      status: 'yes',
      evidence: [evidence('policy')],
      consentRequired,
    } as unknown as CapabilityClaim

    for (const candidate of inputsWithClaim(claim)) {
      assert.equal(resolveCapability(candidate).status, 'unknown')
    }
  }
})

test('each positive or conditional gate needs nonempty, valid and current evidence', () => {
  const known = evidence('policy')

  for (const evidenceSet of [
    [],
    null,
    [null],
    [{ ...known, kind: 'unexpected' }],
    [{ ...known, reference: ' ' }],
    [{ ...known, observedAt: 'invalid' }],
    [{ ...known, observedAt: '2026-02-31T00:00:00Z' }],
    [{ ...known, observedAt: expiresAt }],
    [known, { ...known, observedAt: expiresAt }],
  ]) {
    for (const status of ['yes', 'conditional']) {
      const claim = { status, evidence: evidenceSet } as CapabilityClaim

      for (const candidate of inputsWithClaim(claim)) {
        const verdict = resolveCapability(candidate)

        assert.equal(verdict.status, 'unknown')
        assert.ok(verdict.evidence.every((entry) => entry.observedAt < expiresAt))
      }
    }
  }
  assert.equal(
    resolveCapability({ ...withProof, policy: { status: 'no', evidence: [] } }).reason,
    'policy-denied',
  )
})
