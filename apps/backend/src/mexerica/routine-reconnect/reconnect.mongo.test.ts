import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { closeDb, connectDb } from '@/lib/db'

import {
  admitRoutineRecovery,
  decideRoutineReconnect,
  recoveryDeps,
  sweepRoutineReconnects,
  waitingRoutineReconnects,
} from './decide'
import { holdSignedOutRoutine, reconnectDeps } from './state'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { LocalRuntimeCatalogDeps } from '@/lib/claude-code-preview/local-runtime-catalog'

const scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
const deviceId = 'owner-computer'
const runtimeId = localRuntimeId({ userId: scope.userId, provider: 'claude-code', deviceId })
const accountA = 'a0123456789bcdef'
const accountB = 'b0123456789bcdef'
const base = Date.now() - 60 * 60_000
const slot = (minute: number) => new Date(base + minute * 60_000)
const original = { ...reconnectDeps }
const originalFire = recoveryDeps.fire
let presence: LocalRuntimePresence | null
let fires: string[]
let destinations: string[]
let permitted: boolean
let suspended: boolean
let trigger: AgentTrigger & { _id: ObjectId }
let target: AgentConversation

function report(loggedIn: boolean, accountKey?: string) {
  presence = {
    conn: 'test-connection',
    seenAt: Date.now(),
    status: {
      agentInventory: ['claude-code'],
      agents: {
        'claude-code': {
          cli: { installed: true, loggedIn },
          ...(accountKey ? { accountKey } : {}),
        },
      },
    },
  }
}

const device: AgentDevice = {
  userId: scope.userId,
  deviceId,
  label: 'Owner computer',
  platform: 'darwin',
  allowLocalExec: false,
  listsAgents: true,
  createdAt: slot(0),
  updatedAt: slot(0),
}
const catalog: LocalRuntimeCatalogDeps = {
  signInRefused: async () => new Set(),
  access: {
    getDevice: async () => device,
    listDevices: async () => [device],
    listBoxes: async () => [],
    listGranted: async () => [],
    findGranted: async () => [],
    role: async () => (permitted ? 'EDITOR' : null),
  },
  isMember: async () => permitted,
  getPresence: async () => presence,
}

async function missThree() {
  report(true, accountA)
  expect(await holdSignedOutRoutine(trigger, target, slot(1))).toBe(false)
  report(false)
  for (const minute of [2, 3, 4])
    expect(await holdSignedOutRoutine(trigger, target, slot(minute))).toBe(true)
  const [item] = await waitingRoutineReconnects(scope)

  if (!item?.recoveryId) throw new Error('Expected a recovery offer')

  return item.recoveryId
}

const choose = (recoveryId: string, choice: 'run' | 'wait') =>
  decideRoutineReconnect(scope, trigger._id.toHexString(), recoveryId, choice)

const simulatedFire: typeof recoveryDeps.fire = async (claimed, _payload, options) => {
  fires.push(options.fireId!)
  expect(claimed.routineReconnect?.choice).toBe('run')
  expect(options.runKind).toBe('manual')
  expect(options.routineRecovery).toBeTruthy()
  destinations.push(claimed.targetSessionId!)

  return { sessionId: claimed.targetSessionId!, run: Promise.resolve() }
}

async function loseDispatch() {
  const id = await missThree()

  report(true, accountA)
  recoveryDeps.fire = async () => {
    throw new Error('worker stopped before queue accepted')
  }
  expect(await choose(id, 'run')).toEqual({ accepted: true })
  expect(fires).toEqual([])
  expect(await agentTriggers().findOne({ _id: trigger._id })).toMatchObject({
    routineReconnect: { id, choice: 'run', dispatchAfter: expect.any(Date) },
  })
  recoveryDeps.fire = simulatedFire

  return id
}

