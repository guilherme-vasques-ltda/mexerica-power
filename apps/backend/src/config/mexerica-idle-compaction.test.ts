import { afterEach, expect, test } from 'bun:test'

import { mexericaIdleWarmCompactionEnabled } from './mexerica-idle-compaction'

const KEY = 'MEXERICA_IDLE_WARM_COMPACTION'
const saved = process.env[KEY]

afterEach(() => {
  if (saved === undefined) delete process.env[KEY]
  else process.env[KEY] = saved
})

test('on when the key is missing or empty', () => {
  delete process.env[KEY]
  expect(mexericaIdleWarmCompactionEnabled()).toBe(true)
  process.env[KEY] = ''
  expect(mexericaIdleWarmCompactionEnabled()).toBe(true)
})

test('false turns it off', () => {
  process.env[KEY] = 'false'
  expect(mexericaIdleWarmCompactionEnabled()).toBe(false)
})
