// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { expiresAt, makeProof, now, scenario } from './fixtures.test-data.ts'
import { validateProof } from './index.ts'

test('proof is scoped to account, device, credential, terms and delivery revisions', () => {
  const input = scenario('tools')
  const proof = makeProof(input.identity)

  for (const change of [
    { team: 'team-b' },
    { person: 'person-b' },
    { target: { kind: 'server', reference: 'device-a' } } as const,
    { binding: 'binding-b' },
    { bindingRevision: '2' },
    { credentialRevision: '2' },
    { termsRevision: '2' },
  ]) {
    assert.deepEqual(validateProof(proof, { ...input, scope: { ...input.scope, ...change } }), {
      valid: false,
      reason: 'scope-mismatch',
    })
  }
  for (const change of [
    { client: '2' },
    { server: '2' },
    { adapter: '2' },
    { session: 'session-b' },
  ]) {
    assert.deepEqual(
      validateProof(proof, { ...input, delivery: { ...input.delivery, ...change } }),
      {
        valid: false,
        reason: 'delivery-mismatch',
      },
    )
  }
  assert.deepEqual(validateProof(proof, { ...input, revoked: true }), {
    valid: false,
    reason: 'revoked',
  })
  assert.deepEqual(validateProof(proof, { ...input, retired: true }), {
    valid: false,
    reason: 'retired',
  })
})

test('paid proof needs affirmative consent and unknown cost is not free', () => {
  const input = scenario('tools')
  const proof = { ...makeProof(input.identity), cost: 'paid' } as const

  for (const candidate of [
    proof,
    { ...proof, consent: 'refused' },
    { ...proof, cost: 'unknown', consent: 'granted' },
  ]) {
    assert.deepEqual(validateProof(candidate, input), { valid: false, reason: 'consent-required' })
  }
  assert.equal(validateProof({ ...proof, consent: 'granted' }, input).valid, true)
})

test('proof rejects expiry, future, invalid dates, unsupported versions and the wrong operation', () => {
  const input = scenario('tools')
  const proof = makeProof(input.identity)

  assert.deepEqual(validateProof(proof, { ...input, now: expiresAt }), {
    valid: false,
    reason: 'not-current',
  })
  assert.deepEqual(validateProof({ ...proof, observedAt: expiresAt }, input), {
    valid: false,
    reason: 'not-current',
  })
  assert.deepEqual(validateProof({ ...proof, expiresAt: '2026-02-31T00:00:00Z' }, input), {
    valid: false,
    reason: 'not-current',
  })
  assert.deepEqual(validateProof({ ...proof, schemaVersion: 2 }, input), {
    valid: false,
    reason: 'invalid-proof',
  })
  assert.deepEqual(validateProof({ ...proof, kind: 'operation' }, input), {
    valid: false,
    reason: 'operation-mismatch',
  })
  assert.deepEqual(
    validateProof(proof, { ...input, identity: { ...input.identity, operation: 'chat' } }),
    { valid: false, reason: 'identity-mismatch' },
  )
})

test('inconclusive probes are not denials and only normalized evidence is returned', () => {
  const input = scenario('tools')
  const proof = makeProof(input.identity)

  assert.deepEqual(validateProof({ ...proof, outcome: 'inconclusive' }, input), {
    valid: false,
    reason: 'inconclusive',
  })
  assert.deepEqual(
    validateProof(
      {
        ...proof,
        extra: { arguments: ['synthetic payload'] },
        expiresAt: now,
        outcome: 'unsupported',
      },
      input,
    ),
    { valid: false, reason: 'not-current' },
  )
  assert.deepEqual(
    validateProof({ ...proof, extra: { arguments: ['synthetic payload'] } }, input),
    {
      valid: true,
      kind: 'tool-call',
      outcome: 'supported',
      evidence: { kind: 'proof', reference: proof.reference, observedAt: proof.observedAt },
    },
  )
})
