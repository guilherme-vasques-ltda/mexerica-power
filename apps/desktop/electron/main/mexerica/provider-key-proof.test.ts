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

test('Concentrate AI proves a key on a lookup that names nothing, only while no key is refused', async () => {
  const baseUrl = 'https://api.concentrate.ai/v1'
  const proof = (keyed: number, anonymous: number) => {
    const asked: { url: string; key?: string }[] = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>).authorization

      asked.push({ url, key })
      assert.equal(init?.redirect, 'manual')

      return new Response('{}', { status: key ? keyed : anonymous })
    }) as unknown as typeof fetch

    return { asked, run: () => provedKeyFailure(baseUrl, 'openai-chat', 'k', fetchImpl) }
  }
  const accepted = proof(404, 401)
  const route = '/v1/responses/resp_key_check'

  assert.equal(await accepted.run(), undefined)
  assert.deepEqual(accepted.asked, [
    { url: `https://api.concentrate.ai${route}`, key: 'Bearer k' },
    { url: `https://api.concentrate.ai${route}`, key: undefined },
  ])
  assert.deepEqual(await proof(401, 401).run(), {
    failure: { reason: 'key', request: `GET ${route} → 401` },
  })
  assert.deepEqual(await proof(404, 404).run(), {
    failure: { reason: 'api', request: `GET ${route} → 404` },
  })
  assert.deepEqual(await proof(500, 401).run(), {
    failure: { reason: 'api', request: `GET ${route} → 500` },
  })
  const openrouter = answering(404)

  assert.deepEqual(
    await provedKeyFailure(
      'https://openrouter.ai/api/v1',
      'openai-chat',
      'k',
      openrouter.fetchImpl,
    ),
    { failure: { reason: 'api', request: 'GET /key → 404' } },
  )
  assert.equal(openrouter.asked.length, 1)
})

test('Vercel AI Gateway accepts a Token Pass-restricted key only when no key gets 401', async () => {
  const baseUrl = 'https://ai-gateway.vercel.sh/v1'
  const proof = (keyed: number, anonymous: number) => {
    const asked: { url: string; key?: string }[] = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>).authorization

      asked.push({ url, key })
      assert.equal(init?.redirect, 'manual')

      return new Response('{}', { status: key ? keyed : anonymous })
    }) as unknown as typeof fetch

    return { asked, run: () => provedKeyFailure(baseUrl, 'openai-chat', 'k', fetchImpl) }
  }
  const accepted = proof(403, 401)

  assert.equal(await accepted.run(), undefined)
  assert.deepEqual(accepted.asked, [
    { url: `${baseUrl}/credits`, key: 'Bearer k' },
    { url: `${baseUrl}/credits`, key: undefined },
  ])
  assert.deepEqual(await proof(403, 403).run(), {
    failure: { reason: 'api', request: 'GET /credits → 403' },
  })
  assert.equal(await proof(200, 401).run(), undefined)
  assert.deepEqual(await proof(403, 200).run(), {
    failure: { reason: 'api', request: 'GET /credits → 403' },
  })
  const invalid = proof(401, 401)

  assert.deepEqual(await invalid.run(), {
    failure: { reason: 'key', request: 'GET /credits → 401' },
  })
  assert.equal(invalid.asked.length, 1)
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
