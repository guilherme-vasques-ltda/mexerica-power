import { afterEach, expect, test } from 'bun:test'

import { mexericaTurnPauseConfig } from './mexerica-turn-pause'

afterEach(() => {
  delete process.env.MEXERICA_TURN_PAUSE
})

test('the pause is on unless the flag turns it off', () => {
  expect(mexericaTurnPauseConfig().enabled).toBe(true)
  process.env.MEXERICA_TURN_PAUSE = 'true'
  expect(mexericaTurnPauseConfig().enabled).toBe(true)
  process.env.MEXERICA_TURN_PAUSE = 'false'
  expect(mexericaTurnPauseConfig().enabled).toBe(false)
})
