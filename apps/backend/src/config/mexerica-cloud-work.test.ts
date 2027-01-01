import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaCloudWorkConfig } from './mexerica-cloud-work'

const KEYS = {
  MEXERICA_BOAT_API_KEY: 'boat_test',
  MEXERICA_CLOUD_WORK_SERVER_ID: 'server-a',
  MEXERICA_CLOUD_WORK_MICROS_PER_HOUR: '1000',
  MEXERICA_CLOUD_WORK_DAILY_MICROS: '5000',
  MEXERICA_CLOUD_WORK_FILES_DIR: '/data/cloud-work',
}
const NAMES = [...Object.keys(KEYS), 'MEXERICA_CLOUD_WORK', 'MEXERICA_CLOUD_WORK_TEAM_HOURS']
const before = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))

describe('cloud work settings', () => {
  afterEach(() => {
    for (const name of NAMES)
      if (before[name] === undefined) Reflect.deleteProperty(process.env, name)
      else process.env[name] = before[name]
  })

  test('is off, with no provider, unless the server says otherwise', () => {
    expect(mexericaCloudWorkConfig()).toEqual({ enabled: false, provider: null, files: null })
  })

  test('the provider alone starts nothing, and no team has hours', () => {
    Object.assign(process.env, KEYS)
    const { enabled, provider } = mexericaCloudWorkConfig()

    expect(enabled).toBe(false)
    expect(provider?.teamHours.size).toBe(0)
  })

  test.each(Object.keys(KEYS))('cannot be turned on without %s', (missing) => {
    Object.assign(process.env, KEYS, { MEXERICA_CLOUD_WORK: 'true' })
    Reflect.deleteProperty(process.env, missing)

    expect(() => mexericaCloudWorkConfig()).toThrow(missing.replace(/_DIR$/u, ''))
  })

  test('reads the hours of each listed team, and refuses a list it cannot read', () => {
    Object.assign(process.env, KEYS, { MEXERICA_CLOUD_WORK_TEAM_HOURS: 'a1=20, b2=5' })
    expect([...(mexericaCloudWorkConfig().provider?.teamHours ?? [])]).toEqual([
      ['a1', 20],
      ['b2', 5],
    ])
    process.env.MEXERICA_CLOUD_WORK_TEAM_HOURS = 'a1=lots'
    expect(() => mexericaCloudWorkConfig()).toThrow('team=hours')
  })
})
