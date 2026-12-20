// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Sandbox } from '@insforge/instabox-sdk'
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { real, useBoxInstabox } from '@/lib/test/doubles/box-instabox'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useModels } from '@/lib/test/doubles/models'

import { boxToolModule } from './boxes'

import type { AgentDevice } from '@/lib/agent/devices/store'

// The agent's Box tools reach only Boxes on the team's own instabox accounts,
// and a Box an agent creates is selected for its conversation.
const teamId = '65f000000000000000000001'
const ctx = {
  userId: 'actor',
  teamId,
  sessionId: 'session',
  locale: 'en',
  turnOrigin: 'user' as 'user' | 'trigger',
  turnHuman: true,
}
const accountId = new ObjectId().toHexString()
let accounts: { id: ObjectId; label: string }[] = []
let role: 'ADMINISTRATOR' | 'MEMBER' = 'ADMINISTRATOR'
let selection: string[] | undefined
let selectAll = false
const calls: unknown[][] = []
const box = (deviceId: string, account?: string) =>
  ({
    deviceId,
    userId: 'actor',
    label: deviceId,
    box: {
      provider: 'instabox',
      teamId,
      createdBy: 'actor',
      sandboxId: `m_${deviceId}`,
      ...(account ? { accountId: account } : {}),
    },
  }) as unknown as AgentDevice
const devices = [box('team-box', accountId), box('nuphos-box')]

useModels({
  teamByosBindings: (() => ({
    findOne: () => Promise.resolve({ instaboxAccounts: accounts }),
  })) as never,
})
useAgentDb({
  agentConversations: (() => ({
    findOne: () =>
      Promise.resolve(
        selection === undefined
          ? null
          : {
              sessionId: 'session',
              teamId,
              credentialAccess: { instaboxAccountIds: selection, allCredentials: selectAll },
            },
      ),
    updateOne: (filter: unknown, update: unknown) => {
      calls.push(['select', filter, update])

      return Promise.resolve({ matchedCount: 0 })
    },
  })) as never,
})
// Every other kind of credential is offered as none.
const offered = () =>
  new Proxy({ instaboxAccounts: [{ accountId }] } as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? [],
  })

useCredentialOptions({ getAgentCredentialOptions: async () => offered() as never })
const installDevices = useAgentDeviceStore({
  getAgentDevice: (_u: string, id: string) =>
    Promise.resolve(devices.find((d) => d.deviceId === id) ?? null),
  listTeamBoxes: () => Promise.resolve(devices),
  revokeAgentDeviceCredential: (_u: string, id: string) => {
    calls.push(['revoke', id])

    return Promise.resolve(false)
  },
  deleteAgentDevice: (_u: string, id: string) => {
    calls.push(['remove', id])

    return Promise.resolve(true)
  },
})

useAgentDevicePresence({
  isDevicePresent: () => Promise.resolve(true),
  waitForPresence: () => Promise.resolve(true),
})
const installBoxes = useBoxInstabox({
  boxState: () => Promise.resolve('running'),
  createBox: (...args: unknown[]) => {
    calls.push(['create', ...args])

    return Promise.resolve(box('new-box', accountId))
  },
  pauseBox: (_u: string, id: string) => {
    calls.push(['pause', id])

    return Promise.resolve(box(id))
  },
  destroyBox: (_u: string, id: string) => {
    calls.push(['destroy', id])

    return Promise.reject(
      new AppError(409, 'box_busy', 'The computer is still pausing. Try again in a minute.'),
    )
  },
})

useBoxInstaboxAccount({
  findInstaboxAccount: () => Promise.resolve({}),
  boxConnection: () => Promise.resolve({ apiKey: 'test' }),
})
useBoxInstaboxLimit({ boxSize: () => Promise.resolve({ vcpus: 2, memMiB: 4096 }) })

const savedDeps = { ...deviceAccessDeps }

beforeEach(() => {
  calls.length = 0
  accounts = [{ id: new ObjectId(accountId), label: 'Team account' }]
  role = 'ADMINISTRATOR'
  selection = undefined
  selectAll = false
  Object.assign(deviceAccessDeps, {
    role: () => Promise.resolve(role),
    findGranted: () => Promise.resolve([]),
    listGranted: () => Promise.resolve([]),
  })
})

afterEach(() => {
  Object.assign(deviceAccessDeps, savedDeps)
})

const handlers = () => answering('approved')

test('a disabled deployment refuses team Box creation and start before storage or provider calls', async () => {
  const savedUrl = config.agent.publicBackendUrl
  const savedInstabox = config.box.instabox
  const order = spyOn(Sandbox, 'create').mockRejectedValue(new Error('unexpected order'))
  const connect = spyOn(Sandbox, 'connect').mockRejectedValue(new Error('unexpected connection'))
  const insert = mock(() => Promise.reject(new Error('unexpected device insert')))

  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = null
  installDevices({ insertBoxAgentDevice: insert })
  installBoxes({ createBox: real.createBox })
  try {
    const result = await Promise.all([
      handlers().create_box!({ label: 'Create', accountId }),
      handlers().update_box!({ label: 'Start', deviceId: 'team-box', action: 'start' }),
    ])

    for (const refusal of result) {
      expect(refusal.isError).toBe(true)
      expect(refusal.content).toEqual([
        { type: 'text', text: 'This computer is unavailable on this server.' },
      ])
    }
    expect(order).not.toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  } finally {
    config.agent.publicBackendUrl = savedUrl
    config.box.instabox = savedInstabox
    order.mockRestore()
    connect.mockRestore()
  }
})

