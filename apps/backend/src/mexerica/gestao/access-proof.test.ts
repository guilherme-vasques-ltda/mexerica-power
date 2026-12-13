import { describe, expect, test } from 'bun:test'

import { verifyOperatorProof, verifyServiceProof } from './access-proof'
import { KEYS, NOW, SETTINGS, operatorProof, proof, serviceProof } from './test-support'

const asOperator = async (token: string | undefined, now = NOW) =>
  verifyOperatorProof(token, SETTINGS, KEYS, now)
const asService = async (token: string | undefined, now = NOW) =>
  verifyServiceProof(token, SETTINGS, KEYS, now)

describe('operator proof', () => {
  test('a person signed in through the panel is known by issuer and subject, not e-mail', async () => {
    expect(await asOperator(await operatorProof('idp-subject-1'))).toEqual({
      ok: true,
      value: { issuer: SETTINGS.issuer, subject: 'idp-subject-1' },
    })
  })

  test('no proof, an expired one and a forged one are refused', async () => {
    expect(await asOperator(undefined)).toEqual({ ok: false, reason: 'missing' })
    expect(await asOperator(await operatorProof(), new Date(NOW.getTime() + 3_600_000))).toEqual({
      ok: false,
      reason: 'expired',
    })
    expect(await asOperator(await operatorProof('x', { foreignKey: true }))).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(await asOperator('not-a-token')).toEqual({ ok: false, reason: 'invalid' })
  })

  test('another application or another team domain is refused', async () => {
    expect(await asOperator(await operatorProof('x', { audience: 'other-aud' }))).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect(
      await asOperator(await operatorProof('x', { issuer: 'https://other.example.test' })),
    ).toMatchObject({ ok: false, reason: 'invalid' })
  })

  test('an unsigned proof is refused', async () => {
    const body = (await operatorProof()).split('.')[1] ?? ''
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')

    expect(await asOperator(`${header}.${body}.`)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  test('a service token is not a person, even on the panel application', async () => {
    const token = await serviceProof(SETTINGS.serviceClientId, {
      audience: SETTINGS.operatorAudience,
    })

    expect(await asOperator(token)).toEqual({ ok: false, reason: 'wrong-kind' })
    expect(await asOperator(await proof({ email: 'a@example.test' }))).toEqual({
      ok: false,
      reason: 'wrong-kind',
    })
  })
})

describe('service proof', () => {
  test("the panel's Worker, through the entry's application, is accepted", async () => {
    expect(await asService(await serviceProof())).toEqual({
      ok: true,
      value: { clientId: SETTINGS.serviceClientId },
    })
  })

  test('another service token, or a person, is refused', async () => {
    expect(await asService(await serviceProof('other-client.access'))).toEqual({
      ok: false,
      reason: 'wrong-kind',
    })
    expect(
      await asService(await operatorProof('x', { audience: SETTINGS.serviceAudience })),
    ).toEqual({ ok: false, reason: 'wrong-kind' })
  })

  test("the panel application's proof does not open the entry", async () => {
    const token = await serviceProof(SETTINGS.serviceClientId, {
      audience: SETTINGS.operatorAudience,
    })

    expect(await asService(token)).toMatchObject({ ok: false, reason: 'invalid' })
  })
})
