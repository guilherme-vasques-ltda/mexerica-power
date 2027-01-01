import { describe, expect, spyOn, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { driverContract } from '../driver-contract'

import { boatDriver } from './driver'
import { fakeBoatApi } from './fake-api'

import type { CreateCloudMachine } from '../types'

const host = { command: 'start-host', envs: { NUPHOS_JOIN_TOKEN: 'nbj_secret' } }

function setUp(serverId = 'server-a', api = fakeBoatApi(), apiKey = 'boat_test') {
  const driver = boatDriver({
    apiKey,
    serverId,
    autoStopSeconds: 1_800,
    fetch: api.fetch,
    wait: async () => {},
  })
  const create = (more: Partial<CreateCloudMachine> = {}) =>
    driver.create({ label: 'Work', host, ...more })

  return { api, driver, create }
}

const contract = setUp()

driverContract(contract.driver, contract.api.server)

const refusal = (run: Promise<unknown>) =>
  run.then(
    () => undefined,
    (error: unknown) => error as AppError,
  )

describe('ordering a machine', () => {
  test('sends none of the account secrets, closes it from outside and gives it a stop time', async () => {
    const { api, create } = setUp()
    const { machineId } = await create({ requestId: 'request-1' })

    expect(api.sandboxes.get(machineId)?.order).toMatchObject({
      type: 'small',
      ttlSeconds: 1_800,
      noEnv: true,
      monitoring: false,
      requireDiskRetention: true,
      network: { inbound: 'boat-only' },
    })
    expect(JSON.stringify(api.sandboxes.get(machineId)?.order)).not.toContain('nbj_secret')
  })

  test('a lost answer never makes a second machine', async () => {
    const { api, create } = setUp()

    api.lose('POST /sandboxes')
    await create({ requestId: 'request-1' })

    expect(api.starts()).toBe(1)
    expect(api.sandboxes.size).toBe(1)
  })

  test('the same order asked again, as after a restart, is the same machine', async () => {
    const { api, create } = setUp()
    const first = await create({ requestId: 'request-1' })

    expect(await create({ requestId: 'request-1' })).toEqual(first)
    expect(api.starts()).toBe(1)
  })

  test('an order asked again after its machine stopped by itself starts that machine', async () => {
    const { api, create } = setUp()
    const first = await create({ requestId: 'request-1' })

    Object.assign(api.sandboxes.get(first.machineId)!, { state: 'archived', hostRunning: false })

    expect(await create({ requestId: 'request-1' })).toEqual(first)
    expect(api.sandboxes.size).toBe(1)
    expect(api.server.hostRunning(first.machineId)).toBe(true)
  })

  test('asked again after the provider forgot the order, it is still the same machine', async () => {
    const { api, create } = setUp()
    const first = await create({ requestId: 'request-1' })

    api.forgetOrders()

    expect(await create({ requestId: 'request-1' })).toEqual(first)
    expect(api.sandboxes.size).toBe(1)
  })

  test('asking again never removes the machine that was there, whatever fails', async () => {
    const { api, create } = setUp()
    const { machineId } = await create({ requestId: 'request-1' })

    for (let i = 0; i < 5; i += 1) api.fail(`GET /sandboxes/${machineId}`, 500, 'http_500')
    expect((await refusal(create({ requestId: 'request-1' })))?.code).toBe('box_unavailable')
    expect(api.sandboxes.has(machineId)).toBe(true)

    api.failSetup(1)
    const setup = { command: 'install', envs: {} }

    expect((await refusal(create({ requestId: 'request-1', setup })))?.code).toBe('box_unavailable')
    expect(api.sandboxes.has(machineId)).toBe(true)
  })

  test('runs the setup without the join token, then the host', async () => {
    const { api, create } = setUp()
    const { machineId } = await create({ setup: { command: 'install', envs: { URL: 'x' } } })

    expect(api.sandboxes.get(machineId)?.commands).toEqual([
      { command: 'install', env: { URL: 'x' }, detached: false },
      { command: 'start-host', env: host.envs, detached: true },
    ])
  })

  test('a failed setup leaves no machine behind', async () => {
    const { api, create } = setUp()

    api.failSetup(1)
    const error = await refusal(create({ setup: { command: 'install', envs: {} } }))

    expect(error?.code).toBe('box_unavailable')
    expect(api.sandboxes.size).toBe(0)
  })

  test('refuses a size the provider does not have before asking it', async () => {
    const { api, create } = setUp()

    expect((await refusal(create({ size: 'huge' })))?.code).toBe('box_size')
    expect(api.calls).toEqual([])
  })
})

describe('a refusal', () => {
  test.each([
    [401, 'unauthorized', 'box_unavailable'],
    [402, 'billing_required', 'box_unavailable'],
    [403, 'plan_required', 'box_unavailable'],
    [429, 'limit_reached', 'box_capacity'],
    [429, 'rate_limited', 'box_capacity'],
  ])('%i %s is answered once, with nothing of the account', async (status, code, expected) => {
    const { api, create } = setUp()

    api.fail('POST /sandboxes', status, code)
    const error = await refusal(create())

    expect(error).toBeInstanceOf(AppError)
    expect(error?.code).toBe(expected)
    expect(error?.message).not.toContain('example.test')
    expect(api.calls.filter((call) => call === 'POST /sandboxes')).toHaveLength(1)
  })

  test('an answer that cannot be read is not quoted', async () => {
    const { api, create } = setUp()

    api.garble('POST /sandboxes')
    const logged = spyOn(console, 'error').mockImplementation(() => undefined)
    const error = await refusal(create())
    const output = JSON.stringify(logged.mock.calls)

    logged.mockRestore()
    expect(error?.code).toBe('box_unavailable')
    expect(output).not.toContain('owner')
  })

  test('the key is never in what is thrown', async () => {
    const { create } = setUp('server-a', fakeBoatApi(), 'boat_wrong_key')
    const error = await refusal(create())

    expect(error?.code).toBe('box_unavailable')
    expect(`${String(error)}${error?.stack ?? ''}`).not.toContain('boat_wrong_key')
  })

  test('a command that may have run is not sent twice; one that did not run is', async () => {
    const unsure = setUp()

    unsure.api.fail('POST /sandboxes/', 504, 'sandbox_unresponsive', { retryable: false })
    expect((await refusal(unsure.create()))?.code).toBe('box_unavailable')
    expect(unsure.api.calls.filter((call) => call.endsWith('/commands'))).toHaveLength(1)

    const safe = setUp()

    safe.api.fail('POST /sandboxes/', 409, 'sandbox_restoring', { retryable: true })
    const { machineId } = await safe.create()

    expect(safe.api.server.hostRunning(machineId)).toBe(true)
  })
})

describe('keeping a machine', () => {
  test('starting one that is still stopping waits for its disk to be saved', async () => {
    const { api, driver, create } = setUp()
    const machine = await create()

    api.sandboxes.get(machine.machineId)!.state = 'archiving'
    await driver.resume?.(machine, host)

    expect(api.sandboxes.get(machine.machineId)?.state).toBe('ready')
    expect(api.server.hostRunning(machine.machineId)).toBe(true)
  })

  test('starting one that is on does not order another start', async () => {
    const { api, driver, create } = setUp()
    const machine = await create()

    await driver.resume?.(machine, host)
    expect(api.starts()).toBe(1)
  })

  test('starting one that no longer exists says so', async () => {
    const { driver, create } = setUp()
    const machine = await create()

    await driver.destroy(machine)
    expect((await refusal(driver.resume!(machine, host)))?.code).toBe('box_gone')
  })

  test('a provider outage is never read as a machine that is gone', async () => {
    const { api, driver, create } = setUp()
    const machine = await create()

    for (let i = 0; i < 5; i += 1) api.fail('GET /sandboxes/', 500, 'http_500')
    expect((await refusal(driver.state(machine)))?.code).toBe('box_unavailable')
  })

  test('lists every machine of this server, page by page, and none of another', async () => {
    const api = fakeBoatApi()
    const mine = setUp('server-a', api)
    const other = setUp('server-b', api)

    api.ignoreFilters()

    for (const requestId of ['r1', 'r2', 'r3']) await mine.create({ requestId })
    await other.create({ requestId: 'r4' })

    const listed = await mine.driver.listOwn?.()

    expect(listed?.map(({ requestId }) => requestId)).toEqual(['r1', 'r2', 'r3'])
  })
})
