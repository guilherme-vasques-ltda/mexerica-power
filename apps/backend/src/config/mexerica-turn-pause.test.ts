import { afterEach, expect, test } from 'bun:test'

import { TURN_PAUSE_LIMITS, mexericaTurnPauseConfig } from './mexerica-turn-pause'

afterEach(() => {
  delete process.env.MEXERICA_TURN_PAUSE
})

test('the pause is off until the flag turns it on', () => {
  expect(mexericaTurnPauseConfig().enabled).toBe(false)
  process.env.MEXERICA_TURN_PAUSE = 'true'
  expect(mexericaTurnPauseConfig().enabled).toBe(true)
  process.env.MEXERICA_TURN_PAUSE = 'false'
  expect(mexericaTurnPauseConfig().enabled).toBe(false)
})

test('the limits sit above the warnings the turn already gives', () => {
  expect(TURN_PAUSE_LIMITS).toEqual({ repeat: 12, cycle: 6, error: 8 })
})
