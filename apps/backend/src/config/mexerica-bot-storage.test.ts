import { afterEach, expect, test } from 'bun:test'

import { mexericaBotStorageConfig } from './mexerica-bot-storage'

const keys = ['MEXERICA_BOT_STORAGE', 'MEXERICA_BOT_STORAGE_DIR'] as const
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('bot storage is off and has no folder of its own unless the operator sets one', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaBotStorageConfig()).toEqual({ enabled: false, dir: '' })
})

test('the operator turns it on and points it at a folder', () => {
  process.env.MEXERICA_BOT_STORAGE = 'true'
  process.env.MEXERICA_BOT_STORAGE_DIR = '/srv/mexerica/storage'

  expect(mexericaBotStorageConfig()).toEqual({ enabled: true, dir: '/srv/mexerica/storage' })
})
