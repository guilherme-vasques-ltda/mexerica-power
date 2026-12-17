import { describe, expect, test } from 'bun:test'

import { readBoxMetrics } from '@/lib/agent/devices/box-metrics'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import {
  desktopFrameSchema,
  localRuntimeStatusSchema,
} from '@/lib/agent/devices/local-runtime/protocol'
import { isRuntimeRefusal } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'

import { assertMachineMemoryRoom, machineMemoryRefusal } from './admission'
import { DEFAULT_MEMORY_LIMIT, memoryLimitSchema } from './limit'
import { setComputerMemoryLimit } from './routes'
import { machineMemoryFields } from './view'

import type { MemoryLimitDeps } from './routes'

const GB = 1024 ** 3
const runtimeId = 'local_user-1_device-1'

function metrics(usedGb: number, sessions?: { label: string; bytes: number }[]) {
  return {
    sampledAt: new Date().toISOString(),
    cpuPercent: 20,
    memory: { used: usedGb * GB, total: 16 * GB },
    disk: { used: 10 * GB, total: 100 * GB },
    ...(sessions ? { sessions } : {}),
  }
}

async function presenceWith(
  status: Record<string, unknown>,
  reading: ReturnType<typeof metrics> | null,
  receivedAgoMs = 0,
) {
  const presence = createMemoryPresenceStore()
  const parsed = localRuntimeStatusSchema.parse({ agents: {}, localMetrics: true, ...status })

  await presence.put('user-1', 'device-1', {
    conn: 'c1',
    seenAt: Date.now(),
    status: parsed,
    ...(reading ? { metrics: reading, metricsReceivedAt: Date.now() - receivedAgoMs } : {}),
  })

  return (userId: string, deviceId: string) =>
    readBoxMetrics(userId, deviceId, false, { presence, bus: createLocalTunnelBus() })
}

describe('memory limit contract', () => {
  test('a limit stays between 70% and 95%', () => {
    expect(memoryLimitSchema.safeParse({ enabled: true, percent: 69 }).success).toBe(false)
    expect(memoryLimitSchema.safeParse({ enabled: true, percent: 96 }).success).toBe(false)
    expect(memoryLimitSchema.safeParse({ enabled: true, percent: 70 }).success).toBe(true)
    expect(memoryLimitSchema.safeParse({ enabled: false, percent: 95 }).success).toBe(true)
    expect(DEFAULT_MEMORY_LIMIT).toEqual({ enabled: true, percent: 90 })
  })

  test('an older host reports no limit and gets the default, which it cannot change', () => {
    const status = localRuntimeStatusSchema.parse({ agents: {} })

    expect(status.memoryLimit).toBeUndefined()
    expect(machineMemoryFields(status.memoryLimit, { used: 15, total: 16 }, true)).toEqual({
      memoryLimit: DEFAULT_MEMORY_LIMIT,
      memoryLimitAdjustable: false,
      memoryPercent: 93.8,
      memoryBlocked: true,
    })
  })

  test('a newer host reports its own limit; a broken one is dropped, not fatal', () => {
    expect(
      localRuntimeStatusSchema.parse({ agents: {}, memoryLimit: { enabled: true, percent: 80 } })
        .memoryLimit,
    ).toEqual({ enabled: true, percent: 80 })
    expect(
      localRuntimeStatusSchema.parse({ agents: {}, memoryLimit: { enabled: true, percent: 99 } })
        .memoryLimit,
    ).toBeUndefined()
  })

  test('metrics carry what uses the most memory, and an older host sends none', () => {
    const withSessions = desktopFrameSchema.parse({
      t: 'metrics',
      metrics: metrics(8, [{ label: 'codex', bytes: GB }]),
    })
    const without = desktopFrameSchema.parse({ t: 'metrics', metrics: metrics(8) })
    const broken = desktopFrameSchema.parse({
      t: 'metrics',
      metrics: metrics(8, [{ label: 'codex', bytes: -1 }]),
    })

    expect(withSessions.t === 'metrics' && withSessions.metrics.sessions).toEqual([
      { label: 'codex', bytes: GB },
    ])
    expect(without.t === 'metrics' && without.metrics.sessions).toBeUndefined()
    expect(broken.t === 'metrics' && broken.metrics.sessions).toBeUndefined()
  })
})

