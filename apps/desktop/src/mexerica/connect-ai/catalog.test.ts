import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  CONNECT_AI_PROVIDERS,
  keyProofUrl,
  providerEndpoint,
  providerModelList,
} from './catalog.ts'
import { PENDING_PI_PROVIDERS } from './piCatalog.ts'
import { VERCEL_TOKEN_PASS_MODELS } from './vercelTokenPass.ts'

const provider = (id: string) => {
  const entry = CONNECT_AI_PROVIDERS.find((row) => row.id === id)

  assert.ok(entry, id)

  return entry
}

test('Concentrate offers neither Argon nor an automatic replacement as a fallback', () => {
  const fallback = provider('concentrate').fallbackModels

  assert.ok(fallback?.length)
  assert.ok(!fallback.includes('gemini-4-argon'))
  assert.ok(!fallback.includes('gemini-4-carbon'))
})

test('every provider family in the pinned catalog is represented without duplicate aliases', () => {
  const active = CONNECT_AI_PROVIDERS.map(({ id }) => id)
  const pending = PENDING_PI_PROVIDERS.map(([id]) => id)

  assert.equal(new Set([...active, ...pending]).size, active.length + pending.length)
  const appExtras = new Set([
    'maritaca',
    'glm',
    'verboo',
    'experiential-labs',
    'impossibl',
    'concentrate',
  ])
  const separateQwenPlanVariantsCoveredByTheirEndpoint = 2

  assert.equal(
    active.filter((id) => !appExtras.has(id)).length +
      pending.length +
      separateQwenPlanVariantsCoveredByTheirEndpoint,
    43,
  )
})

test('account-specific cards accept only the published HTTPS endpoint shapes', () => {
  const azure = provider('azure')
  const bedrock = provider('amazon-bedrock')
  const workers = provider('cloudflare-workers-ai')

  assert.equal(
    providerEndpoint(azure, 'https://fixture.openai.azure.com/openai/v1/'),
    'https://fixture.openai.azure.com/openai/v1',
  )
  assert.equal(
    providerEndpoint(bedrock, 'https://bedrock-mantle.eu-central-1.api.aws/v1'),
    'https://bedrock-mantle.eu-central-1.api.aws/v1',
  )
  for (const url of [
    'https://fixture.openai.azure.com.attacker.invalid/openai/v1',
    'https://fixture.openai.azure.com/openai/v1?key=discarded',
    'https://fake@fixture.openai.azure.com/openai/v1',
    'https://fixture.openai.azure.com:443/openai/v1',
    'http://fixture.openai.azure.com/openai/v1',
  ])
    assert.equal(providerEndpoint(azure, url), undefined)
  assert.equal(
    providerEndpoint(bedrock, 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1'),
    undefined,
  )
  assert.equal(
    providerEndpoint(workers, 'https://api.cloudflare.com/client/v4/accounts/invalid/ai/v1'),
    undefined,
  )
})

test('known public catalogues use only their fixed, authenticated key checks', () => {
  assert.equal(keyProofUrl(provider('openrouter').baseUrl), 'https://openrouter.ai/api/v1/key')
  assert.equal(
    keyProofUrl(provider('opencode-go').baseUrl),
    'https://opencode.ai/console/api/v1/models',
  )
  assert.equal(keyProofUrl(provider('huggingface').baseUrl), 'https://huggingface.co/api/whoami-v2')
  assert.equal(
    keyProofUrl(provider('vercel-ai-gateway').baseUrl),
    'https://ai-gateway.vercel.sh/v1/credits',
  )
  assert.equal(keyProofUrl(provider('impossibl').baseUrl), 'https://api.impossibl.com/v1/account')
  assert.deepEqual(providerModelList(provider('impossibl').baseUrl), {
    url: 'https://api.impossibl.com/v1/models',
    format: 'impossibl',
  })
  assert.equal(
    keyProofUrl(provider('concentrate').baseUrl),
    'https://api.concentrate.ai/v1/responses/resp_key_check',
  )
  assert.deepEqual(providerModelList(provider('concentrate').baseUrl), {
    url: 'https://api.concentrate.ai/v1/models?supports.endpoint.chat=true',
    format: 'concentrate',
  })
  assert.equal(keyProofUrl('https://router.huggingface.co.example.invalid/v1'), undefined)
  assert.deepEqual(providerModelList(provider('google').baseUrl), {
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    format: 'google',
  })
})

test('the Vercel card saves Token Pass models first and marks its scoped key proof', () => {
  const vercel = provider('vercel-ai-gateway')

  assert.deepEqual(vercel.models, VERCEL_TOKEN_PASS_MODELS)
  assert.equal(vercel.keyProofScoped, true)
})
