// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { DEFAULT_API_URL } from '../api-endpoint.ts'

const calls: unknown[][] = []
let deviceList: Record<string, unknown> = { devices: [], boxAvailable: true }
let isolatedFailure: Error | undefined

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      epoch: 0,
      api: DEFAULT_API_URL,
      token: 'test',
      userId: 'u1',
      signal: new AbortController().signal,
    }),
    stillCurrent: () => {},
  },
})

mock.module('../atlas/client.ts', {
  namedExports: {
    call: (...args: unknown[]) => {
      calls.push(args)

      return args[1] === '/agent/devices/boxes/isolated' && isolatedFailure
        ? Promise.reject(isolatedFailure)
        : Promise.resolve(deviceList)
    },
  },
})
const { boxChannels } = await import('./channels-box.ts')

mock.module('electron', {
  namedExports: {
    ipcRenderer: {
      invoke: (channel: string, ...[label, teamId, vcpus, access, accountId, mode]: unknown[]) => {
        assert.equal(channel, 'box:create')

        return boxChannels['box:create'](null, label, teamId, vcpus, access, accountId, mode)
      },
    },
  },
})
const { deviceApi } = await import('../preload-parts/api-device.ts')

test('Box IPC channels scope the list and every Box action to the page team', async () => {
  await boxChannels['box:listDevices']()
  await boxChannels['box:listDevices'](null, { teamId: 'team-1' })
  await boxChannels['box:create'](null, 'demo', 'team-1')
  await boxChannels['box:create'](null, undefined, 'team-1')
  await boxChannels['box:create'](null, undefined, 'team-1', 8)
  await boxChannels['box:create'](null, 'demo', 'team-1', 4, { everyone: true, userIds: [] })
  await boxChannels['box:pause'](null, 'dev/1', 'team-1')
  await boxChannels['box:resume'](null, 'dev/1', 'team-1')
  await boxChannels['box:delete'](null, 'dev/1', 'team-1')
  await boxChannels['box:removeDevice'](null, 'dev/1', 'team-1')
  await boxChannels['box:rename'](null, 'dev/1', 'team-1', 'Build Box')
  await boxChannels['box:createAgent'](null, 'dev/1', 'team-1', 'codex')
  await boxChannels['box:renameAgent'](null, 'dev/1', 'team-1', 'claude-code', 'Main')
  await boxChannels['box:setAccess'](null, 'dev/1', 'team-1', { everyone: false, userIds: ['u1'] })

  assert.deepEqual(
    calls.map(([method, route, body]) => [method, route, body]),
    [
      ['GET', '/agent/devices', undefined],
      ['GET', '/agent/devices?teamId=team-1', undefined],
      ['GET', '/agent/devices', undefined],
      ['POST', '/agent/devices/boxes', { teamId: 'team-1', label: 'demo' }],
      ['GET', '/agent/devices', undefined],
      ['POST', '/agent/devices/boxes', { teamId: 'team-1' }],
      ['GET', '/agent/devices', undefined],
      ['POST', '/agent/devices/boxes', { teamId: 'team-1', vcpus: 8 }],
      ['GET', '/agent/devices', undefined],
      [
        'POST',
        '/agent/devices/boxes',
        { teamId: 'team-1', label: 'demo', vcpus: 4, access: { everyone: true, userIds: [] } },
      ],
      ['POST', '/agent/devices/dev%2F1/box/pause?teamId=team-1', undefined],
      ['GET', '/agent/devices', undefined],
      ['POST', '/agent/devices/dev%2F1/box/resume?teamId=team-1', undefined],
      ['DELETE', '/agent/devices/dev%2F1/box?teamId=team-1', undefined],
      ['DELETE', '/agent/devices/dev%2F1?teamId=team-1', undefined],
      ['PATCH', '/agent/devices/dev%2F1?teamId=team-1', { label: 'Build Box' }],
      ['POST', '/agent/devices/dev%2F1/agents', { teamId: 'team-1', provider: 'codex' }],
      ['PATCH', '/agent/devices/dev%2F1/agents/claude-code', { teamId: 'team-1', label: 'Main' }],
      [
        'PUT',
        '/agent/devices/dev%2F1/box/access?teamId=team-1',
        { everyone: false, userIds: ['u1'] },
      ],
    ],
  )
})

test('Box IPC channels add every agent a Box offers', async () => {
  calls.length = 0
  for (const provider of ['claude-code', 'codex', 'grok', 'antigravity', 'opencode'])
    await boxChannels['box:createAgent'](null, 'dev/1', 'team-1', provider)

  assert.deepEqual(
    calls.map(([, , body]) => (body as { provider: string }).provider),
    ['claude-code', 'codex', 'grok', 'antigravity', 'opencode'],
  )
  assert.throws(() => boxChannels['box:createAgent'](null, 'dev/1', 'team-1', 'gemini'), TypeError)
})

