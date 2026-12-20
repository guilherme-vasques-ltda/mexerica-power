import { afterEach, expect, test } from 'bun:test'

import { readBatchConfig } from './mexerica-read-batch'

const keys = [
  'MEXERICA_READ_BATCH_TEST_ENABLED',
  'MEXERICA_READ_BATCH_TEST_BINARY',
  'MEXERICA_READ_BATCH_TEST_GRANT',
] as const
const before = keys.map((key) => process.env[key])
const [flag, binary, scope] = keys
const grant = [
  '64b000000000000000000062',
  '64b000000000000000000061',
  'fixture-session',
  'fixture-turn',
] as const

afterEach(() => {
  keys.forEach((key, i) => {
    const value = before[i]

    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  })
})

test('the pilot needs test mode, an explicit opt-in, a local absolute binary and an exact scope', () => {
  process.env[flag] = 'true'
  process.env[binary] = '/fixture/read-worker'
  process.env[scope] = grant.join(',')
  expect(readBatchConfig('production')).toBeUndefined()
  expect(readBatchConfig('development')).toBeUndefined()
  expect(readBatchConfig()).toBeUndefined()
  expect(readBatchConfig('test')).toEqual({
    binary: '/fixture/read-worker',
    teamId: grant[0],
    userId: grant[1],
    sessionId: grant[2],
    turnKey: grant[3],
  })
  for (const invalid of ['', grant.slice(0, 3).join(','), `${grant.join(',')},extra`]) {
    process.env[scope] = invalid
    expect(readBatchConfig('test')).toBeUndefined()
  }
  process.env[scope] = grant.join(',')
  process.env[binary] = 'fixture/read-worker'
  expect(readBatchConfig('test')).toBeUndefined()
  process.env[binary] = '/fixture/read-worker'
  process.env[flag] = 'false'
  expect(readBatchConfig('test')).toBeUndefined()
})
