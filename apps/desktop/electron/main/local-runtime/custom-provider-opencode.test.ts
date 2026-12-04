import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { applyOpenCodeProvider, opencodeProviderConfig } from './custom-provider-opencode.ts'
import {
  checkCustomProvider,
  customProviderLaunch,
  parseCustomProvider,
  providerAccount,
  readCustomProviders,
  saveCustomProvider,
} from './custom-provider.ts'

import type { KeyStore } from './custom-provider.ts'

function memoryStore(): KeyStore & { items: Map<string, string> } {
  const items = new Map<string, string>()

  return {
    items,
    get: async (account) => items.get(account) ?? null,
    set: async (account, token) => {
      items.set(account, token)
    },
    delete: async (account) => {
      items.delete(account)
    },
  }
}

function tempRoot(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(path.join(tmpdir(), 'custom-provider-opencode-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))

  return root
}

const gateway = { baseUrl: 'https://gw.example.com/v1', models: ['glm-4.6', 'kimi-k2'] }
const azure = {
  baseUrl: 'https://acme-openai.openai.azure.com',
  models: ['gpt-4o-prod'],
  type: 'azure',
}

test('every runtime keeps a key of its own; this computer’s own agent keeps the item it had', () => {
  assert.equal(providerAccount('/data/users/u1', 'opencode'), 'u1:opencode')
  assert.equal(providerAccount('/data/instances/i1/users/u1', 'opencode'), 'u1:opencode:i1')
  assert.equal(providerAccount('/data/instances/i1/users/u1', 'claude-code'), 'u1:claude-code:i1')
  assert.equal(providerAccount('/data/users/u1', 'codex'), 'u1:codex')
})

test('Azure takes only a resource name, and OpenCode needs at least one model', () => {
  assert.deepEqual(parseCustomProvider(azure, 'opencode'), azure)
  assert.throws(
    () =>
      parseCustomProvider(
        { ...azure, baseUrl: 'https://acme-openai.openai.azure.com.evil.example' },
        'opencode',
      ),
    /resource name/u,
  )
  assert.throws(
    () => parseCustomProvider({ ...azure, models: [] }, 'opencode'),
    /at least one deployment name/u,
  )
  assert.throws(
    () => parseCustomProvider({ ...gateway, models: [' '] }, 'opencode'),
    /at least one model ID/u,
  )
  // Azure serves OpenAI's API, which Claude Code doesn't speak.
  assert.equal(parseCustomProvider(azure, 'claude-code').type, undefined)
})

test('two OpenCode runtimes keep separate providers and keys without handing either key to the CLI', async (t) => {
  const root = tempRoot(t)
  const store = memoryStore()
  const own = path.join(root, 'users', 'u1')
  const added = path.join(root, 'instances', 'i1', 'users', 'u1')

  await assert.rejects(
    saveCustomProvider(store, own, 'opencode', { ...gateway, apiKey: 'sk-own' }),
    /choose OpenAI/u,
  )
  await assert.rejects(
    saveCustomProvider(store, added, 'opencode', { ...azure, apiKey: 'az-added' }),
    /choose OpenAI/u,
  )
  await saveCustomProvider(store, own, 'opencode', {
    ...gateway,
    name: 'Own',
    type: 'openai-chat',
    apiKey: 'sk-own',
  })
  await saveCustomProvider(store, added, 'opencode', {
    ...gateway,
    name: 'Added',
    type: 'anthropic-messages',
    apiKey: 'sk-added',
  })

  const accounts = ['u1:opencode', 'u1:opencode:i1'].map(
    (id) => `compatible-v1.${Buffer.from(id).toString('base64url')}`,
  )

  assert.deepEqual([...store.items.keys()], accounts)
  assert.deepEqual(await customProviderLaunch(store, 'opencode', path.join(own, 'opencode-home')), {
    models: ['nuphos-custom/glm-4.6', 'nuphos-custom/kimi-k2'],
    env: {},
  })
  assert.deepEqual(
    await customProviderLaunch(store, 'opencode', path.join(added, 'opencode-home')),
    { models: ['nuphos-custom/glm-4.6', 'nuphos-custom/kimi-k2'], env: {} },
  )

  await saveCustomProvider(store, added, 'opencode', null)
  assert.deepEqual([...store.items.keys()], accounts.slice(0, 1))
  assert.equal(readCustomProviders(added).opencode, undefined)
})

test('a gateway on this computer needs no key; one elsewhere does', async (t) => {
  const store = memoryStore()
  const dir = path.join(tempRoot(t), 'users', 'u1')
  const local = { baseUrl: 'http://127.0.0.1:4000/v1', models: ['llama3'] }

  await assert.rejects(saveCustomProvider(store, dir, 'opencode', gateway), /API key/u)
  await saveCustomProvider(store, dir, 'opencode', local)
  assert.deepEqual(await customProviderLaunch(store, 'opencode', path.join(dir, 'opencode-home')), {
    models: ['nuphos-custom/llama3'],
    env: {},
  })
})

test('a legacy authenticated OpenCode setting cannot be launched or tested, even if its key still exists', async (t) => {
  const dir = path.join(tempRoot(t), 'users', 'u1')
  const store = memoryStore()
  const home = path.join(dir, 'opencode-home')
  const oldAccount = providerAccount(dir, 'opencode')

  await store.set(oldAccount, 'synthetic-legacy-key')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'custom-providers.json'), JSON.stringify({ opencode: gateway }))
  await assert.rejects(customProviderLaunch(store, 'opencode', home), /choose OpenAI/u)
  await assert.rejects(checkCustomProvider(store, dir, 'opencode', gateway), /choose OpenAI/u)
  await assert.rejects(
    saveCustomProvider(
      {
        ...store,
        set: async () => {
          throw new Error('fixture: locked')
        },
      },
      dir,
      'opencode',
      {
        ...gateway,
        type: 'openai-chat',
        name: 'Replacement',
        apiKey: 'synthetic-replacement-key',
      },
    ),
    /no secure credential store/u,
  )
  assert.equal(await store.get(oldAccount), 'synthetic-legacy-key')
  assert.deepEqual(readCustomProviders(dir).opencode, gateway)
})

