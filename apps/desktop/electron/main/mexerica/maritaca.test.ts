import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  const items = new Map<string, string>()
  const store: KeyStore = {
    get: async (account) => items.get(account) ?? null,
    set: async (account, value) => {
      items.set(account, value)
    },
    delete: async (account) => {
      items.delete(account)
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

  const savedFile = path.join(dir, 'custom-providers.json')
  writeFileSync(savedFile, JSON.stringify({ opencode: preset }))
  items.set(`${path.basename(dir)}:opencode`, fixture)
  await assert.rejects(checkCustomProvider(store, dir, 'opencode', preset), /Enter the API key/u)
  await assert.rejects(customProviderLaunch(store, 'opencode', home), /key is missing/u)
  assert.equal(fetchModels.mock.callCount(), 0)

  await saveCustomProvider(store, dir, 'opencode', { ...preset, apiKey: fixture })
  assert.equal(fetchModels.mock.callCount(), 0)
  assert.equal(items.has(`${path.basename(dir)}:opencode`), false)
  assert.deepEqual(readCustomProviders(dir), { opencode: preset })
  assert.doesNotMatch(readFileSync(savedFile, 'utf8'), /fixture/u)
  applyOpenCodeProvider(dir, home)
  const configFile = path.join(home, '.config', 'opencode', 'opencode.json')
  const config = readFileSync(configFile, 'utf8')
  const run = { cliPath: 'opencode', env: {} }

  assert.doesNotMatch(config, /fixture/u)
  assert.equal(JSON.parse(config).model, 'nuphos-custom/S5')
  assert.deepEqual(JSON.parse(config).provider['nuphos-custom'].options, {
    baseURL: MARITACA_BASE_URL,
    apiKey: '{env:NUPHOS_OPENCODE_PROVIDER_KEY}',
  })
  assert.deepEqual(await customProviderLaunch(store, 'opencode', home, run), {
    models: ['nuphos-custom/S5', 'nuphos-custom/S5-br-sp'],
    env: { NUPHOS_OPENCODE_PROVIDER_KEY: fixture },
  })

  for (const baseUrl of ['https://other.example.com/api', `${MARITACA_BASE_URL}/other`]) {
    const changed = { ...preset, baseUrl }
    await assert.rejects(checkCustomProvider(store, dir, 'opencode', changed), /Enter the API key/u)
    await assert.rejects(saveCustomProvider(store, dir, 'opencode', changed), /Enter the API key/u)
    assert.deepEqual(readCustomProviders(dir).opencode, preset)
    writeFileSync(savedFile, JSON.stringify({ opencode: changed }))
    await assert.rejects(customProviderLaunch(store, 'opencode', home, run), /key is missing/u)
    writeFileSync(savedFile, JSON.stringify({ opencode: preset }))
  }
  assert.equal(fetchModels.mock.callCount(), 0)
  writeFileSync(configFile, config.replace(MARITACA_BASE_URL, 'https://other.example.com/api'))
  await assert.rejects(customProviderLaunch(store, 'opencode', home, run), /provider changed/u)
  writeFileSync(configFile, config)

  const success = await checkCustomProvider(store, dir, 'opencode', preset)
  assert.ok('models' in success)
  assert.deepEqual(success.models, { answered: 2, total: 2 })
  const [url, request] = fetchModels.mock.calls[0].arguments

  assert.equal(url, 'https://chat.maritaca.ai/api/models')
  assert.ok(request)
  assert.equal(request.method, 'GET')
  assert.equal(request.redirect, 'manual')
  assert.deepEqual(request.headers, { authorization: `Bearer ${fixture}` })

  for (const [status, reason, label] of [
    [302, 'api', 'Found'],
    [401, 'key', 'Unauthorized'],
    [404, 'api', 'Not Found'],
  ] as const) {
    reply = new Response(fixture, {
      status,
      statusText: fixture,
      headers: { location: 'https://other.example.com/api/models' },
    })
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
  await saveCustomProvider(store, dir, 'opencode', {
    ...preset,
    baseUrl: 'https://other.example.com/api',
    apiKey: 'new-provider-fixture',
  })
  await assert.rejects(customProviderLaunch(store, 'opencode', home, run), /provider changed/u)
  applyOpenCodeProvider(dir, home)
  assert.deepEqual((await customProviderLaunch(store, 'opencode', home, run))?.env, {
    NUPHOS_OPENCODE_PROVIDER_KEY: 'new-provider-fixture',
  })
  items.clear()
  await assert.rejects(customProviderLaunch(store, 'opencode', home), /key is missing/u)
})
