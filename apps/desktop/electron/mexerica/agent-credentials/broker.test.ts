/* eslint-disable sonarjs/no-hardcoded-ip -- documentation and private-range addresses are the test data */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { fileAudit } from './transport.ts'
import { ask, destination, FAKE, input, rulesFile, SCOPE_A, setup } from './fixture.ts'

type Answer = {
  ok: boolean
  error?: string
  status?: number
  headers?: Record<string, string>
  body?: string
  credentials?: Record<string, unknown>[]
}

describe('credential counter', () => {
  let dest: Awaited<ReturnType<typeof destination>>
  let tmp: string
  const closers: (() => void)[] = []

  beforeEach(async () => {
    dest = await destination()
    tmp = mkdtempSync(path.join(os.tmpdir(), 'mexerica-cred-test-'))
  })
  afterEach(() => {
    for (const close of closers.splice(0)) close()
    dest.close()
    rmSync(tmp, { recursive: true, force: true })
  })

  async function ready(extra = {}) {
    const ctx = setup(extra, dest.target)

    ctx.dirs.path = tmp
    await ctx.store.save(input())
    const grant = ctx.broker.grantAgent({ agent: 'claude-code' })

    closers.push(grant.close)
    const call = (request: Record<string, unknown>, key = grant.env.MEXERICA_CREDENTIAL_KEY) =>
      ask(grant.env.MEXERICA_CREDENTIAL_SOCKET, {
        key,
        op: 'call',
        ...request,
      }) as Promise<Answer | null>

    return { ...ctx, grant, call }
  }
  const get = { name: 'BILLING_API', method: 'GET', path: '/v1/echo' }

  it('calls the fixed destination with the current value and returns only safe headers', async () => {
    const { call } = await ready()
    const answer = await call(get)

    assert.equal(answer?.ok, true)
    assert.equal(answer?.status, 200)
    assert.equal(dest.seen[0]?.headers.authorization, `Bearer ${FAKE}`)
    assert.ok(!JSON.stringify(answer).includes(FAKE))
    assert.equal(answer?.headers?.['x-request-id'], 'req-1')
    assert.equal(answer?.headers?.['set-cookie'], undefined)
    assert.equal(answer?.headers?.['x-internal'], undefined)
  })

  it('refuses the whole answer when the value shows in it, in any known form', async () => {
    const { call, audit } = await ready()

    for (const leak of [
      'leak',
      'leak-header',
      'leak-hidden-header',
      'leak-header-name',
      'leak-b64',
      'leak-b64url',
      'leak-hex',
    ]) {
      const answer = await call({ ...get, path: `/v1/${leak}` })

      assert.deepEqual(
        answer,
        { ok: false, error: 'response_contains_credential', status: 200 },
        leak,
      )
    }
    assert.ok(audit.some((entry) => entry.result === 'refused: response_contains_credential'))
    assert.ok(!JSON.stringify(audit).includes(FAKE))
  })

  it('returns only the rate-limit headers from the fixed list, never one by prefix', async () => {
    const { call } = await ready()
    const answer = await call({ ...get, path: '/v1/ratelimit' })

    assert.equal(answer?.headers?.['x-ratelimit-remaining'], '9')
    assert.equal(answer?.headers?.['x-ratelimit-note'], undefined)
  })

  it('sends a header-style value in the named header', async () => {
    const { call, store } = await ready()

    await store.save(input({ delivery: { kind: 'header', name: 'X-Api-Key' }, value: undefined }))
    const answer = await call(get)

    assert.equal(dest.seen.at(-1)?.headers['x-api-key'], FAKE)
    assert.equal(dest.seen.at(-1)?.headers.authorization, undefined)
    assert.ok(!JSON.stringify(answer).includes(FAKE))
  })

  it('reads the value afresh: a new one counts from the next call, without a restart', async () => {
    const { call, store } = await ready()

    await call(get)
    await store.save(input({ value: 'second-fake-value-0987654321' }))
    await call(get)
    assert.equal(dest.seen[0]?.headers.authorization, `Bearer ${FAKE}`)
    assert.equal(dest.seen[1]?.headers.authorization, 'Bearer second-fake-value-0987654321')
  })

  it('refuses a revoked, a removed, an unknown and an invalid name alike, sending nothing', async () => {
    const { call, store } = await ready()

    await store.setActive('BILLING_API', false)
    const revoked = await call(get)

    await store.remove('BILLING_API')
    const removed = await call(get)
    const unknown = await call({ ...get, name: 'NOPE' })
    const invalid = await call({ ...get, name: 'bad name' })

    for (const answer of [revoked, removed, unknown, invalid]) assert.deepEqual(answer, revoked)
    assert.deepEqual(revoked, { ok: false, error: 'credential' })
    assert.equal(dest.seen.length, 0)
    await store.save(input())
    await store.setActive('BILLING_API', true)
    assert.equal((await call(get))?.ok, true)
  })

  it('answers nothing to a wrong, a missing or an expired key', async () => {
    const { call, grant, keys } = await ready()

    assert.equal(await call(get, 'wrong'), null)
    assert.equal(await call(get, null as never), null)
    assert.equal(await call(get, `${grant.env.MEXERICA_CREDENTIAL_KEY}0`), null)
    assert.equal(keys.items.size, 1)
    assert.equal(dest.seen.length, 0)

    let clock = 1000
    const aged = setup({ now: () => clock, lifetimeMs: 50 }, dest.target)

    aged.dirs.path = tmp
    await aged.store.save(input())
    const short = aged.broker.grantAgent({ agent: 'codex' })

    closers.push(short.close)
    const send = () =>
      ask(short.env.MEXERICA_CREDENTIAL_SOCKET, {
        key: short.env.MEXERICA_CREDENTIAL_KEY,
        op: 'list',
      })

    assert.ok(await send())
    clock += 51
    assert.equal(await send(), null)
  })

  it('stops answering when its agent ends', async () => {
    const { call, grant } = await ready()

    grant.close()
    assert.equal(await call(get), null)
  })

  it('refuses a method, path or header outside what was authorized', async () => {
    const { call } = await ready()
    const refusals = [
      { ...get, method: 'DELETE' },
      { ...get, path: '/v2/echo' },
      { ...get, path: '/v1evil/echo' },
      { ...get, path: '/v1/../admin' },
      { ...get, path: '/v1/%2e%2e/admin' },
      { ...get, path: '//evil.com/v1/echo' },
      { ...get, path: 'https://evil.com/v1/echo' },
      { ...get, headers: { Authorization: 'Bearer other' } },
      { ...get, headers: { Cookie: 'a=b' } },
      { ...get, headers: { Host: 'evil.com' } },
      { ...get, body: 'x' },
      { ...get, method: 'POST', body: 'x'.repeat(270_000) },
    ]

    for (const request of refusals)
      assert.equal((await call(request))?.ok, false, JSON.stringify(request))
    assert.equal(dest.seen.length, 0)
  })

  it('does not follow a redirect', async () => {
    const { call } = await ready()
    const answer = await call({ ...get, path: '/v1/redirect' })

    assert.equal(answer?.status, 302)
    assert.equal(dest.seen.length, 1)
  })

  it('lists names, destination and scope, never a value', async () => {
    const { grant, store } = await ready()

    await store.save(input({ name: 'OTHER_API', value: 'another-fake-value-111111' }))
    const answer = (await ask(grant.env.MEXERICA_CREDENTIAL_SOCKET, {
      key: grant.env.MEXERICA_CREDENTIAL_KEY,
      op: 'list',
    })) as Answer

    assert.deepEqual(answer.credentials?.map((item) => item.name).sort(), [
      'BILLING_API',
      'OTHER_API',
    ])
    assert.ok(!JSON.stringify(answer).includes(FAKE))
    assert.ok(!JSON.stringify(answer).includes('another-fake'))
    assert.equal(answer.credentials?.[0]?.origin, 'https://api.exemplo.com')
  })

  it('records every call before it goes out, without value, body or query', async () => {
    const { call, audit } = await ready()

    await call({ ...get, path: '/v1/echo?secret=1', method: 'POST', body: 'payload-body' })
    await call({ ...get, name: 'NOPE' })
    const text = JSON.stringify(audit)

    assert.equal(audit[0]?.result, 'sent')
    assert.equal(audit[0]?.path, '/v1')
    assert.equal(audit[0]?.destination, 'https://api.exemplo.com')
    assert.equal(audit[0]?.credential, 'BILLING_API')
    assert.equal(audit[0]?.agent, 'claude-code')
    assert.ok(audit.some((entry) => entry.result.startsWith('refused')))
    for (const hidden of [FAKE, 'payload-body', 'secret=1', '/v1/echo'])
      assert.ok(!text.includes(hidden))
  })

  it('refuses when the record cannot be written, and sends nothing', async () => {
    const failing = (): never => {
      throw new Error('disk full')
    }
    const { call } = await ready({ audit: failing })
    const answer = await call(get)

    assert.equal(answer?.ok, false)
    assert.equal(dest.seen.length, 0)
  })

  it('writes the record to a file only its owner reads, with no value', async () => {
    const file = path.join(tmp, 'audit.log')
    const { call } = await ready({ audit: fileAudit(() => file) })

    await call(get)
    assert.ok(readFileSync(file, 'utf8').includes('BILLING_API'))
    assert.ok(!readFileSync(file, 'utf8').includes(FAKE))
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0)
  })

  it('trusts only the binding in the credential store, not the file of rules', async () => {
    const { call, store, keys, grant } = await ready()
    const file = rulesFile(tmp)
    const original = readFileSync(file, 'utf8')
    const saved = JSON.parse(original) as { scope: string; items: Record<string, unknown>[] }
    const edits: ((rules: Record<string, unknown>[]) => unknown)[] = [
      (rules) => rules.map((rule) => ({ ...rule, origin: 'https://evil.example.com' })),
      (rules) => rules.map((rule) => ({ ...rule, pathPrefix: '/' })),
      (rules) => rules.map((rule) => ({ ...rule, methods: ['GET', 'POST', 'DELETE'] })),
      (rules) => rules.map((rule) => ({ ...rule, delivery: { kind: 'header', name: 'X-Other' } })),
      () => [],
    ]

    for (const edit of edits) {
      writeFileSync(file, JSON.stringify({ ...saved, items: edit(saved.items) }))
      assert.deepEqual(await call(get), { ok: false, error: 'credential' })
    }
    await store.setActive('BILLING_API', false)
    writeFileSync(file, original)
    assert.deepEqual(await call(get), { ok: false, error: 'credential' })
    const listed = (await ask(grant.env.MEXERICA_CREDENTIAL_SOCKET, {
      key: grant.env.MEXERICA_CREDENTIAL_KEY,
      op: 'list',
    })) as Answer

    assert.deepEqual(listed.credentials, [])
    assert.equal(dest.seen.length, 0)
    assert.equal(keys.items.size, 1)
  })

  it('a revoked credential stays revoked when the file says active', async () => {
    const { call, store } = await ready()
    const file = rulesFile(tmp)

    await store.setActive('BILLING_API', false)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] }

    writeFileSync(
      file,
      JSON.stringify({ ...saved, items: saved.items.map((rule) => ({ ...rule, active: true })) }),
    )
    assert.deepEqual(await call(get), { ok: false, error: 'credential' })
    assert.equal(dest.seen.length, 0)
  })

  it('keeps the value out of the file and the rules with the value in the credential store', async () => {
    const { keys } = await ready()
    const [item] = [...keys.items.values()]
    const bound = JSON.parse(item ?? '{}') as Record<string, unknown>

    assert.equal(bound.value, FAKE)
    assert.equal(bound.origin, 'https://api.exemplo.com')
    assert.equal(bound.active, true)
    assert.ok(!readFileSync(rulesFile(tmp), 'utf8').includes(FAKE))
  })

  it('pins the connection to the address it checked, and refuses a private one', async () => {
    const sent: unknown[] = []
    const publicResolve = () => Promise.resolve([{ address: '93.184.216.34', family: 4 }])
    const transport = (request: unknown) => {
      sent.push(request)

      return Promise.resolve({
        status: 204,
        headers: [] as [string, string][],
        body: Buffer.alloc(0),
      })
    }
    const make = async (resolveAddresses: typeof publicResolve) => {
      const ctx = setup({ transport, resolveAddresses, resolveTarget: undefined }, dest.target)

      ctx.dirs.path = tmp
      await ctx.store.save(input())
      const grant = ctx.broker.grantAgent({ agent: 'codex' })

      closers.push(grant.close)

      return (request: Record<string, unknown>) =>
        ask(grant.env.MEXERICA_CREDENTIAL_SOCKET, {
          key: grant.env.MEXERICA_CREDENTIAL_KEY,
          op: 'call',
          ...request,
        }) as Promise<Answer | null>
    }
    const ok = await make(publicResolve)

    assert.equal((await ok(get))?.status, 204)
    assert.deepEqual((sent[0] as { pin: unknown; url: string }).pin, {
      address: '93.184.216.34',
      family: 4,
    })
    assert.equal((sent[0] as { url: string }).url, 'https://api.exemplo.com/v1/echo')
    const bad = await make(() =>
      Promise.resolve([
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.5', family: 4 },
      ]),
    )

    assert.deepEqual(await bad(get), { ok: false, error: 'destination' })
    assert.equal(sent.length, 1)
  })

  it('serves nothing to a process once the account or the server is not the one it was granted', async () => {
    const { call, scope, store, audit } = await ready()

    for (const other of [
      'user-b@https://api.exemplo.test',
      'user-a@https://api.outro.test',
      null,
    ]) {
      scope.current = other
      assert.deepEqual(await call(get), { ok: false, error: 'credential' })
      assert.deepEqual(await call({ op: 'list' }), { ok: false, error: 'credential' })
    }
    assert.equal(dest.seen.length, 0)
    scope.current = SCOPE_A
    assert.equal((await call(get))?.ok, true)
    assert.ok(audit.some((entry) => entry.result === 'refused: credential'))
    assert.ok(store.find('BILLING_API'))
  })

  it('serves nothing to a process granted while no one was signed in', async () => {
    const ctx = setup({}, dest.target)

    ctx.dirs.path = tmp
    await ctx.store.save(input())
    ctx.scope.current = null
    const grant = ctx.broker.grantAgent({ agent: 'claude-code' })

    closers.push(grant.close)
    ctx.scope.current = SCOPE_A
    const answer = await ask(grant.env.MEXERICA_CREDENTIAL_SOCKET, {
      key: grant.env.MEXERICA_CREDENTIAL_KEY,
      op: 'call',
      ...get,
    })

    assert.deepEqual(answer, { ok: false, error: 'credential' })
  })

  it('uses a rotated value on the next call, in the same account and server', async () => {
    const { call, store } = await ready()

    await store.save(input({ value: 'rotated-fake-value-0987654321' }))
    await call(get)
    assert.equal(dest.seen.at(-1)?.headers.authorization, 'Bearer rotated-fake-value-0987654321')
  })
})