test('lists only Boxes on the team’s instabox accounts', async () => {
  const result = await handlers().list_boxes!({ label: 'List' })

  expect(result.structuredContent).toMatchObject({
    accounts: [{ id: accountId, label: 'Team account' }],
    boxes: [{ deviceId: 'team-box', instaboxAccountId: accountId, state: 'running' }],
  })
})

test('an All selection stored before the account was connected still reaches it', async () => {
  selection = []
  selectAll = true
  const result = await handlers().list_boxes!({ label: 'List' })

  expect(result.structuredContent).toMatchObject({
    accounts: [{ id: accountId, label: 'Team account' }],
    boxes: [{ deviceId: 'team-box' }],
  })
})

test('creates on the only account and selects the Box for this conversation', async () => {
  const result = await handlers().create_box!({ label: 'Create' })

  expect(result.isError).not.toBe(true)
  expect(calls).toEqual([
    ['create', 'actor', teamId, 'Agent Box', { vcpus: undefined, accountId }],
    ['select', { sessionId: 'session', teamId }, expect.anything()],
  ])
  // Selected even when the conversation had no selection yet: the update matches it unfiltered.
  expect(JSON.stringify(calls[1]?.[2])).toContain('"new-box"')
  expect(result.structuredContent).toMatchObject({
    deviceId: 'new-box',
    joined: true,
  })
})

test('creating needs an administrator and a bound account', async () => {
  role = 'MEMBER'
  expect((await handlers().create_box!({ label: 'Create' })).isError).toBe(true)
  role = 'ADMINISTRATOR'
  accounts = []
  expect((await handlers().create_box!({ label: 'Create' })).isError).toBe(true)
  expect(calls).toEqual([])
})

test('a Box on the deployment’s account is out of reach', async () => {
  const refused = await handlers().update_box!({
    label: 'Stop',
    deviceId: 'nuphos-box',
    action: 'stop',
  })

  expect(refused.isError).toBe(true)
  await handlers().update_box!({ label: 'Stop', deviceId: 'team-box', action: 'stop' })
  expect(calls).toEqual([['pause', 'team-box']])
})

test('deleting a Box whose machine is still pausing keeps it usable', async () => {
  const result = await handlers().update_box!({
    label: 'Delete',
    deviceId: 'team-box',
    action: 'delete',
  })

  expect(result.isError).toBe(true)
  // Nothing is revoked or removed, so its host keeps its credential and a later delete finds it.
  expect(calls).toEqual([['destroy', 'team-box']])
})

test('a conversation that selected instabox accounts reaches only those', async () => {
  selection = []
  expect((await handlers().list_boxes!({ label: 'List' })).structuredContent).toMatchObject({
    accounts: [],
    boxes: [],
  })
  expect((await handlers().create_box!({ label: 'Create' })).isError).toBe(true)
  expect(
    (await handlers().update_box!({ label: 'Stop', deviceId: 'team-box', action: 'stop' })).isError,
  ).toBe(true)
  selection = [accountId]
  await handlers().update_box!({ label: 'Stop', deviceId: 'team-box', action: 'stop' })
  expect(calls).toEqual([['pause', 'team-box']])
})

const asked: string[] = []
const card = (answer: 'approved' | 'rejected') => (_: unknown, r: { action: string }) =>
  Promise.resolve(answer).finally(() => asked.push(r.action))
const answering = (answer: 'approved' | 'rejected', c: typeof ctx = ctx) =>
  boxToolModule(c, { publish: async () => {} }, { card: card(answer) }).handlers(c)
const deleteAndCreate = async (run: ReturnType<typeof answering>) => [
  (await run.update_box!({ label: 'Delete', deviceId: 'team-box', action: 'delete' })).isError,
  (await run.create_box!({ label: 'Create' })).isError,
]

test('deleting a Box or creating one waits for a yes on the card; a no reaches no machine', async () => {
  asked.length = 0
  expect(await deleteAndCreate(answering('rejected'))).toEqual([true, true])
  expect(asked).toEqual(['delete', 'create'])
  expect(calls).toEqual([])
})

test('a turn nobody is watching neither deletes nor creates a Box', async () => {
  for (const c of [
    { ...ctx, turnOrigin: 'trigger' as const },
    { ...ctx, turnHuman: false },
  ])
    expect(await deleteAndCreate(answering('approved', c))).toEqual([true, true])
  expect(calls).toEqual([])
})
