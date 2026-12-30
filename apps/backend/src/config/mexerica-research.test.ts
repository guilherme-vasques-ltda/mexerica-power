import { afterEach, expect, test } from 'bun:test'

import { mexericaResearchConfig } from './mexerica-research'

const keys = [
  'MEXERICA_RESEARCH',
  'MEXERICA_RESEARCH_CORRECTIONS',
  'MEXERICA_DRIVE_SOURCE_WATCHES',
  'MEXERICA_RESEARCH_CALLS_PER_TURN',
  'MEXERICA_RESEARCH_CALLS_PER_DAY',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('research is on by default, with a limit per turn and per day', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaResearchConfig()).toEqual({
    enabled: true,
    corrections: true,
    driveSourceWatches: true,
    callsPerTurn: 10,
    callsPerDay: 50,
  })
})

test('false is the emergency switch, and the limits are read from the server', () => {
  process.env.MEXERICA_RESEARCH = 'false'
  process.env.MEXERICA_RESEARCH_CORRECTIONS = 'false'
  process.env.MEXERICA_DRIVE_SOURCE_WATCHES = 'false'
  process.env.MEXERICA_RESEARCH_CALLS_PER_TURN = '3'
  process.env.MEXERICA_RESEARCH_CALLS_PER_DAY = '7'

  expect(mexericaResearchConfig()).toEqual({
    enabled: false,
    corrections: false,
    driveSourceWatches: false,
    callsPerTurn: 3,
    callsPerDay: 7,
  })
})
