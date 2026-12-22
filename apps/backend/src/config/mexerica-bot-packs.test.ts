import { afterEach, expect, test } from 'bun:test'

import { mexericaBotPacksConfig } from './mexerica-bot-packs'

const saved = process.env.MEXERICA_BOT_PACKS

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_BOT_PACKS
  else process.env.MEXERICA_BOT_PACKS = saved
})

test('packs per Bot are on by default, and false is the emergency switch', () => {
  const packs = mexericaBotPacksConfig()

  delete process.env.MEXERICA_BOT_PACKS
  expect(packs.enabled).toBe(true)
  for (const value of ['', 'true', '1']) {
    process.env.MEXERICA_BOT_PACKS = value
    expect(packs.enabled).toBe(true)
  }
  for (const value of ['false', '0', 'no', 'OFF']) {
    process.env.MEXERICA_BOT_PACKS = value
    expect(packs.enabled).toBe(false)
  }
})
