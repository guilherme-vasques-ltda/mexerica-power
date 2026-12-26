// The phones of a blocked account, against a real MongoDB with made-up people: no notice reaches
// them, and lifting the block finds them registered as they were.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { blockAccount, unblockAccount } from '@/mexerica/account-block'
import { createNoticePush } from '@/mexerica/notice-push'

import { createComputerAlerts } from './computer-alerts'
import { pushDeviceStore } from './devices'
import { liveActivityDeps, recordLiveActivityState } from './live-activities'
import { LIVE_ACTIVITY_IDLE_S, sweepIdleLiveActivities } from './live-activity-idle'
import { createTurnNotifier } from './notify'

import type { ApnsRequest } from './apns'
import type { LiveActivityDeps } from './live-activities'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const tag = randomBytes(5).toString('hex')
const people = [new ObjectId(), new ObjectId()]
const [anaId, brunoId] = people.map((id) => id.toHexString()) as [string, string]
const phone = (userId: string) => `${userId === anaId ? 'ana' : 'bruno'}-${tag}`
const users = () => db().collection<Record<string, unknown>>('users')

const session = (name: string) => `${name}-${tag}`

async function clean() {
  await db()
    .collection('push_live_activity_sessions')
    .deleteMany({ sessionId: { $in: [session('one'), session('two')] } })
  await users().deleteMany({ _id: { $in: people } })
  await db()
    .collection('push_devices')
    .deleteMany({ userId: { $in: [anaId, brunoId] } })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the phones of a blocked account', () => {
  beforeAll(async () => {
    await connectDb()
    await clean()
    const at = new Date('2026-01-01T00:00:00Z')

    await users().insertMany(
      people.map((_id, index) => ({
        _id,
        email: `f${index}.${tag}@example.test`,
        name: `P${index}`,
        username: `f${index}-${tag}`,
        avatarURL: '',
        createdAt: at,
        updatedAt: at,
      })),
    )
    for (const userId of [anaId, brunoId])
      await pushDeviceStore.register(userId, {
        token: phone(userId),
        deviceId: phone(userId),
        platform: 'ios',
        environment: 'sandbox',
      })
  })
  afterAll(async () => {
    await clean()
    await closeDb()
  })

  /** Which phones hear of a watched conversation, a computer and a notice, each told to both people. */
  async function heard() {
    const phones: string[] = []
    const sender = {
      credentials: () => ({}) as never,
      send: async (_credentials: unknown, request: { deviceToken: string }) => {
        phones.push(request.deviceToken)

        return { status: 200 }
      },
      devices: pushDeviceStore,
      now: () => 0,
    }
    const computer = createComputerAlerts({ ...sender, subscribed: async () => true })
    const notice = createNoticePush({
      ...sender,
      fcmProject: () => null,
      sendFcm: async () => ({ status: 200, deadToken: false }),
    })
    const turns = createTurnNotifier({
      ...sender,
      conversation: async () => null,
      proposedPlanNumber: async () => null,
      unreadCount: async () => 0,
      canRead: async () => true,
      schedule: () => undefined,
    })
    const told = { computer: [] as string[], notice: [] as string[], nudge: [] as string[] }

    for (const userId of [anaId, brunoId]) {
      await computer(userId, { deviceId: 'pc', state: 'offline', title: 'T', body: 'B' })
      told.computer.push(...phones.splice(0))
      await notice(userId, {
        kind: 'test',
        about: 'review',
        teamId: 'team-1',
        key: 'k',
        alert: () => ({ title: 'T', body: 'B' }),
      })
      told.notice.push(...phones.splice(0))
      await turns.nudge(userId, {
        title: 'T',
        body: 'B',
        sessionId: 's',
        teamId: 'team-1',
        kind: 'review',
      })
      told.nudge.push(...phones.splice(0))
    }

    return told
  }

  test('hear nothing until the block is lifted, and nobody else goes quiet', async () => {
    const both = [phone(anaId), phone(brunoId)]
    const other = [phone(brunoId)]

    expect(await heard()).toEqual({ computer: both, notice: both, nudge: both })
    await blockAccount(anaId)
    expect(await heard()).toEqual({ computer: other, notice: other, nudge: other })
    await unblockAccount(anaId)
    expect(await heard()).toEqual({ computer: both, notice: both, nudge: both })
  })
  test('the live card on the lock screen stops, takes nothing new and ends without a title', async () => {
    const sent: ApnsRequest[] = []
    const deps: LiveActivityDeps = {
      ...liveActivityDeps,
      credentials: () => ({}) as never,
      send: async (_credentials, request) => {
        sent.push(request)

        return { status: 200 }
      },
      conversation: async (sessionId) =>
        ({ sessionId, title: 'Secret', teamId: 't', watcherIds: [anaId, brunoId] }) as never,
      canRead: async () => true,
      mayRing: async () => true,
      schedule: () => undefined,
    }
    const to = () =>
      sent
        .splice(0)
        .map((request) => request.deviceToken)
        .sort((a, b) => a.localeCompare(b))
    const run = (name: string, phase: string) =>
      recordLiveActivityState(deps, session(name), {
        schemaVersion: 2,
        state: phase === 'idle' ? 'idle' : 'active',
        phase,
      } as SessionExecutionState)
    const cards = [anaId, brunoId].map((userId) => `card-${phone(userId)}`)
    const other = cards.slice(1)

    for (const [index, userId] of [anaId, brunoId].entries())
      await deps.liveActivities.addToken(
        session('one'),
        {
          token: cards[index]!,
          userId,
          deviceId: phone(userId),
          environment: 'sandbox',
        },
        { teamId: 't', title: 'Secret' },
      )
    await run('one', 'running_tools')
    expect(to()).toEqual(cards)

    await blockAccount(anaId)
    await run('two', 'running_tools')
    expect(to()).toEqual(other)
    await run('one', 'idle')
    await run('two', 'idle')
    expect(to()).toEqual([...other, ...other])

    await sweepIdleLiveActivities({
      ...deps,
      now: () => Date.now() + (LIVE_ACTIVITY_IDLE_S + 60) * 1000,
    })
    const ended = sent.filter((request) => cards.includes(request.deviceToken))

    expect(ended.map((request) => request.deviceToken).sort((a, b) => a.localeCompare(b))).toEqual(
      cards,
    )
    expect(
      ended
        .filter((request) => JSON.stringify(request.payload).includes('Secret'))
        .map((request) => request.deviceToken),
    ).toEqual(other)
    await unblockAccount(anaId)
  })
})
