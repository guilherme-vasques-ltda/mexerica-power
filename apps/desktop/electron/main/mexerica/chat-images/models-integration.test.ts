import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'
import { providerChecks } from '../engine/provider-checks.ts'

import { discoverChatImageModels } from './models.ts'

const endpoint = 'https://api.openai.com/v1'
const key = 'synthetic-discovery-key'

test('the shared OpenAI discovery offers a saved key models beyond the first 50', async (t) => {
  const [flare, sunburst] = CHAT_IMAGE_MODELS
  const rows = Array.from({ length: 95 }, (_, i) => ({ id: `fixture-model-${i + 1}` }))

  rows[48] = { id: sunburst }
  rows[57] = { id: flare }
  const requested = t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => {
    assert.equal(url, `${endpoint}/models`)
    assert.equal(init?.method ?? 'GET', 'GET')
    assert.equal(init?.body, undefined)
    assert.equal(init?.redirect, 'manual')
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${key}`)

    return Promise.resolve(Response.json({ data: rows }))
  })
  const signal = new AbortController().signal
  const answer = await discoverChatImageModels(
    (input, scope) => providerChecks('discover', input, scope),
    endpoint,
    key,
    signal,
  )

  assert.deepEqual(answer, { models: [flare, sunburst], availability: 'complete' })
  assert.equal(requested.mock.callCount(), 1)
})

test('the shared OpenAI discovery does not follow redirects or try without the key', async (t) => {
  const requested = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(Response.redirect('https://fixture.invalid/other', 302)),
  )
  const outcome = await discoverChatImageModels(
    (input, signal) => providerChecks('discover', input, signal),
    endpoint,
    key,
    new AbortController().signal,
  )

  assert.deepEqual(outcome, { models: [], availability: 'unknown' })
  assert.equal(requested.mock.callCount(), 1)
})