const releaseDispatchLease = () =>
  agentTriggers().updateOne(
    { _id: trigger._id, 'routineReconnect.dispatchAfter': { $exists: true } },
    { $set: { 'routineReconnect.dispatchAfter': new Date(1) } },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('scheduled routine after reconnecting', () => {
  beforeAll(async () => {
    await connectDb()
    reconnectDeps.runtimes = (team, user) => listOwnLocalRuntimes(team, user, catalog)
    reconnectDeps.blocked = async () => suspended
    reconnectDeps.bypass = async () => false
  })

  beforeEach(async () => {
    await agentTriggers().deleteMany(scope)
    await agentConversations().deleteMany(scope)
    permitted = true
    suspended = false
    fires = []
    destinations = []
    recoveryDeps.fire = simulatedFire
    target = {
      ...scope,
      sessionId: new ObjectId().toHexString(),
      title: 'Internal report',
      generalAccess: 'none',
      credentialAccess: noConversationCredentials(scope.userId),
      runtimeId,
      agentRuntime: 'claude-code',
      createdAt: slot(0),
      lastActiveAt: slot(0),
      firstMessage: '',
      messageCount: 0,
    }
    await agentConversations().insertOne(target)
    trigger = {
      ...scope,
      _id: new ObjectId(),
      configRevision: 1,
      name: 'Internal report',
      triggerType: 'cron',
      enabled: true,
      targetSessionId: target.sessionId,
      createdAt: slot(0),
      updatedAt: slot(0),
      messageTemplate: 'Prepare a private report',
      cronExpression: '* * * * *',
      credentialMode: 'selected',
      executionCredentialAccess: noConversationCredentials(scope.userId),
    }
    await agentTriggers().insertOne(trigger)
  })

  afterAll(async () => {
    Object.assign(reconnectDeps, original)
    recoveryDeps.fire = originalFire
    await agentTriggers().deleteMany(scope)
    await agentConversations().deleteMany(scope)
    await closeDb()
  })

  test('three missed slots, a real signed-out report without an identity, two windows and a re-read after restart', async () => {
    const id = await missThree()
    const saved = await agentTriggers().findOne({ _id: trigger._id })

    expect(saved?.runAnomalies?.map(({ reason }) => reason)).toEqual(
      Array(3).fill('account-disconnected'),
    )
    expect(
      (await waitingRoutineReconnects(scope)).map(({ routineReconnect }) => routineReconnect),
    ).toEqual(['waiting'])
    expect(fires).toEqual([])
    await expect(choose(id, 'run')).rejects.toMatchObject({ status: 409 })
    report(true, accountA)
    expect((await waitingRoutineReconnects(scope))[0]).toMatchObject({
      recoveryId: id,
      routineReconnect: 'ready',
    })
    expect(fires).toEqual([])
    await Promise.all([choose(id, 'run'), choose(id, 'run')])
    expect(fires).toEqual([`routine-reconnect:${id}`])
    expect(await waitingRoutineReconnects(scope)).toEqual([])
    await closeDb()
    await connectDb()
    expect(await choose(id, 'run')).toEqual({ accepted: true })
    expect(fires).toHaveLength(1)
    const admission = await Promise.all(
      Array.from({ length: 2 }, () => admitRoutineRecovery(trigger._id.toHexString(), target, id)),
    )

    expect(admission.filter(Boolean)).toHaveLength(1)
    expect((await agentTriggers().findOne({ _id: trigger._id }))?.runAnomalies).toHaveLength(3)
  })

  test('after restart two sweepers re-deliver a lost choice to the bound conversation only once', async () => {
    const id = await loseDispatch()
    const { _id: _fixtureId, ...neighbor } = (await agentConversations().findOne({
      sessionId: target.sessionId,
    }))!

    await agentConversations().insertOne({ ...neighbor, sessionId: `${target.sessionId}-other` })
    await closeDb()
    await connectDb()
    await releaseDispatchLease()
    await Promise.all([sweepRoutineReconnects(), sweepRoutineReconnects(), choose(id, 'run')])
    expect(fires).toEqual([`routine-reconnect:${id}`])
    expect(destinations).toEqual([target.sessionId])
    const admissions = await Promise.all([
      admitRoutineRecovery(trigger._id.toHexString(), target, id),
      admitRoutineRecovery(trigger._id.toHexString(), target, id),
      admitRoutineRecovery(
        trigger._id.toHexString(),
        { ...target, sessionId: `${target.sessionId}-other` },
        id,
      ),
    ])

    expect(admissions.filter(Boolean)).toEqual([{ runtimeId, accountKey: accountA }])
    expect((await releaseDispatchLease()).matchedCount).toBe(0)
    await sweepRoutineReconnects()
    expect(fires).toHaveLength(1)
  })

  test.each(['account', 'revoked', 'paused', 'newer slot', 'package', 'expired'] as const)(
    'a lost choice never comes back after %s',
    async (change) => {
      const id = await loseDispatch()

      if (change === 'account') report(true, accountB)
      if (change === 'revoked') permitted = false
      if (change === 'paused')
        await agentTriggers().updateOne({ _id: trigger._id }, { $set: { enabled: false } })
      if (change === 'newer slot')
        expect(await holdSignedOutRoutine(trigger, target, slot(5))).toBe(false)
      if (change === 'package')
        await agentTriggers().updateOne(
          { _id: trigger._id },
          { $set: { packageConnections: ['gmail'] } },
        )
      if (change === 'expired')
        await agentTriggers().updateOne(
          { _id: trigger._id },
          { $set: { 'routineReconnect.dispatchUntil': new Date(1) } },
        )
      await releaseDispatchLease()
      await sweepRoutineReconnects()
      expect(fires).toEqual([])
      report(true, accountA)
      permitted = true
      await agentTriggers().updateOne(
        { _id: trigger._id },
        {
          $set: { enabled: true, 'routineReconnect.dispatchUntil': new Date(Date.now() + 60_000) },
          $unset: { packageConnections: '', routineConnection: '' },
        },
      )
      expect((await releaseDispatchLease()).matchedCount).toBe(0)
      await sweepRoutineReconnects()
      expect(await admitRoutineRecovery(trigger._id.toHexString(), target, id)).toBeUndefined()
      expect(fires).toEqual([])
    },
  )

  test('a redelivered missed slot stays missed after reconnecting and never runs automatically', async () => {
    const id = await missThree()

    report(true, accountA)
    expect(await holdSignedOutRoutine(trigger, target, slot(4))).toBe(true)
    const current = await agentTriggers().findOne({ _id: trigger._id })

    expect(await holdSignedOutRoutine(current!, target, slot(4))).toBe(true)
    expect((await waitingRoutineReconnects(scope))[0]).toMatchObject({
      recoveryId: id,
      routineReconnect: 'ready',
    })
    expect(fires).toEqual([])
  })

  test('waiting has no side effect and further missed slots in this revision do not reopen the choice', async () => {
    const id = await missThree()

    report(true, accountB)
    expect((await waitingRoutineReconnects(scope))[0]?.routineReconnect).toBe('check')
    await expect(choose(id, 'run')).rejects.toMatchObject({ status: 409 })
    expect(await choose(id, 'wait')).toEqual({ accepted: true })
    expect(await holdSignedOutRoutine(trigger, target, slot(5))).toBe(false)
    report(false)
    expect(await holdSignedOutRoutine(trigger, target, slot(6))).toBe(true)
    expect(await waitingRoutineReconnects(scope)).toEqual([])
    expect(fires).toEqual([])
  })

  test('a newer dispatch supersedes an unanswered offer and a later outage uses the new account', async () => {
    const oldId = await missThree()

    report(true, accountB)
    expect(await holdSignedOutRoutine(trigger, target, slot(5))).toBe(false)
    expect(await waitingRoutineReconnects(scope)).toEqual([])
    report(false)
    expect(await holdSignedOutRoutine(trigger, target, slot(6))).toBe(true)
    report(true, accountA)
    const [current] = await waitingRoutineReconnects(scope)

    expect(current?.recoveryId).toBeDefined()
    expect(current?.recoveryId).not.toBe(oldId)
    expect(current?.routineReconnect).toBe('check')
    await expect(choose(oldId, 'run')).rejects.toMatchObject({ status: 409 })
    report(true, accountB)
    expect((await waitingRoutineReconnects(scope))[0]?.routineReconnect).toBe('ready')
    expect(await choose(current!.recoveryId!, 'run')).toEqual({ accepted: true })
  })

  test('when the former account was never observed, signed in alone cannot authorize a recovery', async () => {
    report(false)
    expect(await holdSignedOutRoutine(trigger, target, slot(2))).toBe(true)
    report(true, accountA)
    const [item] = await waitingRoutineReconnects(scope)

    expect(item?.routineReconnect).toBe('check')
    await expect(choose(item!.recoveryId!, 'run')).rejects.toMatchObject({ status: 409 })
    expect(fires).toEqual([])
  })

  test('a connector added to the destination blocks recovery even when the schedule snapshot is empty', async () => {
    const id = await missThree()

    report(true, accountA)
    expect((await waitingRoutineReconnects(scope))[0]?.routineReconnect).toBe('ready')
    await agentConversations().updateOne(
      { sessionId: target.sessionId },
      { $set: { 'credentialAccess.mcpServerIds': ['added-now'] } },
    )
    expect((await waitingRoutineReconnects(scope))[0]?.routineReconnect).toBe('check')
    await expect(choose(id, 'run')).rejects.toMatchObject({ status: 409 })
    expect(fires).toEqual([])
  })

  test('a queued recovery rechecks sharing and connector access at start', async () => {
    const id = await missThree()

    report(true, accountA)
    expect(await choose(id, 'run')).toEqual({ accepted: true })
    await agentConversations().updateOne(
      { sessionId: target.sessionId },
      { $set: { participantIds: ['another-user'] } },
    )
    expect(await admitRoutineRecovery(trigger._id.toHexString(), target, id)).toBeUndefined()
    await agentConversations().updateOne(
      { sessionId: target.sessionId },
      {
        $unset: { participantIds: '' },
        $set: { 'credentialAccess.personalCredentialIds': ['gmail'] },
      },
    )
    expect(await admitRoutineRecovery(trigger._id.toHexString(), target, id)).toBeUndefined()
  })

  test('a queued run with evidence it already began cannot acquire a new recovery', async () => {
    report(false)
    await agentTriggers().updateOne(
      { _id: trigger._id },
      {
        $set: {
          runAnomalies: [
            {
              id: `scheduled:${slot(2).toISOString()}`,
              at: slot(2),
              kind: 'scheduled',
              reason: 'cut-off-after-tools',
            },
          ],
        },
      },
    )
    expect(await holdSignedOutRoutine(trigger, target, slot(2))).toBe(true)
    expect(await waitingRoutineReconnects(scope)).toEqual([])
    expect((await agentTriggers().findOne({ _id: trigger._id }))?.runAnomalies?.[0]?.reason).toBe(
      'cut-off-after-tools',
    )
  })

  test.each([
    'pause',
    'edit',
    'suspend',
    'revoke',
    'next schedule',
    'delete',
    'shared',
    'legacy access',
    'external',
  ] as const)('%s closes the offer', async (event) => {
    const id = await missThree()

    report(true, accountA)
    if (event === 'pause')
      await agentTriggers().updateOne({ _id: trigger._id }, { $set: { enabled: false } })
    if (event === 'edit')
      await agentTriggers().updateOne({ _id: trigger._id }, { $inc: { configRevision: 1 } })
    if (event === 'suspend') suspended = true
    if (event === 'revoke') permitted = false
    if (event === 'next schedule')
      expect(await holdSignedOutRoutine(trigger, target, slot(6))).toBe(false)
    if (event === 'delete') await agentTriggers().deleteOne({ _id: trigger._id })
    if (event === 'shared')
      await agentConversations().updateOne(
        { sessionId: target.sessionId },
        { $set: { generalAccess: 'view' } },
      )
    if (event === 'legacy access')
      await agentConversations().updateOne(
        { sessionId: target.sessionId },
        { $unset: { generalAccess: '' } },
      )
    if (event === 'external')
      await agentConversations().updateOne(
        { sessionId: target.sessionId },
        { $set: { external: 'slack' } },
      )
    expect(await waitingRoutineReconnects(scope)).toEqual([])
    await expect(choose(id, 'run')).rejects.toMatchObject({ status: 409 })
    expect(fires).toEqual([])
  })
})
