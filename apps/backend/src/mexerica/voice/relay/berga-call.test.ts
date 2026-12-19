import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { BERGA_CALL_INSTRUCTIONS, bergaCallInstructions } from './berga-call'

const switches = { ...config.mexericaVoice }

afterEach(() => {
  Object.assign(config.mexericaVoice, switches)
})

test('what the Berga is told in a call changes only with both switches on', () => {
  for (const [berga, bergaActs] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    Object.assign(config.mexericaVoice, { berga, bergaActs })
    expect(bergaCallInstructions()).toBe(BERGA_CALL_INSTRUCTIONS)
  }
  expect(BERGA_CALL_INSTRUCTIONS).toContain('Nothing is done by voice here.')
  expect(BERGA_CALL_INSTRUCTIONS).not.toContain('berga_delegate')

  Object.assign(config.mexericaVoice, { berga: true, bergaActs: true })
  const told = bergaCallInstructions()

  expect(told).not.toContain('Nothing is done by voice here.')
  expect(told).not.toContain('the only tool you have here')
  expect(told).toContain('`berga_delegate`')
  expect(told).toContain('at most 100 characters')
  expect(told).toContain('you never ask for it yourself and never take a yes as said')
  expect(told).toContain('Forwarded is not done')
  expect(told).toContain('has to be typed in the app')
  // Everything else it is told stays as it was.
  const [who, , ear, , done] = BERGA_CALL_INSTRUCTIONS.split('\n\n')

  for (const kept of [who, ear, done]) expect(told).toContain(kept!)
})
