// A new piece of work sent to the cloud, from the send to its computer being there: real placement,
// access and session queue, with a real MongoDB and the stand-in provider.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices, getAgentDevice } from '@/lib/agent/devices/store'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { closeDb, connectDb } from '@/lib/db'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { queueForOfflineComputer } from '@/routes/agent/session-queue-offline'

import { cloudMachines } from '../box-drivers/machines'

import { LIMITS, cloudBench } from './bench.fixture'
import { placeInCloud, wakeCloudComputer } from './place'
import { cloudWorkSpans } from './spans'
import { sweepCloudWork } from './sweep'

let bench = cloudBench()

const wake = async (runtimeId: string | undefined) => {
  const ref = parseLocalRuntimeId(runtimeId ?? '')
  const device = ref && (await getAgentDevice(ref.userId, ref.deviceId))

  return device ? wakeCloudComputer(device, bench.deps) : false
}

useBoxWake({ wakeOfflineBox: wake })

describe.skipIf(!process.env.TEST_MONGODB_URI)('work sent to the cloud', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  const redis = config.redis.enabled
  const catalog = {
    access: deviceAccessDeps,
    isMember: async () => true,
    getPresence: async () => null,
    offersMexericaAi: async () => true,
    signInRefused: async () => new Set<string>(),
  }
  const work = () => ({ workId: randomUUID(), teamId, userId })
  const settled = async (runtimeId: string) => {
    for (let i = 0; i < 200; i += 1) {
      if (!(await wake(runtimeId))) return
      await Bun.sleep(5)
    }
    throw new Error('It never arrived')
  }
  const code = (asked: Promise<unknown>) =>
    asked.then(
      () => 'accepted',
      (error: { code: string; details?: { reason?: string } }) =>
        [error.code, error.details?.reason].filter(Boolean).join(':'),
    )

  beforeAll(async () => {
    config.redis.enabled = false
    await connectDb()
  })
  beforeEach(async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    bench = cloudBench()
    bench.limits.set(teamId, LIMITS)
  })
  afterAll(async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    config.redis.enabled = redis
    await closeDb()
  })

  test('opens its conversation there and keeps the message until the computer is on', async () => {
    const { workId } = work()
    const placed = await placeInCloud({ workId, teamId, userId }, bench.deps)

    // Nothing is spent before the send itself is accepted.
    expect(bench.api.calls).toEqual([])
    const [listed] = await listOwnLocalRuntimes(teamId, userId, catalog)

    expect(listed?.id).toBe(placed.runtimeId)
    const offline = await resolveLocalRuntimeEndpoint(
      teamId,
      placed.runtimeId,
      userId,
      'transport',
      catalog,
    ).catch((error: unknown) => error)
    const message = {
      id: randomUUID(),
      role: 'user' as const,
      parts: [{ type: 'text' as const, text: 'Bom dia' }],
    }

    expect(
      await queueForOfflineComputer(offline, {
        teamId,
        body: { id: workId, messages: [message], ...placed },
        conversation: null,
        runOwnerUserId: userId,
        userId,
        streamId: randomUUID(),
        readOnlyResume: false,
        clientView: [message],
        context: { locale: 'pt-BR', localTools: false },
        credentialAccess: undefined,
      }),
    ).toBeNull()
    expect((await listPendingUserMessages(userId, workId)).map(({ id }) => id)).toEqual([
      message.id,
    ])
    expect((await agentConversations().findOne({ sessionId: workId }))?.runtimeId).toBe(
      placed.runtimeId,
    )
    await settled(placed.runtimeId)
    expect(bench.on()).toBe(1)
    expect(bench.api.starts()).toBe(1)
    await clearPendingUserMessages(userId, workId)
  })

  test('asleep, the same computer comes back for the next message', async () => {
    const { runtimeId } = await placeInCloud(work(), bench.deps)

    await wake(runtimeId)
    await settled(runtimeId)
    bench.pass(11)
    await sweepCloudWork(bench.deps)
    expect(bench.on()).toBe(0)
    expect(await wake(runtimeId)).toBe(true)
    await settled(runtimeId)
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('one that cannot start says so once, keeps its place and may be tried later', async () => {
    const { runtimeId } = await placeInCloud(work(), bench.deps)

    bench.holdJoins(true)
    bench.deps.wait = async () => undefined
    expect(await wake(runtimeId)).toBe(true)
    let told = ''

    for (let i = 0; i < 200 && !told; i += 1) {
      const answer = await code(wake(runtimeId))

      if (answer !== 'accepted') told = answer
      await Bun.sleep(5)
    }
    expect(told).toBe('box_unavailable')
    expect(bench.api.starts()).toBe(1)
    expect(bench.api.sandboxes.size).toBe(0)

    bench.holdJoins(false)
    bench.deps.wait = () => Bun.sleep(2)
    bench.pass(2)
    await wake(runtimeId)
    await settled(runtimeId)
    expect(bench.on()).toBe(1)
  })

  test('refused with the reason, before the send and between the send and the start', async () => {
    bench.limits.set(teamId, { ...LIMITS, teamSeconds: 0 })
    expect(await code(placeInCloud(work(), bench.deps))).toBe('box_unavailable:no_plan')
    bench.limits.clear()
    expect(await code(placeInCloud(work(), bench.deps))).toBe('box_unavailable:off')
    expect(await agentDevices().countDocuments({ userId })).toBe(0)

    bench.limits.set(teamId, LIMITS)
    const { runtimeId } = await placeInCloud(work(), bench.deps)

    bench.limits.clear()
    expect(await code(wake(runtimeId))).toBe('box_unavailable:off')
    expect(bench.api.calls).toEqual([])
  })

  test('another team or person cannot place work on it', async () => {
    const { runtimeId } = await placeInCloud(work(), bench.deps)
    const other = new ObjectId().toHexString()
    const resolve = (team: string, person: string) =>
      code(resolveLocalRuntimeEndpoint(team, runtimeId, person, 'transport', catalog))

    expect(await resolve(teamId, userId)).toBe('runtime_offline')
    expect(await resolve(teamId, other)).not.toBe('runtime_offline')
    expect(await resolve(other, userId)).not.toBe('runtime_offline')
  })
})
