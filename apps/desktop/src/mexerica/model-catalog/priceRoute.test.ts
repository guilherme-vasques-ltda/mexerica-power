import assert from 'node:assert/strict'
import test from 'node:test'

import { parseModelCatalog } from '../../../shared/mexerica/model-catalog.ts'

import { priceRoute, publicPrice } from './priceRoute.ts'

import type { CatalogModel } from '../../../shared/mexerica/model-catalog.ts'

const direct = { input: 5, output: 30, tiered: true as const }
const openRouter = { input: 5.5, output: 33 }
const gpt: CatalogModel = {
  id: 'openai/gpt-6-2-sol',
  provider: 'openai',
  name: 'GPT-6.2 Sol',
  isNew: false,
  retired: false,
  successors: [],
  prices: { direct, openRouter },
}
const here = { userId: 'u', deviceId: 'd', customProviders: {} }
const opencode = priceRoute({ runtimeId: 'local_u_d_opencode' }, here)
const engine = { runtimeId: 'local_u_d_mexerica-engine_engine-1' }
const price = (value: string, route: ReturnType<typeof priceRoute>, model = gpt) => {
  const { rates, variable } = publicPrice(model, { value, name: value }, route)

  return variable ? 'variable' : rates
}

test('the prefix OpenCode writes names the seller, and no price stands in for another', () => {
  assert.deepEqual(price('openai/gpt-6.2-sol', opencode), direct)
  assert.deepEqual(price('openrouter/openai/gpt-6.2-sol', opencode), openRouter)
  assert.equal(price('vercel-ai-gateway/openai/gpt-6.2-sol', opencode), undefined)
  assert.equal(price('gpt-6.2-sol', opencode), undefined)
  const only = { ...gpt, prices: { openRouter } }

  assert.equal(price('openai/gpt-6.2-sol', opencode, only), undefined)
})

test('a variable rate is OpenRouter’s alone', () => {
  const variable = { ...gpt, prices: { direct }, variablePrice: true as const }

  assert.equal(price('openrouter/openai/gpt-6.2-sol', opencode, variable), 'variable')
  assert.deepEqual(price('openai/gpt-6.2-sol', opencode, variable), direct)
})

test('a program on its maker’s account shows the maker’s price for the maker’s models only', () => {
  const codex = { runtimeId: 'local_u_d_codex' }

  assert.deepEqual(price('gpt-6.2-sol', priceRoute(codex, here)), direct)
  assert.deepEqual(
    price('gpt-6.2-sol', priceRoute({ runtimeId: 'cloud', provider: 'codex' }, null)),
    direct,
  )
  assert.equal(price('gpt-6.2-sol', priceRoute({ runtimeId: 'local_u_d' }, here)), undefined)
  assert.equal(price('gpt-6.2-sol', priceRoute({ runtimeId: 'local_u_d_cursor' }, here)), undefined)
})

test('a provider of one’s own, or a computer that cannot be read from here, shows no public price', () => {
  const codex = { runtimeId: 'local_u_d_codex' }
  const saved = { baseUrl: 'https://gateway.example', models: [] }
  const custom = { ...here, customProviders: { codex: saved } } as Parameters<typeof priceRoute>[1]

  assert.equal(priceRoute(codex, custom), undefined)
  assert.equal(priceRoute(codex, null), undefined)
  assert.equal(priceRoute({ runtimeId: 'local_u_other_codex' }, here), undefined)
  assert.equal(priceRoute(engine, here), undefined)
  assert.equal(priceRoute({}, here), undefined)
})

test('the built-in AI pays the card it is connected with', () => {
  assert.deepEqual(price('openai/gpt-6.2-sol', priceRoute(engine, here, 'openrouter')), openRouter)
  assert.deepEqual(price('gpt-6.2-sol', priceRoute(engine, here, 'openai')), direct)
  for (const card of ['zai', 'vercel-ai-gateway', 'mexerica', 'other'] as const)
    assert.equal(priceRoute(engine, here, card), undefined)
})

test('an older server’s single price is not shown: it does not say whose it is', () => {
  const [old] = parseModelCatalog({
    catalog: { models: [{ ...gpt, prices: undefined, price: { input: 4, output: 20 } }] },
  })

  assert.ok(old)
  assert.equal(price('openai/gpt-6.2-sol', opencode, old), undefined)
  assert.equal(price('openrouter/openai/gpt-6.2-sol', opencode, old), undefined)
})
