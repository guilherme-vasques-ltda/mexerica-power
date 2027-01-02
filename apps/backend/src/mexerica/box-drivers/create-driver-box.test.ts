import { expect, test } from 'bun:test'

import { deviceAccess } from '@/lib/agent/devices/box-access'
import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'

import { joinDriverMachine } from './join'
import { NOW, machine } from './lifecycle-fixture'
import { createDriverBox, listDriverBoxes } from './tools'
import { automation, person, setup } from './tools-fixture'

import type { CreateCloudMachine } from './types'
import type { BoxAccountView } from '../box-accounts/view'
import type { AgentDevice } from '@/lib/agent/devices/store'

const account: BoxAccountView = {
  id: 'acct',
  provider: 'fake',
  label: 'Team bill',
  createdAt: NOW.toISOString(),
  limits: { maxRunning: 1, sizes: [], createsPerDay: 3, autoStopHours: 2 },
}

function fixture() {
  const orders: CreateCloudMachine[] = []
  const base = setup({ driver: { ephemeral: false, account: { verifyKey: async () => {} } } })
  const { deps, machines, driver, calls } = base

  deps.lifecycle.hostEnv = () => ({
    NUPHOS_API_URL: 'https://backend.example.test',
    MEXERICA_CLI_INSTALL_URL: 'https://example.test/install',
  })
  deps.boxAccounts = async (teamId) => (teamId === 'team1' ? [account] : [])
  deps.issueDriverToken = async () => 'test-join'
  deps.waitForJoinPoll = async () => {}
  deps.card = async (_ctx, request) => {
    calls.push(`card:${request.account ?? ''}:${request.detail ?? ''}`)

    return 'approved'
  }
  driver.create = async (input) => {
    orders.push(input)
    await input.ordered?.('m1')
    await machines.setDevice(input.requestId ?? '', 'u1', 'd1')

    return { machineId: 'm1' }
  }

  return { ...base, orders }
}

test('order on the selected team account, with join token only on the host and a hard expiry even for a persistent driver', async () => {
  const { deps, calls, spent, machines, orders } = fixture()
  const result = await createDriverBox(person, 'fake', deps, { name: 'Work', size: 'small' })

  expect(calls).toEqual(['card:Team bill:fake · small · 2 h'])
  expect(spent).toEqual(['fake:create'])
  expect(result).toMatchObject({
    deviceId: 'd1',
    label: 'Work',
    provider: 'fake',
    accountId: 'acct',
  })
  expect(orders[0]).toMatchObject({
    teamId: 'team1',
    accountId: 'acct',
    size: 'small',
    stopAfterSeconds: 7200,
    host: { envs: { NUPHOS_JOIN_TOKEN: 'test-join' } },
  })
  expect(orders[0]?.setup?.envs.NUPHOS_JOIN_TOKEN).toBeUndefined()
  expect(await machines.findByDevice('u1', 'd1')).toMatchObject({
    machineId: 'm1',
    accountId: 'acct',
    joinTokenRef: hashDeviceSecret('test-join'),
    ephemeral: false,
    expiresAt: new Date(NOW.getTime() + 7200000),
  })
})

test('wrong provider, team, account, rejected key or ambiguous selection never reach the approval or spending step', async () => {
  const { deps, calls, spent, orders } = fixture()

  await expect(createDriverBox(automation, 'fake', deps)).rejects.toThrow('a person started')
  await expect(createDriverBox({ ...person, teamId: 'team2' }, 'fake', deps)).rejects.toThrow(
    'accountId',
  )
  await expect(createDriverBox(person, 'fake', deps, { accountId: 'unknown' })).rejects.toThrow(
    'accountId',
  )
  for (const rows of [
    [{ ...account, provider: 'other' }],
    [{ ...account, keyRejectedAt: 'today' }],
    [account, { ...account, id: 'other' }],
  ]) {
    deps.boxAccounts = async () => rows
    await expect(createDriverBox(person, 'fake', deps)).rejects.toThrow('accountId')
  }
  expect([...calls, ...spent, ...orders]).toEqual([])
})

