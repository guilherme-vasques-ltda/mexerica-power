import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { engineOpenRouterSources } from './openrouter-sources.ts'
import { createProfile, engineProfile, scopeOf } from './profile.ts'

import type { LocalEngine } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'
import type { EngineCards } from './card.ts'

const identity = { owner: 'u1', device: 'd1', server: 'https://api.example.test' }
const OPENROUTER = 'https://openrouter.ai/api/v1'

function memoryStore(): KeyStore & { items: Map<string, string> } {
  const items = new Map<string, string>()

  return {
    items,
    get: async (account) => items.get(account) ?? null,
    set: async (account, value) => {
      items.set(account, value)
    },
    delete: async (account) => items.delete(account),
  }
}

test('Engine profiles read their own or a borrowed OpenRouter key; managed and Vault never', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-openrouter-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const keys = memoryStore()
  const scope = scopeOf(identity)
  const profiles: LocalEngine['profiles'] = []
  const add = async (
    binding: Record<string, unknown>,
    row: Partial<LocalEngine['profiles'][number]> = {},
  ) => {
    const instanceId = createProfile(root, scope)

    await keys.set(
      engineProfile(root, scope, instanceId).account,
      JSON.stringify({ model: 'm', revision: 'r1', ...binding }),
    )
    profiles.push({
      instanceId,
      label: 'Profile',
      model: 'm',
      kind: 'card',
      card: 'openrouter',
      ready: true,
      runtimeId: `local_u1_d1_mexerica-engine_${instanceId}`,
      ...row,
    })

    return instanceId
  }
  const direct = { protocol: 'openai-chat', baseUrl: OPENROUTER, key: 'sk-direct' }
  const borrowedFrom = '0f0e0d0c-0b0a-4908-8706-050403020100'
  const own = await add(direct)
  const borrowed = await add(
    { kind: 'card', sourceInstanceId: borrowedFrom, ref: 'ref' },
    { sourceInstanceId: borrowedFrom },
  )

  await add({ ...direct, baseUrl: 'https://api.fireworks.ai/inference/v1' })
  await add({ kind: 'managed' }, { kind: 'managed', card: 'mexerica' })
  await add({ kind: 'vault', managed: false })
  await add(direct, { ready: false })
  await add({ ...direct, model: 'other' })
  await add({ ...direct, revision: 'unpublished' })
  const asked: string[] = []
  const cards: EngineCards = {
    bind: () => {
      throw new Error('unused')
    },
    resolve: (owner, binding) => {
      asked.push(`${owner}:${binding.sourceInstanceId}`)

      return {
        protocol: 'openai-chat',
        baseUrl: OPENROUTER,
        model: binding.model,
        key: () => Promise.resolve('sk-borrowed'),
      }
    },
  }
  const sources = await engineOpenRouterSources({
    state: { build: '1.0.0', profiles },
    identity: () => identity,
    revision: () => 'r1',
    root,
    keys,
    cards,
  })

  assert.deepEqual(
    sources.map((row) => [row.provider, row.instanceId]),
    [
      ['mexerica-engine', own],
      ['mexerica-engine', borrowed],
    ],
  )
  assert.deepEqual(await Promise.all(sources.map((row) => row.key())), ['sk-direct', 'sk-borrowed'])
  assert.deepEqual(asked, [`u1:${borrowedFrom}`])
  await keys.set(
    engineProfile(root, scope, own).account,
    JSON.stringify({ ...direct, model: 'm', revision: 'next' }),
  )
  assert.equal(await sources[0]?.key(), null)

  // Signed out, or another owner since: nothing.
  assert.deepEqual(
    await engineOpenRouterSources({
      state: { build: '1.0.0', profiles },
      identity: () => null,
      revision: () => 'r1',
      root,
      keys,
      cards,
    }),
    [],
  )
  let calls = 0

  assert.deepEqual(
    await engineOpenRouterSources({
      state: { build: '1.0.0', profiles },
      identity: () => (calls++ === 0 ? identity : { ...identity, owner: 'u2' }),
      revision: () => 'r1',
      root,
      keys,
      cards,
    }),
    [],
  )
})
