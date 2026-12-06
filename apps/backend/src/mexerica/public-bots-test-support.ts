import { afterAll, beforeAll } from 'bun:test'

/** The origin's tests of public Bots run with them turned on, as they are off by default here. */
export function withPublicBotsOn() {
  const saved = process.env.MEXERICA_PUBLIC_BOTS

  beforeAll(() => {
    process.env.MEXERICA_PUBLIC_BOTS = 'true'
  })
  afterAll(() => {
    if (saved === undefined) delete process.env.MEXERICA_PUBLIC_BOTS
    else process.env.MEXERICA_PUBLIC_BOTS = saved
  })
}
