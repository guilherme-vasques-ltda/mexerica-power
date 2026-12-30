import { afterEach, expect, test } from 'bun:test'

import { mexericaKeptChatsEnabled } from './mexerica-kept-chats'

const KEY = 'MEXERICA_KEPT_CHATS'
const saved = process.env[KEY]

afterEach(() => {
  if (saved === undefined) delete process.env[KEY]
  else process.env[KEY] = saved
})

test('off unless the server turns it on', () => {
  delete process.env[KEY]
  expect(mexericaKeptChatsEnabled()).toBe(false)
  process.env[KEY] = ''
  expect(mexericaKeptChatsEnabled()).toBe(false)
  process.env[KEY] = 'true'
  expect(mexericaKeptChatsEnabled()).toBe(true)
})