test('opencode.json only names a keyless local gateway and leaves compatible keys out of the file', (t) => {
  const dir = path.join(tempRoot(t), 'users', 'u1')
  const home = path.join(dir, 'opencode-home')
  const file = path.join(home, '.config', 'opencode', 'opencode.json')
  const read = () => JSON.parse(readFileSync(file, 'utf8'))

  // Nothing saved and no file: nothing is written.
  applyOpenCodeProvider(dir, home)
  assert.throws(() => readFileSync(file))

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(
    file,
    JSON.stringify({ theme: 'dark', provider: { mine: { options: {} } }, model: 'mine/x' }),
  )
  mkdirSync(dir, { recursive: true })
  const local = { ...gateway, baseUrl: 'http://localhost:4000/v1' }

  writeFileSync(path.join(dir, 'custom-providers.json'), JSON.stringify({ opencode: local }))
  applyOpenCodeProvider(dir, home)
  assert.deepEqual(read(), {
    theme: 'dark',
    provider: {
      mine: { options: {} },
      'nuphos-custom': {
        npm: '@ai-sdk/openai-compatible',
        name: 'Custom provider',
        options: { baseURL: local.baseUrl },
        models: { 'glm-4.6': { name: 'glm-4.6' }, 'kimi-k2': { name: 'kimi-k2' } },
      },
    },
    model: 'nuphos-custom/glm-4.6',
  })

  writeFileSync(path.join(dir, 'custom-providers.json'), JSON.stringify({ opencode: azure }))
  applyOpenCodeProvider(dir, home)
  assert.equal(read().provider.azure, undefined)
  assert.equal(read().provider['nuphos-custom'], undefined)
  assert.equal(read().model, undefined)

  // Removed: the user's own entries stay, ours go.
  writeFileSync(path.join(dir, 'custom-providers.json'), '{}')
  applyOpenCodeProvider(dir, home)
  assert.deepEqual(read(), { theme: 'dark', provider: { mine: { options: {} } } })
})

test('an Azure entry of the user’s own is left alone even with a disabled legacy Desktop Azure setting', () => {
  const config = { provider: { azure: { options: { apiKey: '{env:MY_KEY}' } } }, model: 'azure/x' }

  assert.deepEqual(opencodeProviderConfig(config, undefined), config)
  assert.deepEqual(opencodeProviderConfig(config, parseCustomProvider(azure, 'opencode')), config)
})

test('a model picked in OpenCode stays while the provider has it', () => {
  const pick = (model: string) =>
    opencodeProviderConfig({ model }, { ...gateway, name: 'Own', type: 'openai-chat' }).model

  assert.equal(pick('nuphos-custom/kimi-k2'), 'nuphos-custom/kimi-k2')
  assert.equal(pick('nuphos-custom/gone'), 'nuphos-custom/glm-4.6')
  assert.equal(pick('mine/x'), 'nuphos-custom/glm-4.6')
})
