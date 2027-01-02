// Cloud work against a real MongoDB and the stand-in provider, with time moved by hand. A host
// started there joins as its computer would, unless the test holds it back.
import { randomUUID } from 'node:crypto'

import { agentDevices } from '@/lib/agent/devices/store'

import { boatDriver } from '../box-drivers/boat/driver'
import { fakeBoatApi } from '../box-drivers/boat/fake-api'
import { mongoCloudMachineStore } from '../box-drivers/machines'
import { boxDriverRegistry } from '../box-drivers/registry'

import { joinCloudMachine } from './device'
import { closeSpansOf } from './spans'

import type { CloudWorkDeps } from './deps'
import type { EndingKind } from './ending-card'
import type { SpanLimits } from './spans'

const HOUR = 3_600

export const LIMITS: SpanLimits = {
  teamSeconds: 20 * HOUR,
  maxRunning: 2,
  microsPerHour: 1_000,
  dailyMicros: 1_000_000,
}

export const PUBLIC_KEY = Buffer.alloc(32, 7).toString('base64')

export function cloudBench(
  start = new Date('2026-12-10T08:00:00Z'),
  step?: Parameters<typeof fakeBoatApi>[2],
) {
  const machines = mongoCloudMachineStore()
  const limits = new Map<string, SpanLimits | null>()
  const tokens = new Map<string, { userId: string; cloudMachineId: string }>()
  const online = new Map<string, number>()
  const working = new Set<string>()
  const removed: string[] = []
  const released: string[] = []
  const delivered = new Set<string>()
  const arrived: string[] = []
  const told: string[] = []
  const kinds: EndingKind[] = []
  const atRisk: string[] = []
  const outside = new Set<string>()
  const others = new Set<string>()
  const keyless = new Set<string>()
  let now = start
  let joins = true
  const key = (userId: string, deviceId: string) => `${userId}/${deviceId}`

  async function join(env: Record<string, string>, sandboxId: string) {
    const token = env.NUPHOS_JOIN_TOKEN

    if (!joins) return
    if (token) {
      const claim = tokens.get(token)

      tokens.delete(token)
      if (claim)
        await joinCloudMachine(
          claim.cloudMachineId,
          claim.userId,
          { platform: 'linux' },
          { credentialHash: token, credentialIssuedAt: now },
        )
    }
    const row = (await machines.listWork()).find((one) => one.machineId === sandboxId)

    if (row?.deviceId) online.set(key(row.userId, row.deviceId), now.getTime())
  }
  const api = fakeBoatApi(
    'boat_test',
    (env, sandboxId) => {
      void join(env, sandboxId)
    },
    step,
  )
  const driver = boatDriver({
    apiKey: 'boat_test',
    serverId: randomUUID(),
    fetch: api.fetch,
    wait: async () => undefined,
  })
  const deps: CloudWorkDeps = {
    lifecycle: {
      machines,
      drivers: boxDriverRegistry([driver]),
      protect: async () => undefined,
      revokeCredential: async () => true,
      disconnect: async (userId, deviceId) => {
        online.delete(key(userId, deviceId))
      },
      deleteJoinTokens: async () => undefined,
      revokeJoinToken: async (ref) => {
        tokens.delete(ref)
      },
      forgetDeviceShares: async () => undefined,
      deleteDevice: async (_userId, deviceId) => {
        removed.push(deviceId)
        await agentDevices().deleteOne({ deviceId })

        return true
      },
      releaseKeys: async (_userId, deviceId) => {
        released.push(deviceId)
      },
      settle: (machine) => closeSpansOf(machine._id, now),
      hostEnv: () => ({ NUPHOS_API_URL: 'https://backend.example.test' }),
      log: () => undefined,
    },
    size: () => 'default',
    limits: async (teamId) => limits.get(teamId) ?? null,
    isMember: async (userId) => !outside.has(userId),
    hasAi: async () => true,
    setup: () => ({ command: 'install', envs: {} }),
    issueToken: async (userId, cloudMachineId) => {
      const token = randomUUID()

      tokens.set(token, { userId, cloudMachineId })

      return { token, ref: token }
    },
    usedAt: async (userId, deviceId) => online.get(key(userId, deviceId)),
    forget: async (userId, deviceId) => {
      online.delete(key(userId, deviceId))
    },
    busy: async (_userId, deviceId) => working.has(deviceId),
    delivered: async (_userId, deviceId) => delivered.has(deviceId),
    endSessions: async () => undefined,
    openStage: () => Promise.reject(new Error('No store in this test')),
    askedByItsPerson: async ({ workId }) => !others.has(workId),
    makeKey: async () => {
      if (keyless.has('all')) throw new Error('no key')

      return PUBLIC_KEY
    },
    arrived: ({ workId }) => {
      arrived.push(workId)
    },
    tellEnding: async ({ sessionId, kind }) => {
      told.push(sessionId)
      kinds.push(kind)
    },
    tellBaseAtRisk: async ({ userId }) => {
      atRisk.push(userId)
    },
    wait: () => new Promise((resolve) => setTimeout(resolve, 2)),
    now: () => now,
  }

  return {
    api,
    driver,
    deps,
    machines,
    limits,
    working,
    removed,
    /** Computers whose vault keys were taken back. */
    released,
    /** Computers whose work is done and handed over. */
    delivered,
    /** Works whose queue was told their computer is there. */
    arrived,
    told,
    /** What each of them was told about. */
    kinds,
    /** People told that their base may lose its files. */
    atRisk,
    /** Works whose waiting message is not their person's own. */
    others,
    /** With `all`, computers make no Vault key. */
    keyless,
    /** People who are not, or no longer, in any team. */
    outside,
    tokens,
    online,
    now: () => now,
    pass: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000)
    },
    holdJoins: (held: boolean) => {
      joins = !held
    },
    /** The provider's own stop time, which needs no server of ours. */
    providerStops: (machineId: string) => {
      const sandbox = api.sandboxes.get(machineId)

      if (sandbox) Object.assign(sandbox, { state: 'archived', hostRunning: false })
    },
    on: () => [...api.sandboxes.values()].filter(({ state }) => state === 'ready').length,
  }
}
