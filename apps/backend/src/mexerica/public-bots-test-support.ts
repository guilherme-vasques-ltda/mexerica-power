import { afterAll, beforeAll } from 'bun:test'

import { config } from '@/config'

import type { portabilityDb } from '@/lib/test/runtime-portability-db'

/** The tests of public Bots run with them on, whatever the environment says. */
export function withPublicBotsOn() {
  const saved = config.mexericaPublicBots.enabled

  beforeAll(() => {
    config.mexericaPublicBots.enabled = true
  })
  afterAll(() => {
    config.mexericaPublicBots.enabled = saved
  })
}

/** The in-memory store keeps no indexes; the guest-turn store builds its own on first use. */
export function withIndexes(memory: ReturnType<typeof portabilityDb>) {
  return {
    ...memory,
    collection: (name: string) => ({
      ...memory.collection(name),
      createIndex: async () => 'index',
    }),
  }
}