test('isolated Box creation checks the current team and never falls back on a missing route', async (t) => {
  const previousList = deviceList

  t.after(() => {
    deviceList = previousList
    isolatedFailure = undefined
  })
  const create = () =>
    deviceApi.boxCreate('Demo', 'team one', 4, undefined, 'billing', 'isolated-v1')

  calls.length = 0
  deviceList = {
    devices: [],
    boxAvailable: false,
    boxTeamAccountOnly: true,
    canCreateBox: true,
    boxCreationMode: 'isolated-v1',
  }
  await create()
  assert.deepEqual(
    calls.map(([method, route, body]) => [method, route, body]),
    [
      ['GET', '/agent/devices?teamId=team+one', undefined],
      [
        'POST',
        '/agent/devices/boxes/isolated',
        { teamId: 'team one', label: 'Demo', vcpus: 4, instaboxAccountId: 'billing' },
      ],
    ],
  )
  const check = calls[0][3] as { account: unknown }
  const write = calls[1][3] as { account: unknown; retry: boolean; noRedirect: boolean }

  assert.equal(write.account, check.account)
  assert.equal(write.retry, false)
  assert.equal(write.noRedirect, true)

  calls.length = 0
  isolatedFailure = Object.assign(new Error('Not found'), { status: 404 })
  await assert.rejects(create(), isolatedFailure)
  assert.deepEqual(
    calls.map(([, route]) => route),
    ['/agent/devices?teamId=team+one', '/agent/devices/boxes/isolated'],
  )
})

test('isolated Box creation refuses missing mode, removed permission and malformed IPC input', async (t) => {
  const previousList = deviceList

  t.after(() => {
    deviceList = previousList
  })
  const create = boxChannels['box:create']

  for (const flags of [
    { canCreateBox: true },
    { boxCreationMode: 'isolated-v1', canCreateBox: false },
    { boxCreationMode: 'isolated-v2', canCreateBox: true },
  ]) {
    deviceList = { ...previousList, ...flags }
    calls.length = 0
    await assert.rejects(
      create(null, 'Demo', 'team-1', undefined, undefined, undefined, 'isolated-v1'),
    )
    assert.deepEqual(
      calls.map(([, route]) => route),
      ['/agent/devices?teamId=team-1'],
    )
  }
  calls.length = 0
  for (const invalid of [null, '', false, {}, 'isolated-v2'])
    assert.throws(
      () => create(null, 'Demo', 'team-1', undefined, undefined, undefined, invalid),
      TypeError,
    )
  await assert.rejects(
    create(null, 'Demo', undefined, undefined, undefined, undefined, 'isolated-v1'),
  )
  assert.deepEqual(calls, [])
})

test('Box IPC channels reject arguments that are not strings', () => {
  assert.throws(() => boxChannels['box:pause'](null, 42, 'team-1'), TypeError)
  // A Box action without its team never reaches the backend.
  const untyped = boxChannels['box:pause'] as (...args: unknown[]) => unknown

  assert.throws(() => untyped(null, 'dev/1'), TypeError)
  assert.throws(() => boxChannels['box:rename'](null, 'dev/1', undefined, 'x'), TypeError)
  assert.throws(
    () => boxChannels['box:setAccess'](null, 'dev/1', 'team-1', { everyone: 'yes', userIds: [] }),
    TypeError,
  )
  assert.throws(() => boxChannels['box:create'](null, 'team-1', {}), TypeError)
})

test('Saving Manage access keeps the managers the owner chose', async () => {
  calls.length = 0
  await boxChannels['localShare:set'](null, 'dev/1', 'team-1', {
    level: 'full',
    everyone: false,
    userIds: ['avery', 'blake'],
    managerIds: ['blake'],
  })

  assert.deepEqual(
    calls.map(([method, route, body]) => [method, route, body]),
    [
      [
        'PUT',
        '/agent/devices/dev%2F1/share?teamId=team-1',
        { level: 'full', everyone: false, userIds: ['avery', 'blake'], managerIds: ['blake'] },
      ],
    ],
  )
})

test("A manager's save sends no managers, so the server keeps its own", async () => {
  calls.length = 0
  await boxChannels['localShare:set'](null, 'dev/1', 'team-1', {
    level: 'approve',
    everyone: true,
    userIds: [],
  })

  assert.deepEqual(
    calls.map(([, , body]) => body),
    [{ level: 'approve', everyone: true, userIds: [] }],
  )
  assert.equal(Object.hasOwn(calls[0]?.[2] as object, 'managerIds'), false)
})

test('Saving Manage access rejects managers that are not a list of ids', () => {
  for (const managerIds of ['blake', [42], null, { 0: 'blake' }])
    assert.throws(
      () =>
        boxChannels['localShare:set'](null, 'dev/1', 'team-1', {
          level: 'full',
          everyone: false,
          userIds: [],
          managerIds,
        }),
      TypeError,
    )
})
