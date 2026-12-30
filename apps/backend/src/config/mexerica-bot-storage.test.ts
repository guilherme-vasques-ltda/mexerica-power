import { afterEach, expect, test } from 'bun:test'

import { mexericaBotStorageConfig } from './mexerica-bot-storage'

const keys = [
  'MEXERICA_BOT_STORAGE',
  'MEXERICA_BOT_STORAGE_DIR',
  'MEXERICA_BOT_STORAGE_SHARED',
  'MEXERICA_BOT_STORAGE_MAX_FILE_MB',
  'MEXERICA_BOT_STORAGE_TRASH_DAYS',
  'MEXERICA_BOT_STORAGE_CONCURRENT_UPLOADS',
  'MEXERICA_BOT_STORAGE_S3',
  'MEXERICA_BOT_STORAGE_S3_ENDPOINTS',
  'MEXERICA_BOT_STORAGE_ENCRYPTION_KEY_ID',
  'MEXERICA_BOT_STORAGE_ENCRYPTION_KEY',
  'MEXERICA_BOT_STORAGE_MANAGED',
  'MEXERICA_BOT_STORAGE_MANAGED_ENDPOINT',
  'MEXERICA_BOT_STORAGE_MANAGED_BUCKET',
  'MEXERICA_BOT_STORAGE_MANAGED_REGION',
  'MEXERICA_BOT_STORAGE_MANAGED_ACCESS_KEY_ID',
  'MEXERICA_BOT_STORAGE_MANAGED_SECRET_ACCESS_KEY',
  'MEXERICA_BOT_STORAGE_FREE_MB',
  'MEXERICA_BOT_STORAGE_ALERT_GB',
  'MEXERICA_BOT_STORAGE_DEVICE',
  'MEXERICA_PAGE_COMMENTS',
  'MEXERICA_PAGE_LIBRARY',
  'MEXERICA_BOT_DELETION',
  'MEXERICA_DRIVE_PUBLIC_LINKS',
  'MEXERICA_DRIVE_REVIEWS',
  'MEXERICA_WIKI_SUGGESTIONS',
] as const
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
const MiB = 1024 * 1024

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('bot storage is off and has no folder of its own unless the operator sets one', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaBotStorageConfig()).toEqual({
    enabled: false,
    shared: false,
    dir: '',
    maxFileBytes: 100 * MiB,
    trashDays: 30,
    concurrentUploads: 4,
    s3: false,
    device: false,
    driveManaged: false,
    driveServerDisk: false,
    pageComments: false,
    pageLibrary: false,
    botDeletion: false,
    publicLinks: false,
    reviews: false,
    wikiSuggestions: false,
    s3Endpoints: [],
    encryptionKeyId: 'v1',
    managed: null,
    freeBytes: null,
    alertBytes: null,
  })
})

test('while it is off, a bad value elsewhere never stops the server from starting', () => {
  for (const key of keys) delete process.env[key]
  process.env.MEXERICA_BOT_STORAGE_MAX_FILE_MB = 'muito'
  process.env.MEXERICA_BOT_STORAGE_TRASH_DAYS = '-1'

  expect(mexericaBotStorageConfig().enabled).toBe(false)
  process.env.MEXERICA_BOT_STORAGE = 'true'
  expect(() => mexericaBotStorageConfig()).toThrow()
})

test('the operator turns it on, points it at a folder and sets the limits', () => {
  process.env.MEXERICA_BOT_STORAGE = 'true'
  process.env.MEXERICA_BOT_STORAGE_SHARED = 'true'
  process.env.MEXERICA_BOT_STORAGE_DIR = '/srv/mexerica/storage'
  process.env.MEXERICA_BOT_STORAGE_MAX_FILE_MB = '20'
  process.env.MEXERICA_BOT_STORAGE_TRASH_DAYS = '7'
  process.env.MEXERICA_BOT_STORAGE_CONCURRENT_UPLOADS = '2'
  process.env.MEXERICA_BOT_STORAGE_S3 = 'true'
  process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = 'ab'.repeat(32)
  process.env.MEXERICA_BOT_STORAGE_S3_ENDPOINTS = 'https://minio.example.test, http://10.0.0.5:9000'
  process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY_ID = 'k2'
  process.env.MEXERICA_BOT_STORAGE_FREE_MB = '0'
  process.env.MEXERICA_BOT_STORAGE_ALERT_GB = '50'
  process.env.MEXERICA_BOT_STORAGE_DEVICE = 'true'

  expect(mexericaBotStorageConfig()).toEqual({
    enabled: true,
    shared: true,
    dir: '/srv/mexerica/storage',
    maxFileBytes: 20 * MiB,
    trashDays: 7,
    concurrentUploads: 2,
    s3: true,
    device: true,
    driveManaged: false,
    driveServerDisk: false,
    pageComments: true,
    pageLibrary: true,
    botDeletion: true,
    publicLinks: true,
    reviews: true,
    wikiSuggestions: true,
    s3Endpoints: ['https://minio.example.test', 'http://10.0.0.5:9000'],
    encryptionKeyId: 'k2',
    managed: null,
    freeBytes: 0,
    alertBytes: 50 * 1024 * MiB,
  })
})

