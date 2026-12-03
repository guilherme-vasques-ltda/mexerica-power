import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { MARITACA_BASE_URL, MARITACA_MODELS } from '../../../src/mexerica/maritaca.ts'
import { applyOpenCodeProvider } from '../local-runtime/custom-provider-opencode.ts'
import {
  checkCustomProvider,
  customProviderLaunch,
  readCustomProviders,
  saveCustomProvider,
} from '../local-runtime/custom-provider.ts'

import type { KeyStore } from '../local-runtime/custom-provider.ts'

test('Maritaca uses the OpenCode adapter, with its credential kept out of saved settings', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'maritaca-fixture-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const home = path.join(dir, 'opencode-home')
  const preset = { baseUrl: MARITACA_BASE_URL, models: [...MARITACA_MODELS] }
  const fixture = 'maritaca-fixture'
  let stored: string | null = null
  const store: KeyStore = {
    get: async () => stored,
    set: async (_, value) => {
      stored = value
    },
    delete: async () => {
      stored = null
    },
  }
  let reply: Response | Error = Response.json({ data: [{ id: 'S5' }, { id: 'S5-br-sp' }] })
  const fetchModels = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string | URL | Request, _request?: RequestInit) => {
      if (reply instanceof Error) throw reply

      return reply
    },
  )

  await assert.rejects(checkCustomProvider(store, dir, 'opencode', preset), /Enter the API key/u)
  await assert.rejects(saveCustomProvider(store, dir, 'opencode', preset), /Enter the API key/u)
  assert.equal(fetchModels.mock.callCount(), 0)

  await saveCustomProvider(store, dir, 'opencode', { ...preset, apiKey: fixture })
  assert.equal(fetchModels.mock.callCount(), 0)
  assert.deepEqual(readCustomProviders(dir), { opencode: preset })
  assert.doesNotMatch(readFileSync(path.join(dir, 'custom-providers.json'), 'utf8'), /fixture/u)
  applyOpenCodeProvider(dir, home)
  const config = readFileSync(path.join(home, '.config', 'opencode', 'opencode.json'), 'utf8')

  assert.doesNotMatch(config, /fixture/u)
  assert.equal(JSON.parse(config).model, 'nuphos-custom/S5')
  assert.deepEqual(JSON.parse(config).provider['nuphos-custom'].options, {
    baseURL: MARITACA_BASE_URL,
    apiKey: '{env:NUPHOS_OPENCODE_PROVIDER_KEY}',
  })
  assert.deepEqual(await customProviderLaunch(store, 'opencode', home), {
    models: ['nuphos-custom/S5', 'nuphos-custom/S5-br-sp'],
    env: { NUPHOS_OPENCODE_PROVIDER_KEY: fixture },
  })

  const success = await checkCustomProvider(store, dir, 'opencode', preset)
  assert.ok('models' in success)
  assert.deepEqual(success.models, { answered: 2, total: 2 })
  const [url, request] = fetchModels.mock.calls[0].arguments

  assert.equal(url, 'https://chat.maritaca.ai/api/models')
  assert.ok(request)
  assert.equal(request.method, 'GET')
  assert.deepEqual(request.headers, { authorization: `Bearer ${fixture}` })

  for (const [status, reason, label] of [
    [401, 'key', 'Unauthorized'],
    [404, 'api', 'Not Found'],
  ] as const) {
    reply = new Response(fixture, { status, statusText: fixture })
    const result = await checkCustomProvider(store, dir, 'opencode', preset)

    assert.ok('failure' in result)
    assert.deepEqual(result.failure, { reason, request: `GET /models → ${status} ${label}` })
    assert.doesNotMatch(JSON.stringify(result), /fixture/u)
  }

  reply = new Error(fixture)
  assert.deepEqual(await checkCustomProvider(store, dir, 'opencode', preset), {
    host: 'chat.maritaca.ai',
    reached: false,
  })
  stored = null
  await assert.rejects(customProviderLaunch(store, 'opencode', home), /key is missing/u)
})
