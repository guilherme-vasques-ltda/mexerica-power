import { describe, expect, test } from 'bun:test'

import { SandboxError } from '@opencoredev/sandbox-sdk'
import { memory } from '@opencoredev/sandbox-sdk/memory'

import { sdkDriver } from './driver'
import { createLimits, createSdkMachine, providerFor, recoverSdkOrder, sdkDrivers } from './index'

import type { Provider } from '@opencoredev/sandbox-sdk/provider'

const compound: Record<string, string> = {
  beam: JSON.stringify({ token: 'fake', workspaceId: 'test' }),
  buddy: JSON.stringify({ token: 'fake', workspace: 'test' }),
  modal: JSON.stringify({ tokenId: 'fake', tokenSecret: 'test' }),
  railway: JSON.stringify({ token: 'fake', environmentId: 'test' }),
  vercel: JSON.stringify({ token: 'fake', projectId: 'test', teamId: 'team' }),
}
const scope = { teamId: 'org', accountId: 'account', requestId: 'request' }
const order = { ...scope, stopAfterSeconds: 120, ordered: async (_id: string) => {} }
const host = { command: "echo 'hello'", envs: { JOIN: 'sensitive' } }
const input = { ...order, label: 'test', host, setup: { command: 'setup', envs: {} } }

describe('external sandbox accounts', () => {
  test('binds each driver to a real adapter with its supported operations', () => {
    const drivers = sdkDrivers()

    expect(new Set(drivers.map((d) => d.provider)).size).toBe(19)
    for (const driver of drivers) {
      const name = driver.provider
      const provider = providerFor(name, compound[name] ?? 'fake')

      expect(provider.name).toBe(name)
      expect(Boolean(driver.pause)).toBe(typeof provider.pause === 'function')
      expect(Boolean(driver.resume)).toBe(typeof provider.resume === 'function')
      expect(() => providerFor(name, ' ')).toThrow()
      if (compound[name]) {
        expect(() => providerFor(name, 'fake')).toThrow()
        expect(() =>
          providerFor(
            name,
            JSON.stringify({ ...JSON.parse(compound[name]!), baseUrl: 'https://example.test' }),
          ),
        ).toThrow()
      }
    }
    for (const name of ['toString', '__proto__', 'agentos', 'local'])
      expect(() => providerFor(name, 'fake')).toThrow()
  })
  test('does not allocate without account and team or leak SDK failures', async () => {
    let keys = 0
    const driver = sdkDriver('beam', {
      key: async () => {
        keys++

        return 'fake'
      },
      sdk: () => {
        throw new Error('sensitive')
      },
    })

    await expect(driver.create({ ...input, teamId: undefined })).rejects.toMatchObject({
      status: 404,
    })
    await expect(driver.create({ ...input, accountId: undefined })).rejects.toMatchObject({
      status: 404,
    })
    expect(keys).toBe(0)
    await expect(driver.create(input)).rejects.toThrow('Could not reach the provider')
    await expect(driver.account!.verifyKey('fake')).rejects.toThrow('Could not reach the provider')
  })
  test('persists the machine before installing or starting, then reconnects with the same scope', async () => {
    const events: string[] = []
    const fake: Provider = {
      ...memory(),
      name: 'e2b',
      exec: async (_id, step) => {
        events.push(step.command)
        if (step.command.startsWith('nohup')) expect(step.env).toEqual(host.envs)
        step.onChunk({ stream: 'stdout', text: 'output' })

        return { exitCode: 0, timedOut: false }
      },
    }
    const driver = sdkDriver('e2b', {
      key: async (team, id, name) => {
        expect([team, id, name]).toEqual(['org', 'account', 'e2b'])

        return 'fake'
      },
      sdk: () => fake,
    })
    const ref = await driver.create({
      ...input,
      ordered: async (id) => {
        events.push(id)
      },
    })

    expect(events.slice(0, 2)).toEqual([ref.machineId, 'setup'])
    expect(events[2]).toStartWith('nohup')
    expect(events.join('')).not.toContain('sensitive')
    expect(await driver.recoverOrder!(scope)).toBe(ref.machineId)
    expect(await driver.state(ref)).toBe('running')
    expect(await driver.run!(ref, host)).toBe('output')
    expect(await driver.destroy(ref)).toBe(true)
    expect(await driver.destroy(ref)).toBe(true)
    expect(await driver.state(ref)).toBe('gone')
  })
  test('a refusal marks the key only when the account lookup refuses it too', async () => {
    const refused = new SandboxError('sensitive', { code: 'auth' })
    const marked: string[][] = []
    const driverWith = (list: Provider['list']) =>
      sdkDriver('e2b', {
        key: async () => 'fake',
        sdk: () => ({ ...memory(), name: 'e2b', list, connect: () => Promise.reject(refused) }),
        rejected: async (...args) => {
          marked.push(args)
        },
      })
    const ref = { ...scope, machineId: 'machine' }

    await expect(driverWith(async () => []).state(ref)).rejects.toMatchObject({
      code: 'box_account_key_rejected',
    })
    expect(marked).toEqual([])
    await expect(driverWith(() => Promise.reject(refused)).state(ref)).rejects.toMatchObject({
      code: 'box_account_key_rejected',
    })
    expect(marked).toEqual([['org', 'account', 'fake']])
  })
  test('a provider that is down does not mark the key', async () => {
    const marked: string[] = []
    const down = () => Promise.reject(new Error('socket hang up'))
    const driver = sdkDriver('e2b', {
      key: async () => 'fake',
      sdk: () => ({ ...memory(), name: 'e2b', list: down, connect: down }),
      rejected: async (_team, id) => {
        marked.push(id)
      },
    })

    await expect(driver.state({ ...scope, machineId: 'machine' })).rejects.toMatchObject({
      code: 'box_unavailable',
    })
    expect(marked).toEqual([])
  })
  test('destroys the provisional machine on lost order, refuses other labels', async () => {
    const sdk = memory()

    await expect(
      createSdkMachine(sdk, {
        ...order,
        ordered: async () => {
          throw new Error('lost')
        },
      }),
    ).rejects.toThrow('lost')
    expect(await recoverSdkOrder(sdk, order.requestId)).toBeNull()
    const id = await createSdkMachine(sdk, order)
    const machine = await sdk.connect(id)

    await expect(
      recoverSdkOrder({ ...sdk, find: async () => ({ ...machine, labels: {} }) }, order.requestId),
    ).rejects.toThrow('different computer')
  })
  test('size and lifetime checks happen before ordering', async () => {
    const sdk = memory()

    await expect(createSdkMachine(sdk, { ...order, size: 'large' })).rejects.toThrow('size')
    await expect(createSdkMachine(sdk, { ...order, stopAfterSeconds: 0 })).rejects.toThrow(
      'lifetime',
    )
    expect(await sdk.list({})).toEqual([])
    expect(createLimits('agent37', 20)).toEqual({ idleTimeoutMs: 300000 })
    expect(createLimits('archil', 20)).toEqual({ timeoutMs: 60000 })
    expect(createLimits('e2b', 20)).toEqual({ timeoutMs: 20000 })
    expect(createLimits('upstash', 20)).toEqual({})
  })
})
