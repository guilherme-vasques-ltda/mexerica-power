import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const routes: string[] = []
let clock = { format: 'system', system: 'h23' }

class AtlasHttpError extends Error {}

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: () => Promise.resolve({}),
    callJson: (_method: string, route: string) => {
      routes.push(route)

      return Promise.resolve({})
    },
  },
})
mock.module('../main/i18n.ts', { namedExports: { activeLocaleCode: () => 'zh-TW' } })
mock.module('./clock-format.ts', { namedExports: { clockSettings: () => Promise.resolve(clock) } })
const { runBerga } = await import('./berga.ts')

test('reading and changing the notices say the language and the clock of the app', async () => {
  await runBerga('t1', { kind: 'brief' })
  clock = { format: 'system', system: 'h12' }
  await runBerga('t1', { kind: 'dismiss', id: 'digest.2099-01-01' })
  clock = { format: '24h', system: 'h12' }
  await runBerga('t1', { kind: 'brief' })
  await runBerga('t1', { kind: 'tower' })

  assert.deepEqual(routes, [
    '/teams/t1/berga/brief?lang=zh-TW&clock=24h',
    '/teams/t1/berga/brief?lang=zh-TW&clock=12h',
    '/teams/t1/berga/brief?lang=zh-TW&clock=24h',
    '/teams/t1/berga/tower',
  ])
})
