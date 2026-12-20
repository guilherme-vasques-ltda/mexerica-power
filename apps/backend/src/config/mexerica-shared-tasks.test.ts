import { expect, test } from 'bun:test'

import { mexericaSharedTasksConfig, parseSharedTaskPairs } from './mexerica-shared-tasks'

const id = (digit: string) => digit.repeat(24)
const [team, other, a, b, c] = [id('1'), id('2'), id('a'), id('b'), id('c')]
const pair = `${team}:${a}:${b}`

test('only distinct pairs, one per team, are accepted; any invalid entry closes the pilot', () => {
  expect([...parseSharedTaskPairs(`${pair}, ${other}:${a}:${c}`)]).toEqual([
    [team, [a, b]],
    [other, [a, c]],
  ])
  for (const invalid of [
    undefined,
    '',
    `${team}:${a}:${a}`,
    `${pair},${team}:${b}:${c}`,
    `${pair},${pair}`,
    `${pair},garbage`,
    `${pair},`,
    `${pair}:`,
    `${pair}:${c}`,
  ]) {
    expect(parseSharedTaskPairs(invalid).size).toBe(0)
  }
})

test('team-member mode needs explicit opt-in and never widens a legacy pair deployment', () => {
  const flags = [
    'MEXERICA_SHARED_TASKS_READ',
    'MEXERICA_SHARED_TASKS_WRITE',
    'MEXERICA_SHARED_TASKS_TEAM_MEMBERS',
    'MEXERICA_SHARED_TASKS_PAIRS',
  ] as const
  const original = flags.map((name) => process.env[name])

  try {
    for (const name of flags) delete process.env[name]

    expect(mexericaSharedTasksConfig()).toEqual({
      read: false,
      write: false,
      teamMembers: false,
      pairs: new Map(),
    })
    process.env.MEXERICA_SHARED_TASKS_TEAM_MEMBERS = 'true'
    process.env.MEXERICA_SHARED_TASKS_WRITE = 'true'
    expect(mexericaSharedTasksConfig()).toMatchObject({
      read: false,
      write: false,
      teamMembers: false,
    })
    process.env.MEXERICA_SHARED_TASKS_READ = 'true'
    expect(mexericaSharedTasksConfig()).toMatchObject({ teamMembers: true, pairs: new Map() })
    process.env.MEXERICA_SHARED_TASKS_PAIRS = pair
    expect(mexericaSharedTasksConfig()).toMatchObject({
      teamMembers: false,
      pairs: new Map([[team, [a, b]]]),
    })
    process.env.MEXERICA_SHARED_TASKS_PAIRS = '*'
    expect(mexericaSharedTasksConfig()).toMatchObject({ teamMembers: false, pairs: new Map() })
  } finally {
    for (const [i, name] of flags.entries()) {
      const value = original[i]

      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})
