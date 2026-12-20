import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bindConnection } from './catalog-profile.ts'
import { providerChecks, verifiedCard } from './provider-checks.ts'

import type { EngineHost } from './host.ts'

const profile = {
  instanceId: 'test',
  label: 'Test',
  model: 'example',
  card: 'other',
  kind: 'card',
} as const
const signal = new AbortController().signal
const signIn = ['sk', 'ant', 'oat01', 'example'].join('-')

for (const type of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${type} refuses sign-in credentials before verification and storage`, async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      const headers = new Headers(init.headers)

      return headers.has('authorization') || headers.has('x-api-key')
        ? Response.json({ data: [{ id: profile.model }] })
        : new Response(null, { status: 401 })
    })
    const connect = t.mock.fn()
    const host = { connect } as unknown as EngineHost
    const baseUrl = 'https://example.com/v1'
    const value = { baseUrl, type, models: [profile.model], apiKey: signIn }

    for (const apiKey of [signIn, ` ${signIn} `]) {
      for (const action of ['list', 'key'] as const) {
        const result = await providerChecks(action, { protocol: type, baseUrl, apiKey }, signal)

        assert.deepEqual(result, { status: 'key' })
      }
      const input = { ...value, apiKey }

      await assert.rejects(verifiedCard({ ...profile, value: input }, signal))
      assert.throws(() => bindConnection(host, profile, input))
    }
    assert.equal(fetch.mock.callCount(), 0)
    assert.equal(connect.mock.callCount(), 0)

    const ordinary = { ...value, apiKey: 'synthetic-provider-check' }

    assert.equal(await verifiedCard({ ...profile, value: ordinary }, signal), profile.model)
    await bindConnection(host, profile, ordinary)
    assert.equal(fetch.mock.callCount(), 2)
    assert.equal(connect.mock.callCount(), 1)
  })
}
