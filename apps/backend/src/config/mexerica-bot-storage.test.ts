import { afterEach, expect, test } from 'bun:test'

import { mexericaBotStorageConfig } from './mexerica-bot-storage'

const keys = [
  'MEXERICA_BOT_STORAGE',
  'MEXERICA_BOT_STORAGE_DIR',
  'MEXERICA_BOT_STORAGE_SHARED',
  'MEXERICA_BOT_STORAGE_MAX_FILE_MB',
  'MEXERICA_BOT_STORAGE_TRASH_DAYS',
  'MEXERICA_BOT_STORAGE_CONCURRENT_UPLOADS',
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

  expect(mexericaBotStorageConfig()).toEqual({
    enabled: true,
    shared: true,
    dir: '/srv/mexerica/storage',
    maxFileBytes: 20 * MiB,
    trashDays: 7,
    concurrentUploads: 2,
  })
})
