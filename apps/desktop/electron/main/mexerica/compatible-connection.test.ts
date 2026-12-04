// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compatibleCredentials } from './compatible-connection.ts'

import type { StoredCustomProvider } from './compatible-connection.ts'

test('an uncommitted change keeps the previously committed credential and does not unlock the new destination', async () => {
  let stored: string | null = null
  let saved: StoredCustomProvider | undefined
  const keys = compatibleCredentials(
    {
      get: async () => stored,
      set: async (_account, value) => {
        stored = value
      },
      delete: async () => {
        stored = null
      },
    },
    'synthetic-scope',
    () => saved,
  )
  const old = {
    type: 'openai-chat',
    baseUrl: 'https://old.example/v1',
    models: ['a'],
    name: 'Old',
  } as const
  const next = { ...old, baseUrl: 'https://next.example/v1', models: ['b'] }
  const current = { ...old, models: [...old.models] }

  await keys.save(current, 'fixture-old-key', (metadata) => {
    saved = metadata
  })
  await assert.rejects(
    keys.save(next, 'fixture-next-key', () => {
      throw new Error('fixture write refused')
    }),
    /write refused/u,
  )
  assert.equal(await keys.read(current), 'fixture-old-key')
  assert.equal(await keys.read(next), null)
  await keys.save(next, 'fixture-next-key', (metadata) => {
    saved = metadata
  })
  assert.equal(await keys.read(current), null)
  assert.equal(await keys.read(next), 'fixture-next-key')
  assert.doesNotMatch(String(stored), /fixture-old-key/u)
})
