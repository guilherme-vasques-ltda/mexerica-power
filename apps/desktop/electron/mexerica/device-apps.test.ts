import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: string[] = []
const bodies: unknown[] = []

class AtlasHttpError extends Error {
  status: number

  constructor(status: number) {
    super(`HTTP ${status}`)
    this.status = status
  }
}
let answer: () => unknown
const account = { userId: 'owner' }
let localIds: string[] | null = ['here', 'here-cli']

mock.module('../main/device-identity.ts', {
  namedExports: { initializedMachineDeviceIds: () => localIds },
})
mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: async () => account,
    callJson: async (
      method: string,
      route: string,
      body?: unknown,
      _timeout?: unknown,
      context?: unknown,
    ) => {
      if (route.includes('/personal-computers')) assert.equal(context, account)
      calls.push(`${method} ${route}`)
      bodies.push(body)

      return answer()
    },
  },
})

const deviceApps = await import('./device-apps.ts')

test('an old server answers 404: no device app', async () => {
  calls.length = 0
  answer = () => {
    throw new AtlasHttpError(404)
  }
  assert.deepEqual(await deviceApps.readDeviceAppsCapabilities(), { apps: [] })
  assert.deepEqual(calls, ['GET /agent/mexerica-device-apps/capabilities'])
})

test('a network failure is not an empty capability list', async () => {
  answer = () => {
    throw new Error('fetch failed')
  }
  await assert.rejects(deviceApps.readDeviceAppsCapabilities())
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

test('personal computers use only their GET and never include this machine’s aliases', async () => {
  const teamId = 'abcdef0123456789abcdef01'

  calls.length = 0
  answer = () => ({
    computers: [
      { deviceId: 'there', label: 'There', online: true },
      { deviceId: 'here', label: 'Here' },
      { deviceId: 'here-cli', label: 'Here CLI' },
    ],
  })
  assert.deepEqual(
    await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsPersonalComputers'](
      null,
      teamId,
      'owner',
    ),
    [{ deviceId: 'there', label: 'There', online: true }],
  )
  await assert.rejects(deviceApps.readPersonalComputers(teamId, 'stale-renderer'))
  await assert.rejects(deviceApps.readPersonalComputers('malformed', 'owner'))
  localIds = null
  await assert.rejects(deviceApps.readPersonalComputers(teamId, 'owner'))
  localIds = ['here', 'here-cli']
  assert.deepEqual(calls, [`GET /agent/mexerica-device-apps/personal-computers?teamId=${teamId}`])
  answer = () => {
    throw new AtlasHttpError(403)
  }
  await assert.rejects(deviceApps.readPersonalComputers(teamId, 'owner'), AtlasHttpError)
  assert.equal(calls.length, 2)
  assert.equal(calls[0], calls[1])
})

test('the devices list uses its own GET, without this machine, for the account on screen', async () => {
  const teamId = 'abcdef0123456789abcdef01'

  calls.length = 0
  answer = () => ({
    devices: [
      { deviceId: 'here', label: 'Here', platform: 'macos' },
      { deviceId: 'phone', label: 'iPhone', platform: 'ios', apps: ['calendar'] },
    ],
  })
  assert.deepEqual(
    await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsAccountDevices'](
      null,
      teamId,
      'owner',
    ),
    [{ deviceId: 'phone', label: 'iPhone', platform: 'ios', apps: ['calendar'] }],
  )
  await assert.rejects(deviceApps.readAccountDevices(teamId, 'stale-renderer'))
  assert.deepEqual(calls, [`GET /agent/mexerica-device-apps/account-devices?teamId=${teamId}`])
})

test("a bot's grants are read for that bot, and anything unknown is left out", async () => {
  calls.length = 0
  answer = () => ({
    grants: [
      { botId: 'b 1', deviceId: 'mac-1', app: 'calendar', access: 'read' },
      { botId: 'b 1', deviceId: 'mac-1', app: 'mail', access: 'read' },
      { botId: 'b 1', deviceId: 'mac-1', app: 'notes', access: 'admin' },
    ],
  })
  assert.deepEqual(
    await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsGrants'](null, 'b 1'),
    [{ botId: 'b 1', deviceId: 'mac-1', app: 'calendar', access: 'read' }],
  )
  assert.deepEqual(calls, ['GET /agent/mexerica-device-apps/grants?botId=b%201'])
  assert.deepEqual(await deviceApps.readDeviceAppGrants(''), [])
})

test('without a Bot named, every grant of the person is read at once', async () => {
  calls.length = 0
  answer = () => ({
    grants: [
      { botId: 'a', deviceId: 'mac-1', app: 'calendar', access: 'read' },
      { botId: 'b', deviceId: 'mac-2', app: 'notes', access: 'readWrite' },
    ],
  })
  const grants = await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsGrants'](null)

  assert.equal(grants.length, 2)
  assert.deepEqual(calls, ['GET /agent/mexerica-device-apps/grants'])
})

test('another Mac is asked by its own GET, for the account on screen, and a refusal is not a state', async () => {
  const teamId = 'abcdef0123456789abcdef01'
  const read = deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsStatus']

  calls.length = 0
  answer = () => ({ state: 'ready', apps: { calendar: 'denied', mail: 'authorized' } })
  assert.deepEqual(await read(null, teamId, 'owner', 'mac 2'), {
    state: 'ready',
    apps: { calendar: 'denied' },
  })
  await assert.rejects(read(null, teamId, 'stale-renderer', 'mac 2'))
  await assert.rejects(read(null, 'malformed', 'owner', 'mac 2'))
  await assert.rejects(read(null, teamId, 'owner', ''))
  assert.deepEqual(calls, [
    `GET /agent/mexerica-device-apps/device-status?teamId=${teamId}&deviceId=mac%202`,
  ])
  answer = () => {
    throw new AtlasHttpError(404)
  }
  await assert.rejects(read(null, teamId, 'owner', 'mac 2'), AtlasHttpError)
})

test('an incomplete grant response is not a successful read with no grants', async () => {
  answer = () => ({})
  await assert.rejects(deviceApps.readDeviceAppGrants('bot'))
})

test('a grant is set with the closed set of values only', async () => {
  calls.length = 0
  bodies.length = 0
  answer = () => ({ app: 'calendar', access: 'none' })
  const input = { botId: 'b', deviceId: 'mac-1', app: 'calendar', access: 'none', extra: 'x' }

  await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsSetGrant'](null, input)
  assert.deepEqual(calls, ['PUT /agent/mexerica-device-apps/grants'])
  assert.deepEqual(bodies, [{ botId: 'b', deviceId: 'mac-1', app: 'calendar', access: 'none' }])
  for (const bad of [
    { ...input, access: 'all' },
    { ...input, app: 'mail' },
    { ...input, botId: '' },
  ]) {
    await assert.rejects(deviceApps.setDeviceAppGrant(bad))
  }
  assert.equal(calls.length, 1)
})

test("a card's answer goes to its own route, approve or reject only", async () => {
  calls.length = 0
  bodies.length = 0
  answer = () => ({ ok: true })
  await deviceApps.deviceAppsChannels['agent:mexericaDeviceAppsDecide'](null, 'card/1', 'approve')
  assert.deepEqual(calls, ['POST /agent/mexerica-device-apps/cards/card%2F1/decision'])
  assert.deepEqual(bodies, [{ decision: 'approve' }])
  await assert.rejects(deviceApps.decideDeviceAppCard('card', 'always'))
  await assert.rejects(deviceApps.decideDeviceAppCard('', 'reject'))
  assert.equal(calls.length, 1)
})
