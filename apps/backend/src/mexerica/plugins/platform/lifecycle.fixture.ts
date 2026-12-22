import { validManifest } from '@mexerica/plugin-sdk/testing'

import type { PluginModule } from './lifecycle'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export const FIXTURE_ID = 'mexerica.fixture'

/** A synthetic official plugin for tests only. It is not in the official registry. */
export const fixtureManifest = (overrides: Partial<PluginManifest> = {}) =>
  validManifest({
    id: FIXTURE_ID,
    name: 'Fixture',
    description: 'Synthetic plugin used by tests.',
    origin: 'builtin',
    kind: ['tool'],
    entry: { backend: FIXTURE_ID },
    slots: [],
    http: { hosts: [] },
    secrets: [],
    settings: [],
    tools: [],
    routes: [],
    jobs: [],
    events: { publish: [], subscribe: [] },
    permissions: [
      { operation: 'read', resource: 'notes', scopes: ['team'], purpose: 'Read the team notes.' },
    ],
    ...overrides,
  })

export type FixtureStats = {
  activations: number
  timers: number
  listeners: number
  calls: number
  failAfterHandler: boolean
  failDispose: boolean
  gate?: Promise<void>
}

export const newStats = (): FixtureStats => ({
  activations: 0,
  timers: 0,
  listeners: 0,
  calls: 0,
  failAfterHandler: false,
  failDispose: false,
})

export function fixtureModule(stats: FixtureStats): PluginModule {
  return {
    async activate(host) {
      stats.activations++
      host.handler('ping', async (_input, guard) => {
        await guard()
        stats.calls++

        return host.generation
      })
      if (stats.failAfterHandler) throw new Error('boom')
      host.listener(() => {
        stats.listeners++

        return () => {
          if (stats.failDispose) throw new Error('stuck')
          stats.listeners--
        }
      })
      host.timer(3_600_000, () => {})
      stats.timers++
      await stats.gate
    },
  }
}