test('deleting an archived Bot comes with the storage, and only false turns it off', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaBotStorageConfig().botDeletion).toBe(false)
  process.env.MEXERICA_BOT_STORAGE = 'true'
  expect(mexericaBotStorageConfig().botDeletion).toBe(true)
  process.env.MEXERICA_BOT_DELETION = 'false'
  expect(mexericaBotStorageConfig().botDeletion).toBe(false)
})

test('public links come with the storage, and only false turns them off', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaBotStorageConfig().publicLinks).toBe(false)
  process.env.MEXERICA_BOT_STORAGE = 'true'
  expect(mexericaBotStorageConfig().publicLinks).toBe(true)
  process.env.MEXERICA_DRIVE_PUBLIC_LINKS = 'false'
  expect(mexericaBotStorageConfig().publicLinks).toBe(false)
})

test('a bucket of their own needs the storage itself on and a key to seal the keys', () => {
  for (const key of keys) delete process.env[key]
  process.env.MEXERICA_BOT_STORAGE_S3 = 'true'
  process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = 'ab'.repeat(32)

  expect(mexericaBotStorageConfig().s3).toBe(false)
  process.env.MEXERICA_BOT_STORAGE = 'true'
  delete process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY

  expect(mexericaBotStorageConfig().s3).toBe(false)
})

test('the operator bucket needs the storage on and every part of its address and keys', () => {
  for (const key of keys) delete process.env[key]
  process.env.MEXERICA_BOT_STORAGE_MANAGED = 'true'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_ENDPOINT = 'https://example.r2.test/ignored'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_BUCKET = 'arquivos'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_ACCESS_KEY_ID = 'id'

  expect(mexericaBotStorageConfig().managed).toBeNull()
  process.env.MEXERICA_BOT_STORAGE = 'true'
  expect(mexericaBotStorageConfig().managed).toBeNull()
  process.env.MEXERICA_BOT_STORAGE_MANAGED_SECRET_ACCESS_KEY = 'segredo'
  expect(mexericaBotStorageConfig().managed).toBeNull()
  process.env.MEXERICA_BOT_STORAGE_MANAGED_REGION = 'auto'
  expect(mexericaBotStorageConfig().managed).toEqual({
    endpoint: 'https://example.r2.test',
    bucket: 'arquivos',
    region: 'auto',
    accessKeyId: 'id',
    secretAccessKey: 'segredo',
  })
})

test('the free room is only a default on a server meant for the operator bucket; a disk has no limit', () => {
  for (const key of keys) delete process.env[key]
  process.env.MEXERICA_BOT_STORAGE = 'true'

  expect(mexericaBotStorageConfig().freeBytes).toBeNull()
  process.env.MEXERICA_BOT_STORAGE_MANAGED = 'true'
  expect(mexericaBotStorageConfig().managed).toBeNull()
  expect(mexericaBotStorageConfig().freeBytes).toBe(1024 * MiB)
  process.env.MEXERICA_BOT_STORAGE_MANAGED_ENDPOINT = 'https://example.r2.test'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_BUCKET = 'arquivos'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_REGION = 'auto'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_ACCESS_KEY_ID = 'id'
  process.env.MEXERICA_BOT_STORAGE_MANAGED_SECRET_ACCESS_KEY = 'segredo'
  expect(mexericaBotStorageConfig().freeBytes).toBe(1024 * MiB)
  process.env.MEXERICA_BOT_STORAGE_FREE_MB = '5'
  expect(mexericaBotStorageConfig().freeBytes).toBe(5 * MiB)
  process.env.MEXERICA_BOT_STORAGE_MANAGED = 'false'
  expect(mexericaBotStorageConfig().freeBytes).toBe(5 * MiB)
})
