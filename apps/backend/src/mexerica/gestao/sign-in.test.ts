import { describe, expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'

describe('signing in', () => {
  const post = (path: string, body: unknown) =>
    signedRequest(path, { method: 'POST', body: JSON.stringify(body) })

  test('asking for a code answers the same for an operator, a stranger and a broken address', async () => {
    const { app, codes, entries } = setup()
    const answers = []

    for (const email of ['owner@example.test', 'stranger@example.test', 'not-an-address', ''])
      answers.push(await app.fetch(post('/v1/session/code', { email })))
    for (const answer of answers) {
      expect(answer.status).toBe(202)
      expect(await answer.json()).toEqual({ ok: true })
    }
    await Bun.sleep(5)
    expect(codes).toHaveLength(4)
    expect(entries.map((entry) => entry.reason ?? '').sort((a, b) => a.localeCompare(b))).toEqual([
      'code-requested',
      'code-requested-skipped',
      'code-requested-skipped',
      'code-requested-skipped',
    ])
    expect(JSON.stringify(entries)).not.toContain('@')
  })

  test('a wrong code and an unknown address fail with the same answer', async () => {
    const { app } = setup()
    const wrong = await app.fetch(
      post('/v1/session/verify', { email: 'owner@example.test', code: '000000' }),
    )
    const unknown = await app.fetch(
      post('/v1/session/verify', { email: 'x@example.test', code: '123456' }),
    )

    expect(wrong.status).toBe(400)
    expect(unknown.status).toBe(400)
    expect(await wrong.json()).toEqual(await unknown.json())
    const ok = await app.fetch(
      post('/v1/session/verify', { email: 'owner@example.test', code: '123456' }),
    )

    expect(await ok.json()).toEqual({ login: 'L'.repeat(43), options: { challenge: 'c' } })
  })

  test('the passkey step hands the session to the Worker only once it is recorded', async () => {
    const { app, entries } = setup()
    const ok = await app.fetch(post('/v1/session/passkey', { login: 'L'.repeat(43), response: {} }))

    expect(await ok.json()).toEqual({ session: OWNER_TOKEN, expiresAt: NOW.toISOString() })
    expect(entries.at(-1)).toMatchObject({
      action: 'session.passkey',
      outcome: 'allowed',
      reason: 'session-started',
    })
    const bad = await app.fetch(
      post('/v1/session/passkey', { login: 'M'.repeat(43), response: {} }),
    )

    expect(bad.status).toBe(400)
    expect(entries.at(-1)).toMatchObject({ outcome: 'refused', reason: 'passkey-invalid' })
    const unrecorded = setup({ recordFails: true })
    const lost = await unrecorded.app.fetch(
      post('/v1/session/passkey', { login: 'L'.repeat(43), response: {} }),
    )

    expect(lost.status).toBe(503)
    expect(JSON.stringify(await lost.json())).not.toContain(OWNER_TOKEN)
    expect(unrecorded.ended).toEqual([OWNER_TOKEN])
  })

  test('sign-in steps need the signature too, take JSON objects only, and are limited per address', async () => {
    const { app } = setup({ signInPerAddress: 2 })
    const plain = new Request('http://entry.internal/v1/session/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":"owner@example.test"}',
    })

    expect((await app.fetch(plain)).status).toBe(404)
    expect((await app.fetch(post('/v1/session/verify', ['array']))).status).toBe(400)
    expect((await app.fetch(signedRequest('/v1/session/verify', { method: 'GET' }))).status).toBe(
      404,
    )
    expect((await app.fetch(post('/v1/session/verify', { email: 'a', code: 'b' }))).status).toBe(
      400,
    )
    expect((await app.fetch(post('/v1/session/verify', { email: 'a', code: 'b' }))).status).toBe(
      400,
    )
    expect((await app.fetch(post('/v1/session/verify', { email: 'a', code: 'b' }))).status).toBe(
      429,
    )
    expect((await app.fetch(post('/v1/session/code', { email: 'a' }))).status).toBe(202)
  })

  test('tries of one address on two servers count together', async () => {
    const tries = new Map<string, number>()
    const pastSharedLimit = async (address: string, limit: number) => {
      tries.set(address, (tries.get(address) ?? 0) + 1)

      return tries.get(address)! > limit
    }
    const servers = [1, 2].map(() => setup({ signInPerAddress: 2, pastSharedLimit }).app)
    const statuses = []

    for (const turn of [0, 1, 0, 1])
      statuses.push(
        (await servers[turn]!.fetch(post('/v1/session/verify', { email: 'a', code: 'b' }))).status,
      )
    expect(statuses).toEqual([400, 400, 429, 429])
  })
})