test('a rejection, lost role, account change or failed reservation cancels the order', async () => {
  const { deps, orders } = fixture()

  await expect(
    createDriverBox(person, 'fake', { ...deps, card: async () => 'rejected' }),
  ).rejects.toThrow('did not approve')
  await expect(
    createDriverBox(person, 'fake', { ...deps, withinAccountLimit: async () => false }),
  ).rejects.toThrow('limit')
  deps.card = async () => {
    deps.role = async () => 'EDITOR'

    return 'approved'
  }
  await expect(createDriverBox(person, 'fake', deps)).rejects.toThrow('administrator changed')
  deps.role = async () => 'ADMINISTRATOR'
  deps.card = async () => {
    deps.boxAccounts = async () => [{ ...account, label: 'new' }]

    return 'approved'
  }
  await expect(createDriverBox(person, 'fake', deps)).rejects.toThrow('changed')
  expect(orders).toEqual([])
})

test('setup failure and join timeout both revoke and destroy, without returning provider details', async () => {
  for (const fail of [true, false]) {
    const { deps, driver, calls, machines } = fixture()

    driver.create = async (input) => {
      await input.ordered?.('m1')
      if (fail) throw new Error('test-join')

      return { machineId: 'm1' }
    }
    await expect(createDriverBox(person, 'fake', deps)).rejects.toThrow('order was cleaned up')
    expect(calls).toContain(`token:${hashDeviceSecret('test-join')}`)
    expect(calls).toContain('destroy:m1')
    expect(await machines.listTeam('team1')).toEqual([])
  }
})

test('pending orders have no state call and temporary tasks are not listed', async () => {
  const { deps, machines } = fixture()

  await machines.insert(machine({ deviceId: undefined, machineId: undefined }))
  await machines.insert(machine({ _id: 'other', sandboxTask: true }))
  expect((await listDriverBoxes(person, 'fake', deps)).boxes).toEqual([
    { provider: 'fake', deviceId: undefined, state: 'starting' },
  ])
})

test('a join binds a single computer to the team and discards a losing concurrent registration', async () => {
  const row = machine({
    deviceId: undefined,
    accountId: 'acct',
    expiresAt: new Date(Date.now() + 60000),
  })
  const device = { label: 'Work', platform: 'linux', joinTokenRef: 'jt1' }
  const credential = { credentialHash: 'hash', credentialIssuedAt: NOW }
  const rows: AgentDevice[] = []
  const { machines } = fixture()

  await machines.insert(row)
  const deps: NonNullable<Parameters<typeof joinDriverMachine>[4]> = {
    enabled: () => true,
    member: async () => true,
    insert: async (userId, d) => {
      rows.push({ ...d, userId, createdAt: NOW, updatedAt: NOW })
    },
    remove: async (_userId, id) => {
      rows.splice(
        rows.findIndex((d) => d.deviceId === id),
        1,
      )
    },
  }

  for (const patch of [
    { endingAt: NOW },
    { expiresAt: new Date(0) },
    { sandboxTask: true as const },
    { joinTokenRef: 'other' },
    { workId: 'work' },
  ])
    expect(
      await joinDriverMachine({ ...row, ...patch }, device, credential, machines, deps),
    ).toBeNull()
  expect(rows).toHaveLength(0)
  const first = await joinDriverMachine(row, device, credential, machines, deps)

  expect(first).toBeTruthy()
  expect(await joinDriverMachine(row, device, credential, machines, deps)).toBeNull()
  expect(rows).toHaveLength(1)
  const joined = rows[0]

  if (!joined || !first) throw new Error('missing computer')
  expect(joined.deviceId).toEqual(first)
  expect(joined.cloudWork).toBeUndefined()
  expect(joined.box).toBeUndefined()
  expect(deviceAccess(joined, 'u1', 'team1')).toBe('owner')
  expect(deviceAccess(joined, 'u1', 'team2')).toBeNull()
  expect(deviceAccess(joined, 'u1', undefined)).toBeNull()
})
