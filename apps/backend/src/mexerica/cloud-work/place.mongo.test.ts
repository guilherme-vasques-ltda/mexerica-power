// A new piece of work sent to the cloud, from the send to its computer being there: real placement,
// access and session queue, with a real MongoDB and the stand-in provider.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { canOpenDevice, deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices, getAgentDevice } from '@/lib/agent/devices/store'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { openRuntimeDesktop } from '@/lib/claude-code-preview/runtime-desktop'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useTeamScope } from '@/lib/test/doubles/team-scope'
import { queueForOfflineComputer } from '@/routes/agent/session-queue-offline'

import { cloudMachines, mongoCloudMachineStore } from '../box-drivers/machines'
import { projects } from '../projects/store'

import { LIMITS, cloudBench } from './bench.fixture'
import { endCloudWork } from './computer'
import * as depsModule from './deps'
import { joinCloudMachine, readyCloudDevice } from './device'
import { wakeForFiles } from './open-files'
import { placeInCloud, wakeCloudComputer } from './place'
import { cloudWorkSpans } from './spans'
import { sweepCloudWork } from './sweep'

import type { AgentConversation } from '@/lib/agent/db'

let bench = cloudBench()

const wake = async (runtimeId: string | undefined, _admit?: unknown, askedAt = bench.now()) => {
  const ref = parseLocalRuntimeId(runtimeId ?? '')
  const device = ref && (await getAgentDevice(ref.userId, ref.deviceId))

  return device ? wakeCloudComputer(device, bench.deps, askedAt) : false
}

