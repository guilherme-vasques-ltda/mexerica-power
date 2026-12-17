import { expect, test } from 'bun:test'

import { parseSharedTaskPairs } from './mexerica-shared-tasks'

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
