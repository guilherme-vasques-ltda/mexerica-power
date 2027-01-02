import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, beforeEach, mock, test } from 'node:test'

const dir = mkdtempSync(path.join(tmpdir(), 'cloud-keys-'))
const file = path.join(dir, 'cloud-keys-ana.yaml')
const entries = new Map<string, string>()

mock.module('../../account-request.ts', {
  namedExports: { signedIn: async () => ({ api: 'https://api.test', userId: 'ana' }) },
})
mock.module('../../auth/token-store.ts', {
  namedExports: {
    secureStorageEnabled: () => true,
    keychainFor: () => ({
      get: async (key: string) => entries.get(key) ?? null,
      set: async (key: string, value: string) => void entries.set(key, value),
      delete: async (key: string) => void entries.delete(key),
    }),
  },
})
mock.module('../../cli-config-path.ts', {
  namedExports: { DESKTOP_CONFIG_PATH: path.join(dir, 'desktop.yaml') },
})

const { cloudKeysAuto } = await import('./auto.ts')
const { autoStore } = await import('./store.ts')
const { forgetLocalKeys } = await import('../forget-local-keys.ts')

const PROJECT = '6a58e1d3-f6f5-403d-86d7-14f990c0e145'
let device: string | undefined = 'laptop'
const auto = cloudKeysAuto(autoStore(async () => device))
const names = async () => (await auto.read('ana', PROJECT)).names
const ask = {
  cloudMachineId: '00000000-0000-4000-8000-000000000001',
  askedAt: '2027-01-01T00:00:00.000Z',
  publicKey: 'a2V5',
  projectId: PROJECT,
  projectName: 'Loja',
  taskTitle: 'Pedido',
  items: [{ id: '00000000-0000-4000-8000-000000000100', name: 'LOJA', updatedAt: '' }],
}

beforeEach(() => {
  device = 'laptop'
  entries.clear()
  rmSync(file, { force: true })
})
after(() => rmSync(dir, { recursive: true, force: true }))

test('a file another program wrote turns nothing on', async () => {
  const projects = { [PROJECT]: { names: ['LOJA'], until: '2099-01-01T00:00:00Z' } }

  for (const kept of [
    { projects },
    { kept: JSON.stringify({ projects, device }) },
    { kept: 'not json' },
  ]) {
    writeFileSync(file, JSON.stringify(kept))
    assert.equal(await auto.take('ana', ask), 'off')
  }
})

test('a file changed, or put back as it was, no longer counts', async () => {
  await auto.set('ana', PROJECT, ['LOJA'])
  assert.deepEqual(await names(), ['LOJA'])
  const before = readFileSync(file, 'utf8')

  writeFileSync(file, before.replace('LOJA', 'BANCO'))
  assert.deepEqual(await names(), [])
  writeFileSync(file, before)
  assert.equal(await auto.take('ana', ask), null)
  // Without what was released since, the hour's limit would start over.
  writeFileSync(file, before)
  assert.equal(await auto.take('ana', ask), 'off')
})

test('it ends with the device’s place in the Vault, also when the device is added again', async () => {
  await auto.set('ana', PROJECT, ['LOJA'])
  device = 'laptop-again'
  assert.deepEqual(await names(), [])
  device = undefined
  assert.deepEqual(await names(), [])
  device = 'laptop'
  assert.deepEqual(await names(), ['LOJA'])
  await forgetLocalKeys()
  assert.deepEqual(await names(), [])
  assert.equal(entries.size, 0)
})
