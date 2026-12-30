// Which computers the plan rule covers, and what the server holds for one, as they are stored.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { planDevices } from './store'
import { boxWork } from './work'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

const database = Boolean(process.env.TEST_MONGODB_URI)
const plan = new ObjectId()
const free = new ObjectId()
const userId = randomUUID()
const { defaultVcpuLimit, defaultMonthlyHours } = config.box
const NOW = Date.UTC(2026, 11, 30, 11, 57)

async function insert(teamId: ObjectId, box: Partial<AgentDeviceBox> = {}): Promise<AgentDevice> {
  const deviceId = randomUUID()
  const at = new Date()
  const device: AgentDevice = {
    userId,
    deviceId,
    label: 'Box',
    platform: 'linux',
    allowLocalExec: true,
    createdAt: at,
    updatedAt: at,
    box: { provider: 'instabox', teamId: teamId.toHexString(), sandboxId: deviceId, ...box },
  }

  // A row still being ordered has no `sandboxId` at all.
  await agentDevices().insertOne({ ...device }, { ignoreUndefined: true })

  return device
}

describe.if(database)('computers on a plan, as stored', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertMany([{ _id: plan, boxVcpuLimit: 4 }, { _id: free }] as never)
  })

  afterAll(async () => {
    Object.assign(config.box, { defaultVcpuLimit, defaultMonthlyHours })
    await teams().deleteMany({ _id: { $in: [plan, free] } })
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ userId })
    await agentTriggers().deleteMany({ userId })
    await closeDb()
  })

  test('only the plan on the deployment’s account, never the free one or the team’s own', async () => {
    const mine = await insert(plan)
    const gratis = await insert(free)
    const others = [
      gratis,
      await insert(plan, { accountId: 'account' }),
      await insert(plan, { sandboxId: undefined }),
      await insert(plan, { provider: 'stock' }),
    ]
    const covered = async () => new Set((await planDevices()).map(({ deviceId }) => deviceId))

    Object.assign(config.box, { defaultVcpuLimit: 2, defaultMonthlyHours: 10 })
    const withFree = await covered()

    expect(withFree.has(mine.deviceId)).toBe(true)
    for (const { deviceId } of others) expect(withFree.has(deviceId)).toBe(false)
    // Without a free allowance no team has a free computer.
    Object.assign(config.box, { defaultMonthlyHours: undefined })
    expect((await covered()).has(gratis.deviceId)).toBe(true)
  })

  test('a schedule about to fire on any of its agents keeps it on', async () => {
    const device = await insert(plan)
    const sessionId = randomUUID()
    const runtimeId = localRuntimeId({ ...device, provider: 'codex' })

    expect(await boxWork(device, NOW)).toBeUndefined()
    await agentConversations().insertOne({ userId, sessionId, runtimeId } as never)
    await agentTriggers().insertOne({
      userId,
      teamId: plan.toHexString(),
      targetSessionId: sessionId,
      triggerType: 'cron',
      cronExpression: '0 12 * * *',
      timeZone: 'UTC',
      enabled: true,
    } as never)
    expect(await boxWork(device, NOW)).toBe('schedule')
    expect(await boxWork(device, NOW - 60 * 60_000)).toBeUndefined()
  })

  test('a card the person can still answer keeps it on, one already ended does not', async () => {
    const device = await insert(plan)
    const sessionId = randomUUID()
    const runtimeId = localRuntimeId({ ...device, provider: 'codex' })

    await agentConversations().insertOne({ userId, sessionId, runtimeId } as never)
    for (const [status, work] of [
      ['waiting', 'approval'],
      ['timed_out', 'approval'],
      ['finished', undefined],
      ['answered', undefined],
    ] as const) {
      await agentConversations().updateOne(
        { sessionId },
        { $set: { approvalCards: [{ status }] as never } },
      )
      expect(await boxWork(device, NOW)).toBe(work as never)
    }
  })
})
