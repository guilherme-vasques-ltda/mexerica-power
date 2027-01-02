import { afterEach, expect, test } from 'bun:test'

import { mexericaUsageImageConfig } from './mexerica-usage-image'

const KEYS = ['MEXERICA_USAGE_IMAGE', 'MEXERICA_USAGE_IMAGE_TEAMS']
const saved = KEYS.map((key) => process.env[key])

afterEach(() => {
  for (const [index, key] of KEYS.entries()) {
    if (saved[index] === undefined) delete process.env[key]
    else process.env[key] = saved[index]
  }
})

test('the usage image is on for every team unless switched off or kept to a list', () => {
  for (const key of KEYS) delete process.env[key]
  expect(mexericaUsageImageConfig()).toEqual({ enabled: true, teams: [] })
  process.env.MEXERICA_USAGE_IMAGE_TEAMS = ' '
  expect(mexericaUsageImageConfig().teams).toEqual([])
  process.env.MEXERICA_USAGE_IMAGE_TEAMS = 'team-a, team-b'
  expect(mexericaUsageImageConfig().teams).toEqual(['team-a', 'team-b'])
  process.env.MEXERICA_USAGE_IMAGE = 'false'
  expect(mexericaUsageImageConfig().enabled).toBe(false)
})
