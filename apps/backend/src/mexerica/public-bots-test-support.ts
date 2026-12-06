import { afterAll, beforeAll } from 'bun:test'

import { config } from '@/config'

/** The origin's tests of public Bots run with them turned on, as they are off by default here. */
export function withPublicBotsOn() {
  const saved = config.mexericaPublicBots.enabled

  beforeAll(() => {
    config.mexericaPublicBots.enabled = true
  })
  afterAll(() => {
    config.mexericaPublicBots.enabled = saved
  })
}
