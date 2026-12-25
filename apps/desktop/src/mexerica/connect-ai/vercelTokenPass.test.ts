import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CONNECT_AI_PROVIDERS } from './catalog.ts'
import {
  isTokenPassModel,
  VERCEL_TOKEN_PASS_DOCS_URL,
  VERCEL_TOKEN_PASS_MODELS,
} from './vercelTokenPass.ts'

test('the Token Pass list is the highlighted models, recognized with or without the card prefix', () => {
  for (const id of VERCEL_TOKEN_PASS_MODELS) {
    assert.equal(isTokenPassModel(id), true, id)
    assert.equal(isTokenPassModel(`vercel-ai-gateway/${id}`), true, id)
  }
  assert.equal(isTokenPassModel('zai/glm-5.3-fast'), false)
  assert.equal(isTokenPassModel('openrouter/zai/glm-5.3'), false)
  assert.equal(isTokenPassModel('vercel-ai-gateway/zai/glm-5.4'), false)
  assert.equal(isTokenPassModel('amazon/ergo-1.0-fast'), false)
})

test('the Vercel card saves Token Pass models first and marks its proof as scoped', () => {
  const card = CONNECT_AI_PROVIDERS.find((provider) => provider.id === 'vercel-ai-gateway')

  assert.ok(card)
  assert.deepEqual(card.models, VERCEL_TOKEN_PASS_MODELS)
  assert.equal(card.keyProofScoped, true)
  assert.equal(
    VERCEL_TOKEN_PASS_DOCS_URL,
    'https://vercel.com/docs/ai-gateway/token-pass/getting-started',
  )
})
