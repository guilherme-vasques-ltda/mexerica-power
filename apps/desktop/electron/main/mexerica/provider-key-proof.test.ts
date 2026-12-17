import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  CONNECT_AI_PROVIDERS,
  chosenModels,
  connectAiProviderFor,
} from '../../../src/mexerica/connect-ai/catalog.ts'

import { provedKeyFailure } from './provider-key-proof.ts'

const answering = (status: number) => {
  const asked: { url: string; init?: RequestInit }[] = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    asked.push({ url, init })

    return new Response('{}', { status })
  }) as unknown as typeof fetch

  return { asked, fetchImpl }
}

test('OpenRouter, whose model list answers anyone, proves the key on /key', async () => {
  const refused = answering(401)

  assert.deepEqual(
    await provedKeyFailure('https://openrouter.ai/api/v1', 'openai-chat', 'k', refused.fetchImpl),
    { failure: { reason: 'key', request: 'GET /key → 401' } },
  )
  assert.equal(refused.asked[0].url, 'https://openrouter.ai/api/v1/key')
  assert.equal((refused.asked[0].init?.headers as Record<string, string>).authorization, 'Bearer k')
  assert.equal(refused.asked[0].init?.redirect, 'manual')
  assert.equal(
    await provedKeyFailure(
      'https://openrouter.ai/api/v1/',
      'openai-chat',
      'k',
      answering(200).fetchImpl,
    ),
    undefined,
  )
  assert.deepEqual(
    await provedKeyFailure(
      'https://openrouter.ai/api/v1',
      'openai-chat',
      'k',
      answering(500).fetchImpl,
    ),
    { failure: { reason: 'api', request: 'GET /key → 500' } },
  )
  const down = (async () => {
    throw new Error('offline')
  }) as unknown as typeof fetch

  assert.deepEqual(
    await provedKeyFailure('https://openrouter.ai/api/v1', 'openai-chat', 'k', down),
    {},
  )
})

test('the other cards prove the key with their model list, which refuses a wrong one', async () => {
  for (const provider of CONNECT_AI_PROVIDERS.filter((item) => !item.keyProof)) {
    const quiet = answering(200)

    assert.equal(
      await provedKeyFailure(provider.baseUrl, provider.protocol, 'k', quiet.fetchImpl),
      undefined,
    )
    assert.equal(quiet.asked.length, 0)
  }
})

test('every card points at an HTTPS API of its own, and only the address it names', () => {
  assert.deepEqual(
    CONNECT_AI_PROVIDERS.slice(0, 5).map((provider) => provider.id),
    ['maritaca', 'fireworks', 'kimi', 'glm', 'openrouter'],
  )
  assert.equal(new Set(CONNECT_AI_PROVIDERS.map(({ id }) => id)).size, CONNECT_AI_PROVIDERS.length)
  assert.equal(
    new Set(CONNECT_AI_PROVIDERS.map(({ baseUrl }) => baseUrl)).size,
    CONNECT_AI_PROVIDERS.length,
  )
  for (const provider of CONNECT_AI_PROVIDERS) {
    const url = new URL(provider.baseUrl)

    assert.equal(url.protocol, 'https:')
    assert.ok(!provider.baseUrl.endsWith('/'))
    assert.equal(connectAiProviderFor(`${provider.baseUrl}/`)?.id, provider.id)
    if (provider.keysUrl) assert.equal(new URL(provider.keysUrl).protocol, 'https:')
  }
  assert.equal(connectAiProviderFor('https://openrouter.ai.example/api/v1'), undefined)
})

test('the models saved are the preferred ones listed, else what is listed, else ours', () => {
  assert.deepEqual(chosenModels(['S5', 'S5-br-sp'], ['S5', 'other']), ['S5'])
  assert.deepEqual(chosenModels(['S5'], ['other']), ['other'])
  assert.deepEqual(chosenModels(['S5'], undefined), ['S5'])
  assert.deepEqual(chosenModels([], []), [])
})
