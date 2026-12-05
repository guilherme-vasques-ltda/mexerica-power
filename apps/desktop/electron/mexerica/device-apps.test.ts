import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: string[] = []
let answer: () => unknown = () => {
  throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code: 'route_not_found', message: 'x' })}`)
}

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string) => {
      calls.push(`${method} ${route}`)

      return answer()
    },
  },
})

const deviceApps = await import('./device-apps.ts')

test('an old server answers 404: no device app', async () => {
  calls.length = 0
  assert.deepEqual(await deviceApps.readDeviceAppsCapabilities(), { apps: [] })
  assert.deepEqual(calls, ['GET /agent/mexerica-device-apps/capabilities'])
})

test('a network failure offers no device app either', async () => {
  answer = () => {
    throw new Error('fetch failed')
  }
  assert.deepEqual(await deviceApps.readDeviceAppsCapabilities(), { apps: [] })
})

test('a server with the flag off answers {}: no device app', async () => {
  answer = () => ({})
  assert.deepEqual(await deviceApps.readDeviceAppsCapabilities(), { apps: [] })
})

test('a server on announces its apps through the channel', async () => {
  answer = () => ({
    deviceApps: { version: 1, apps: [{ app: 'contacts', platforms: ['macos', 'ios'] }] },
  })
  assert.deepEqual(await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsCapabilities'](), {
    apps: [{ app: 'contacts', platforms: ['macos', 'ios'], write: false }],
  })
})