useBoxWake({ wakeOfflineBox: wake })
const installAuth = useAuthMiddleware({})
const installTeam = useTeamScope({})
const installRuntime = useClaudeCodePreviewRuntime({})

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
  const starting = { open: true as const, readyAt: { $exists: false } }
  const settled = async (runtimeId: string) => {
    for (let i = 0; i < 200; i += 1) {
      if (!(await wake(runtimeId)) && !(await cloudWorkSpans().findOne(starting))) return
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
    await seedActiveTeam(teamId, userId)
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
    await removeTestTeam(teamId)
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

  test('the Desktop cloud route admits once, with no fallback to a local runtime', async () => {
    installAuth({
      requireAuth: async (c, next) => {
        c.set('userId', userId)
        c.set('sessionId', 'signed-in-app')
        await next()
      },
    })
    installTeam({ resolveVerifiedTeamId: () => Promise.resolve(teamId) })
    installRuntime({
      resolveConversationChatRuntime: (_, __, selection) => {
        expect(selection?.runtime).toBe('pi')
        expect(selection?.runtimeId).toBeDefined()

        return Promise.reject(
          new AppError(409, 'runtime_offline', 'Starting', {
            runtimeId: selection?.runtimeId,
            runtimeLabel: 'Mexerica Cloud',
          }),
        )
      },
    })
    const deps = spyOn(depsModule, 'cloudWorkDeps').mockImplementation(() => bench.deps)
    const { workId: id } = work()
    const projectId = randomUUID()
    const message = { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'New work' }] }

    try {
      await projects().insertOne({
        _id: projectId,
        teamId,
        name: 'Cloud project',
        folder: 'Mexerica/cloud-project',
        repos: [],
        instructions: '',
        visibility: 'private',
        memberIds: [],
        createdBy: userId,
        revision: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await import('@/routes/agent/routes-chat-post')
      const { agent } = await import('@/routes/agent/router')
      const app = new Hono().route('/agent', agent).onError(errorHandler)
      const send = (place?: string, expectedUserId = userId) =>
        app.request('/agent/cloud-work/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            id,
            expectedUserId,
            teamId,
            place,
            messages: [message],
            mexericaProjectId: projectId,
            sendOnce: true,
            clientCapabilities: { serverQueue: true },
          }),
        })

      expect((await send()).status).toBe(400)
      expect((await send('cloud', 'another-user')).status).toBe(403)
      expect(bench.api.calls).toEqual([])
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await send('cloud')

        expect(response.status).toBe(202)
        expect(await response.json()).toEqual({ status: 'accepted', messageId: message.id })
      }
      const conversation = await agentConversations().findOne({ sessionId: id, userId, teamId })

      expect(conversation?.runtimeId).toBeDefined()
      expect(conversation?.mexericaProjectId).toBe(projectId)
      await settled(conversation!.runtimeId!)
      expect(bench.api.starts()).toBe(1)
      expect((await listPendingUserMessages(userId, id)).map((entry) => entry.id)).toEqual([
        message.id,
      ])
      await clearPendingUserMessages(userId, id)
    } finally {
      await projects().deleteOne({ _id: projectId })
      deps.mockRestore()
      installRuntime()
      installTeam()
      installAuth()
    }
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

  test('opening a file wakes it, for its own person in its conversation, within its hours', async () => {
    const { workId } = work()
    const { runtimeId } = await placeInCloud({ workId, teamId, userId }, bench.deps)
    let asked = 0
    const ready = async () => {
      asked += 1

      return asked > 2
    }
    const open = (who = {}) =>
      wakeForFiles({ teamId, userId, runtimeId, sessionId: workId, ...who }, bench.deps, ready)

    await wake(runtimeId)
    await settled(runtimeId)
    bench.pass(11)
    await sweepCloudWork(bench.deps)
    // None of its conversations yet, and then others'.
    await open()
    const elsewhere = randomUUID()
    const row = { teamId, userId, title: '', firstMessage: '', messageCount: 1 }

    await agentConversations().insertMany([
      { ...row, sessionId: workId, runtimeId },
      { ...row, sessionId: elsewhere, runtimeId: 'another' },
    ] as AgentConversation[])
    await open({ sessionId: elsewhere })
    await open({ userId: new ObjectId().toHexString() })
    await open({ teamId: new ObjectId().toHexString() })
    expect(bench.on()).toBe(0)
    bench.limits.set(teamId, { ...LIMITS, teamSeconds: 0 })
    expect(await code(open())).toBe('box_unavailable:no_hours')
    bench.limits.set(teamId, LIMITS)
    await open()
    expect(bench.on()).toBe(1)
    expect(bench.online.size).toBe(1)
    // Connected, its agent may still take a moment.
    expect(asked).toBe(3)
    await settled(runtimeId)
    bench.pass(11)
    await sweepCloudWork(bench.deps)
    expect(bench.on()).toBe(0)
  })

  for (const stopping of [0, 50, 90])
    test(`cannot join, ${String(stopping)} s to stop: one start per message, then its sender is told`, async () => {
      const { runtimeId } = await placeInCloud(work(), bench.deps)

      await wake(runtimeId)
      await settled(runtimeId)
      bench.pass(11)
      await sweepCloudWork(bench.deps)
      bench.holdJoins(true)
      bench.deps.wait = async () => {
        bench.pass(2 / 60)
      }
      const pause = bench.driver.pause!

      bench.driver.pause = async (machine) => {
        await pause(machine)
        bench.pass(stopping / 60)
      }
      const before = bench.api.starts()
      const ask = async () => {
        const sent = bench.now()

        for (let i = 0; i < 100; i += 1) {
          const answer = await code(wake(runtimeId, undefined, sent))

          if (answer !== 'accepted') return answer
          await Bun.sleep(20)
          bench.pass(0.5)
        }

        return 'never told'
      }

      expect(await ask()).toBe('box_unavailable')
      expect(bench.api.starts() - before).toBe(1)
      // Nobody's message: a look at its status starts nothing either.
      const device = (await getAgentDevice(userId, parseLocalRuntimeId(runtimeId)!.deviceId))!

      expect(await wakeCloudComputer(device, bench.deps)).toBe(false)
      expect(bench.api.starts() - before).toBe(1)

      bench.pass(1)
      bench.holdJoins(false)
      await wake(runtimeId)
      await settled(runtimeId)
      expect(bench.on()).toBe(1)
      expect(bench.api.sandboxes.size).toBe(1)
    })

  test('left halfway by a lost server, what waits is told and it stays off', async () => {
    const { runtimeId } = await placeInCloud(work(), bench.deps)

    await wake(runtimeId)
    await settled(runtimeId)
    bench.pass(11)
    await sweepCloudWork(bench.deps)
    bench.holdJoins(true)
    bench.deps.wait = () => new Promise(() => undefined)
    bench.deps.busy = async () => true
    const sent = bench.now()

    await wake(runtimeId)
    bench.pass(26)
    await sweepCloudWork(bench.deps)
    expect(bench.on()).toBe(0)
    expect(await code(wake(runtimeId, undefined, sent))).toBe('box_unavailable')
  })

  test('someone who left the team with a message waiting is told, and nothing starts', async () => {
    const { runtimeId } = await placeInCloud(work(), bench.deps)

    bench.outside.add(userId)
    expect(await code(wake(runtimeId))).toBe('box_unavailable:off')
    expect(bench.api.calls).toEqual([])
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
    const { deviceId } = parseLocalRuntimeId(runtimeId)!

    expect(await canOpenDevice(userId, deviceId, userId, teamId)).toBe(true)
    expect(await canOpenDevice(userId, deviceId, userId, other)).toBe(false)
    const presence = { get: async () => ({ status: { desktopOpen: true, desktops: [] } }) }
    let opens = 0
    const open = (team: string) =>
      openRuntimeDesktop(
        team,
        userId,
        { runtimeId },
        { presence: presence as never, open: (async () => ++opens) as never },
      ).then(
        ({ display }) => display,
        (error: { status: number }) => error.status,
      )

    // A person can send work, but even the owner cannot open the cloud desktop.
    expect(await open(teamId)).toBe(404)
    expect(await open(other)).toBe(404)
    expect(opens).toBe(0)
  })

  test('a late join of a machine that ended leaves the new one its credential', async () => {
    const own = work()
    const now = bench.now()
    const [old, fresh] = [randomUUID(), randomUUID()]
    const row = (id: string) => ({
      ...own,
      _id: id,
      createdBy: userId,
      provider: 'boat',
      ephemeral: false,
      createdAt: now,
    })
    const join = (id: string, credentialHash: string) =>
      joinCloudMachine(
        id,
        userId,
        { platform: 'linux' },
        { credentialHash, credentialIssuedAt: now },
      )
    const machines = mongoCloudMachineStore()

    await bench.machines.insert(row(old))
    await readyCloudDevice(own, now)
    // Between the old one taking the computer and being linked, the new one takes its place.
    const late = await joinCloudMachine(
      old,
      userId,
      { platform: 'linux' },
      { credentialHash: `old-${old}`, credentialIssuedAt: now },
      {
        ...machines,
        setDevice: async (...args) => {
          await machines.remove(old)
          await machines.insert(row(fresh))
          await readyCloudDevice(own, now)
          expect(await join(fresh, `new-${fresh}`)).not.toBeNull()

          return machines.setDevice(...args)
        },
      },
    )

    expect(late).toBeNull()
    expect((await agentDevices().findOne({ userId }))?.credentialHash).toBe(`new-${fresh}`)
  })

  test('deleted by its person, its machine and disk go too', async () => {
    const own = work()
    const { runtimeId } = await placeInCloud(own, bench.deps)

    await wake(runtimeId)
    await settled(runtimeId)
    for (const other of [
      { ...own, teamId: 'other' },
      { ...own, userId: 'other' },
    ])
      await endCloudWork(other, bench.deps)
    expect(bench.on()).toBe(1)
    await endCloudWork(own, bench.deps)
    expect(await agentDevices().countDocuments({ userId })).toBe(0)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await cloudMachines().countDocuments()).toBe(0)
  })
})