describe('the devices list shows the machine RAM', () => {
  test('a live reading above the limit is blocked', async () => {
    const read = await presenceWith({}, metrics(15))

    expect(await read('user-1', 'device-1')).toMatchObject({
      metricsStatus: 'live',
      memoryPercent: 93.8,
      memoryBlocked: true,
      memoryLimitAdjustable: false,
    })
  })

  test('a stale reading never blocks, and a host still waiting shows its limit', async () => {
    const stale = await presenceWith({}, metrics(15), 30_000)
    const waiting = await presenceWith({ memoryLimit: { enabled: true, percent: 80 } }, null)

    expect(await stale('user-1', 'device-1')).toMatchObject({
      metricsStatus: 'stale',
      memoryBlocked: false,
    })
    expect(await waiting('user-1', 'device-1')).toMatchObject({
      metricsStatus: 'waiting',
      memoryLimit: { enabled: true, percent: 80 },
      memoryLimitAdjustable: true,
      memoryPercent: null,
      memoryBlocked: false,
    })
  })
})

describe('a new session on a full machine', () => {
  test('is refused as the runtime not accepting it now, with why', async () => {
    const refusal = await machineMemoryRefusal(runtimeId, await presenceWith({}, metrics(15)))

    expect(refusal).toBeInstanceOf(AppError)
    expect(refusal?.status).toBe(409)
    expect(refusal?.code).toBe('runtime_not_accepting_message')
    expect(refusal?.details).toEqual({
      reason: 'machine_memory_full',
      percent: 94,
      limit: 90,
      runtimeId,
    })
    // The session queue sends a refused turn again later (queued-turn.ts mayStartLater).
    expect(isRuntimeRefusal(refusal)).toBe(true)
  })

  test('starts under the limit, at the limit, with the limit off, or with no reading', async () => {
    const at90 = { ...metrics(0), memory: { used: 90, total: 100 } }

    expect(await machineMemoryRefusal(runtimeId, await presenceWith({}, metrics(8)))).toBeNull()
    expect(await machineMemoryRefusal(runtimeId, await presenceWith({}, at90))).toBeNull()
    expect(
      await machineMemoryRefusal(
        runtimeId,
        await presenceWith({ memoryLimit: { enabled: false, percent: 90 } }, metrics(15.5)),
      ),
    ).toBeNull()
    expect(await machineMemoryRefusal(runtimeId, await presenceWith({}, null))).toBeNull()
    expect(
      await machineMemoryRefusal(runtimeId, () => Promise.reject(new Error('redis down'))),
    ).toBeNull()
  })

  test('follows the limit the machine keeps', async () => {
    const read = await presenceWith({ memoryLimit: { enabled: true, percent: 70 } }, metrics(12))

    expect((await machineMemoryRefusal(runtimeId, read))?.details).toMatchObject({ limit: 70 })
  })

  test('a team pod or an unknown runtime is never checked', async () => {
    let reads = 0
    const read = () => {
      reads += 1

      return Promise.resolve(null as never)
    }

    expect(await machineMemoryRefusal('team-pod-1', read)).toBeNull()
    expect(await machineMemoryRefusal(undefined, read)).toBeNull()
    expect(reads).toBe(0)
    await expect(assertMachineMemoryRoom(undefined, read)).resolves.toBeUndefined()
  })

  test('assert throws the refusal', async () => {
    await expect(
      assertMachineMemoryRoom(runtimeId, await presenceWith({}, metrics(15))),
    ).rejects.toMatchObject({ code: 'runtime_not_accepting_message' })
  })
})

describe('setting the limit', () => {
  const deps = (answer: Record<string, unknown>, online = true): MemoryLimitDeps => ({
    manage: () => Promise.resolve({ userId: 'owner' }),
    online: () => Promise.resolve(online),
    set: (_target, limit) => Promise.resolve({ ...limit, ...answer }),
  })

  test('the machine saves it and answers with what it saved', async () => {
    expect(
      await setComputerMemoryLimit(
        'team',
        'actor',
        'device-1',
        { enabled: true, percent: 85 },
        deps({}),
      ),
    ).toEqual({ enabled: true, percent: 85 })
  })

  test('an offline machine or a strange answer is refused', async () => {
    await expect(
      setComputerMemoryLimit('team', 'actor', 'device-1', DEFAULT_MEMORY_LIMIT, deps({}, false)),
    ).rejects.toMatchObject({ code: 'runtime_offline' })
    await expect(
      setComputerMemoryLimit(
        'team',
        'actor',
        'device-1',
        DEFAULT_MEMORY_LIMIT,
        deps({ percent: 50 }),
      ),
    ).rejects.toMatchObject({ code: 'agent_instance_invalid_response' })
  })

  test('only someone who manages the machine may set it', async () => {
    const denied: MemoryLimitDeps = {
      ...deps({}),
      manage: () => Promise.reject(new AppError(403, 'forbidden', 'No')),
    }

    await expect(
      setComputerMemoryLimit('team', 'actor', 'device-1', DEFAULT_MEMORY_LIMIT, denied),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})
