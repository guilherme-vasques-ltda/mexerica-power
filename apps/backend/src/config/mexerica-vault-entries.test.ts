import { afterEach, expect, test } from 'bun:test'

import { mexericaVaultEntriesConfig } from './mexerica-vault-entries'

const NAMES = [
  'MEXERICA_VAULT_ENTRIES',
  'MEXERICA_VAULT_FILES_DIR',
  'MEXERICA_VAULT_FILES_S3_BUCKET',
  'MEXERICA_VAULT_FILES_S3_ENDPOINT',
  'MEXERICA_VAULT_FILES_S3_REGION',
  'MEXERICA_VAULT_FILES_S3_ACCESS_KEY_ID',
  'MEXERICA_VAULT_FILES_S3_SECRET_ACCESS_KEY',
  'MEXERICA_BOT_STORAGE',
  'MEXERICA_BOT_STORAGE_DIR',
  'MEXERICA_BOT_STORAGE_MANAGED',
]
const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))

afterEach(() => {
  for (const name of NAMES)
    if (saved[name] === undefined) delete process.env[name]
    else process.env[name] = saved[name]
})

const set = (env: Record<string, string>) => {
  for (const name of NAMES) delete process.env[name]
  Object.assign(process.env, env)
}

test('documents need durable storage of the Vault’s own; none set means none offered', () => {
  set({ MEXERICA_VAULT_ENTRIES: 'true' })
  expect(mexericaVaultEntriesConfig()).toEqual({ enabled: true, files: null })
  // A relative folder is no place a server can promise to keep.
  set({ MEXERICA_VAULT_ENTRIES: 'true', MEXERICA_VAULT_FILES_DIR: 'data/vault' })
  expect(mexericaVaultEntriesConfig().files).toBeNull()
})

test('the Bots’ storage never stands in, whether it is off or turned on later', () => {
  set({ MEXERICA_VAULT_ENTRIES: 'true', MEXERICA_BOT_STORAGE: 'false' })
  expect(mexericaVaultEntriesConfig().files).toBeNull()
  set({
    MEXERICA_VAULT_ENTRIES: 'true',
    MEXERICA_BOT_STORAGE: 'true',
    MEXERICA_BOT_STORAGE_DIR: '/data/bot-storage',
    MEXERICA_BOT_STORAGE_MANAGED: 'true',
  })
  expect(mexericaVaultEntriesConfig().files).toBeNull()
  set({
    MEXERICA_VAULT_ENTRIES: 'true',
    MEXERICA_VAULT_FILES_DIR: '/data/vault-files',
    MEXERICA_BOT_STORAGE: 'true',
    MEXERICA_BOT_STORAGE_DIR: '/data/bot-storage',
  })
  expect(mexericaVaultEntriesConfig().files).toEqual({ dir: '/data/vault-files' })
})

test('a bucket needs all five settings, and wins over the folder', () => {
  const bucket = {
    MEXERICA_VAULT_FILES_S3_BUCKET: 'vault',
    MEXERICA_VAULT_FILES_S3_ENDPOINT: 'https://example.r2.cloudflarestorage.com/x',
    MEXERICA_VAULT_FILES_S3_REGION: 'auto',
    MEXERICA_VAULT_FILES_S3_ACCESS_KEY_ID: 'id',
    MEXERICA_VAULT_FILES_S3_SECRET_ACCESS_KEY: ['not', 'a', 'real', 'secret'].join('-'),
  }

  set({ MEXERICA_VAULT_ENTRIES: 'true', MEXERICA_VAULT_FILES_DIR: '/data/vault-files', ...bucket })
  expect(mexericaVaultEntriesConfig().files).toMatchObject({
    bucket: 'vault',
    endpoint: 'https://example.r2.cloudflarestorage.com',
  })
  set({ MEXERICA_VAULT_ENTRIES: 'true', MEXERICA_VAULT_FILES_S3_BUCKET: 'vault' })
  expect(mexericaVaultEntriesConfig().files).toBeNull()
  set({ MEXERICA_VAULT_FILES_DIR: '/data/vault-files' })
  expect(mexericaVaultEntriesConfig()).toEqual({ enabled: false, files: null })
})
