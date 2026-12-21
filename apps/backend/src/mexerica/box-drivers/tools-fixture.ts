// The Box tools' test fixture: a person's turn and an automation's, a fake provider holding the
// team's computer d1, and the dependencies the tools reach it through.
import { AppError } from '@/lib/errors'

import { fakeInstabox } from './instabox-fake'
import { NOW, lifecycleFixture, machine } from './lifecycle-fixture'

import type { BoxToolDeps, UpdateBoxInput } from './tools'
import type { BoxDriver } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'

export const person = {
  userId: 'u1',
  teamId: 'team1',
  sessionId: 's1',
  turnOrigin: 'user' as const,
  turnHuman: true as const,
}
export const automation = { ...person, turnOrigin: 'trigger' as const }
const computer = { userId: 'u1', deviceId: 'd1' } as AgentDevice

export const noOrigin = () => Promise.reject(new Error('not an instabox Box'))

export function setup(options: { limit?: string; driver?: Partial<BoxDriver> } = {}) {
  const fixture = lifecycleFixture(options.driver ? { driver: options.driver } : {})
  const spent: string[] = []
  const deps: BoxToolDeps = {
    lifecycle: fixture.deps,
    access: async (_ctx, deviceId, level) => {
      fixture.calls.push(`access:${deviceId}:${level}`)
      if (deviceId !== 'd1') throw new AppError(404, 'not_found', 'none')

      return computer
    },
    instaboxConnection: async () => fakeInstabox({}).conn,
    instaboxSize: async (vcpus) => ({ vcpus, memMiB: vcpus * 2048 }),
    withinAccountLimit: async (_ctx, provider, action) => {
      spent.push(`${provider}:${action}`)
      if (options.limit === action) throw new AppError(402, 'over_limit', 'Over the limit')

      return true
    },
    boxAccounts: async () => [],
    countAccountUse: async (_ctx, provider, action) => {
      spent.push(`counted:${provider}:${action}`)
    },
    card: async () => 'approved',
    role: async () => 'ADMINISTRATOR',
    now: () => NOW,
  }

  /** A machine the fake provider holds, recorded as the team's computer d1. */
  const running = async () => {
    const { machineId } = await fixture.driver.create({
      label: 'x',
      host: { command: 'c', envs: {} },
    })

    await fixture.machines.insert(machine({ machineId }))
  }

  return { ...fixture, deps, spent, running }
}

export const rich = {
  driver: {
    snapshot: async () => ({ snapshotId: 'snap1' }),
    listSnapshots: async () => [{ snapshotId: 'snap1' }],
    deleteSnapshot: async () => {},
    restore: async () => {},
    extend: async () => {},
    exposePort: async (_m: unknown, port: number) => ({
      url: `https://p${String(port)}.example.test`,
    }),
    balance: async () => ({ amount: 12, currency: 'USD' }),
  },
}
export const call = (input: Omit<UpdateBoxInput, 'deviceId'>, deviceId = 'd1') => ({
  deviceId,
  ...input,
})
