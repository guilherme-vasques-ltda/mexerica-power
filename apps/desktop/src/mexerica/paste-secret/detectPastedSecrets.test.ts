// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  detectPastedSecretLine,
  detectPastedSecrets,
  findDuplicateSecrets,
  isValidSecretName,
  maskSecretValue,
} from './detectPastedSecrets.ts'
import { savePastedSecretBatch } from './savePastedSecrets.ts'

import type { VaultItemSummary, VaultStatus } from '../../types/vault'

// Constructed at runtime so static secret scanners do not flag test fixtures.
const openRouterKey = ['sk', 'or', 'v1', 'a1b2c3d4'.repeat(8)].join('-')
const stripeKey = ['sk', 'live', 'aB1CD2eF3GH4iJ5KL6mN7OP8qR9S'].join('_')
const body80 = 'aB1CD2eF3GH4iJ5KL6mN7OP8qR9ST0uV1WX2yZ3AB4cD5EF6gH7IJ8kL9MN0oP1QR2sT3UV4wX5YZ6aB'
const groqKey = ['gsk', body80.slice(0, 52)].join('_')
const xaiKey = ['xai', body80].join('-')
const pplxKey = ['pplx', body80.slice(0, 48)].join('-')
const replicateKey = ['r8', body80.slice(0, 37)].join('_')
const npmKey = ['npm', body80.slice(0, 36)].join('_')
const linearKey = ['lin', 'api', body80.slice(0, 40)].join('_')
const sendGridKey = ['SG', body80.slice(0, 22), body80.slice(0, 43)].join('.')
const githubKey = ['ghp', 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zZ7'].join('_')
const m528OpenAi = ['sk', 'proj', 'Ab3dEf6hIj9kLm2nOp5qRs8tUv'].join('-')

test('detects documented T3 Code and MEP-528 key shapes', () => {
  const cases: [string, string][] = [
    [openRouterKey, 'OPENROUTER_API_KEY'],
    [stripeKey, 'STRIPE_SECRET_KEY'],
    [groqKey, 'GROQ_API_KEY'],
    [xaiKey, 'XAI_API_KEY'],
    [pplxKey, 'PERPLEXITY_API_KEY'],
    [replicateKey, 'REPLICATE_API_TOKEN'],
    [npmKey, 'NPM_TOKEN'],
    [linearKey, 'LINEAR_API_KEY'],
    [sendGridKey, 'SENDGRID_API_KEY'],
    [githubKey, 'GITHUB_TOKEN'],
    [m528OpenAi, 'OPENAI_API_KEY'],
  ]

  for (const [value, expectedName] of cases) {
    const detected = detectPastedSecretLine(value)

    assert.ok(detected, `expected ${expectedName} to be detected`)
    assert.equal(detected.name, expectedName)
    assert.equal(detected.value, value)
  }
})

test('separates mixed .env blocks, export assignments, bare keys, and plain text', () => {
  const pasted = [
    'Here are the keys:',
    `MY_ROUTER=${openRouterKey}`,
    `export BILLING_KEY="${stripeKey}" # prod`,
    groqKey,
    'Use them in staging.',
  ].join('\n')

  const result = detectPastedSecrets(pasted)

  assert.ok(result)
  assert.equal(result.secrets.length, 3)
  assert.deepEqual(
    result.secrets.map((s) => ({ name: s.name, value: s.value })),
    [
      { name: 'MY_ROUTER', value: openRouterKey },
      { name: 'BILLING_KEY', value: stripeKey },
      { name: 'GROQ_API_KEY', value: groqKey },
    ],
  )
  assert.equal(result.remainingText, 'Here are the keys:\nUse them in staging.')
})

test('ignores public env prefixes', () => {
  const prefixes = [
    'NEXT_PUBLIC_',
    'NUXT_PUBLIC_',
    'EXPO_PUBLIC_',
    'PUBLIC_',
    'VITE_',
    'REACT_APP_',
    'VUE_APP_',
    'GATSBY_',
    'STORYBOOK_',
  ]

  for (const prefix of prefixes) {
    assert.equal(detectPastedSecretLine(`${prefix}STRIPE=${stripeKey}`), null, prefix)
  }
})

test('produces no false positives on ordinary text, commits, paths, URLs, constants, or camelCase', () => {
  const samples = [
    'Please update the staging config and restart the worker.',
    '8b808e6d8c0f3b0a4a1f2e3d4c5b6a79881726354',
    '/Users/someone/Projects/MexericaPowerDesktopBuild2026/src/main.ts',
    'https://example.com/ResetPasswordTokenAb3dEf6hIj9kLm2nOp5qRs8',
    'CONSTANT_NAME_WITH_MANY_WORDS_IN_UPPER_CASE_ONLY',
    'myCamelCaseIdentifierForConfigValue',
    `https://example.com/docs?token=${m528OpenAi}`,
    `talk about ${m528OpenAi} in a sentence`,
  ]

  for (const sample of samples) {
    assert.equal(detectPastedSecrets(sample), null, sample)
  }
})

test('validates secret names and rejects secret-like names', () => {
  assert.equal(isValidSecretName('OPENAI_API_KEY'), true)
  assert.equal(isValidSecretName('a1_b2'), true)
  assert.equal(isValidSecretName('1INVALID'), false)
  assert.equal(isValidSecretName('HAS-DASH'), false)
  assert.equal(isValidSecretName(''), false)
  assert.equal(isValidSecretName('A'.repeat(65)), false)
  assert.equal(isValidSecretName(githubKey), false)
})

test('flags duplicates against the Vault and within the same batch', () => {
  const items = [
    { id: 1, name: 'EXISTING_KEY' },
    { id: 2, name: 'DUP_KEY' },
    { id: 3, name: 'DUP_KEY' },
    { id: 4, name: 'UNIQUE_KEY' },
  ]
  const duplicates = findDuplicateSecrets(items, new Set(['EXISTING_KEY']))

  assert.equal(duplicates.get(1), 'vault')
  assert.equal(duplicates.get(2), 'batch')
  assert.equal(duplicates.get(3), 'batch')
  assert.equal(duplicates.has(4), false)
})

test('masks secret values showing only the last 4 characters when long enough', () => {
  assert.equal(maskSecretValue(stripeKey), `•••• •••• ${stripeKey.slice(-4)}`)
  assert.equal(maskSecretValue('short'), '••••••••')
})

test('savePastedSecretBatch handles partial failures by separating saved and failed items', async () => {
  const status = {
    thisDeviceId: 'dev-1',
    devices: [{ id: 'dev-1', state: 'enrolled' }],
  } as unknown as VaultStatus
  const existing: VaultItemSummary[] = []
  const items = [
    { id: 1, name: 'KEY_OK', value: openRouterKey, text: `KEY_OK=${openRouterKey}` },
    { id: 2, name: 'KEY_FAIL', value: stripeKey, text: `KEY_FAIL=${stripeKey}` },
  ]
  const savedCalls: string[] = []
  const result = await savePastedSecretBatch(items, {
    vaultStatus: async () => status,
    vaultItems: async () => existing,
    vaultSet: async (name) => {
      savedCalls.push(name)
      if (name === 'KEY_FAIL') throw new Error('network error')
    },
  })

  assert.deepEqual(savedCalls, ['KEY_OK', 'KEY_FAIL'])
  assert.deepEqual(
    result.saved.map((item) => item.id),
    [1],
  )
  assert.deepEqual(
    result.failed.map((entry) => entry.item.id),
    [2],
  )
})
