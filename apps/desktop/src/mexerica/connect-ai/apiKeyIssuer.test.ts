import assert from 'node:assert/strict'
import { test } from 'node:test'

import { detectIssuer, keyIssuerConflict } from './apiKeyIssuer.ts'
import { CONNECT_AI_PROVIDERS } from './catalog.ts'

const body = 'SYNTHETICfixture0123456789abcdef'
const SAMPLES = {
  anthropic: `sk-ant-api03-${body}`,
  openrouter: `sk-or-v1-${body}`,
  google: `AIza${body}`,
  groq: `gsk_${body}`,
  xai: `xai-${body}`,
  huggingface: `hf_${body}`,
  openai: `sk-proj-${body}`,
} as const
const OPEN = new Set([
  'openrouter',
  'vercel-ai-gateway',
  'impossibl',
  'concentrate',
  'opencode',
  'opencode-go',
  'verboo',
  'huggingface',
])

test('each known prefix names its issuer', () => {
  for (const [issuer, key] of Object.entries(SAMPLES)) assert.equal(detectIssuer(key), issuer)
  assert.equal(detectIssuer(`sk-svcacct-${body}`), 'openai')
  assert.equal(detectIssuer(`sk-admin-${body}`), 'openai')
})

test('every issuer is a provider the app offers', () => {
  const offered = new Set(CONNECT_AI_PROVIDERS.map((provider) => provider.id))

  for (const issuer of Object.keys(SAMPLES)) assert.ok(offered.has(issuer as never), issuer)
})

test('a bare sk- key or an unknown format has no issuer', () => {
  for (const key of [
    `sk-${body}`,
    `sk-${'a'.repeat(48)}`,
    'fw_fixture',
    'plain-unknown-format',
    '',
    '   ',
    'sk-ant',
    'AIz',
  ])
    assert.equal(detectIssuer(key), null, key)
})

test('spaces and line breaks around the key are ignored', () => {
  assert.equal(detectIssuer(`  \n${SAMPLES.anthropic}\r\n\t `), 'anthropic')
  assert.deepEqual(keyIssuerConflict('openai', `\n ${SAMPLES.anthropic} \n`), {
    issuer: 'anthropic',
  })
})

test('prefixes are matched exactly as issued, so a changed case is unknown', () => {
  assert.equal(detectIssuer(`SK-ANT-${body}`), null)
  assert.equal(detectIssuer(`aiza${body}`), null)
  assert.equal(detectIssuer(`GSK_${body}`), null)
  assert.equal(keyIssuerConflict('openai', `SK-ANT-${body}`), null)
})

test('every pair of a known key in another blocking provider conflicts', () => {
  for (const [issuer, key] of Object.entries(SAMPLES))
    for (const provider of CONNECT_AI_PROVIDERS) {
      const expected = OPEN.has(provider.id) || provider.id === issuer ? null : { issuer }

      assert.deepEqual(keyIssuerConflict(provider.id, key), expected, `${issuer} in ${provider.id}`)
    }
})

test('a key for its own provider never conflicts', () => {
  for (const [issuer, key] of Object.entries(SAMPLES))
    assert.equal(keyIssuerConflict(issuer, key), null)
  assert.equal(keyIssuerConflict('openai', `sk-svcacct-${body}`), null)
})

test('gateways and the compatible card take any key', () => {
  for (const provider of [...OPEN, 'other'])
    for (const key of Object.values(SAMPLES)) assert.equal(keyIssuerConflict(provider, key), null)
})

test('an unknown key or an unknown provider never conflicts', () => {
  assert.equal(keyIssuerConflict('anthropic', `sk-${body}`), null)
  assert.equal(keyIssuerConflict('deepseek', 'plain-unknown-format'), null)
  assert.equal(keyIssuerConflict('not-a-provider', SAMPLES.anthropic), null)
  assert.equal(keyIssuerConflict('anthropic', ''), null)
})

test('a conflict carries the issuer only, never the key', () => {
  const marker = 'sk-ant-SYNTHETIC-MARKER-123'
  const conflict = keyIssuerConflict('openai', marker)

  assert.deepEqual(conflict, { issuer: 'anthropic' })
  assert.doesNotMatch(JSON.stringify(conflict), /SYNTHETIC-MARKER/u)
})
