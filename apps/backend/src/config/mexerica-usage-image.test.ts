import { afterEach, expect, test } from 'bun:test'

import { mexericaUsageImageConfig } from './mexerica-usage-image'

const saved = process.env.MEXERICA_USAGE_IMAGE_TEAMS

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_USAGE_IMAGE_TEAMS
  else process.env.MEXERICA_USAGE_IMAGE_TEAMS = saved
})

test('no team prepares the usage image until the operator names it', () => {
  delete process.env.MEXERICA_USAGE_IMAGE_TEAMS
  expect(mexericaUsageImageConfig().teams).toEqual([])
  process.env.MEXERICA_USAGE_IMAGE_TEAMS = ' '
  expect(mexericaUsageImageConfig().teams).toEqual([])
  process.env.MEXERICA_USAGE_IMAGE_TEAMS = 'team-a, team-b'
  expect(mexericaUsageImageConfig().teams).toEqual(['team-a', 'team-b'])
})
