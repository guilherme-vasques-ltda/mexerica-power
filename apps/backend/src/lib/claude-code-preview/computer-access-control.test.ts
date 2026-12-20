import { describe, expect, test } from 'bun:test'

import { setComputerAccess } from './computer-access-control'

import type { ComputerAccessControlDeps } from './computer-access-control'
import type { AgentDevice } from '@/lib/agent/devices/store'

const device = {
  userId: 'owner',
  deviceId: 'mac',
  label: 'Mac',
  platform: 'darwin',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
} as AgentDevice

function harness(grantsRevoked: string[]) {
  const deps: ComputerAccessControlDeps = {
    manage: async () => device,
    online: async () => true,
    set: async () => ({ screen: false, apps: false, terminal: false }),
    remember: async () => {},
    revokeStreams: async () => {},
    revokeGrants: async (deviceId) => {
      grantsRevoked.push(deviceId)
    },
  }

  return deps
}

describe('setComputerAccess', () => {
  test('turning a kind off that is already off still drops chat approvals (MEP-393)', async () => {
    const revoked: string[] = []

    await setComputerAccess('t1', 'owner', 'mac', { apps: false }, harness(revoked))

    expect(revoked).toEqual(['mac'])
  })

  test('turning a kind on leaves chat approvals alone', async () => {
    const revoked: string[] = []

    await setComputerAccess('t1', 'owner', 'mac', { apps: true }, harness(revoked))

    expect(revoked).toEqual([])
  })

  test('a pause from the phone reaches the computer and cuts streams and approvals (MEP-1077)', async () => {
    const revoked: string[] = []
    const sent: unknown[] = []
    const cut: string[][] = []
    const deps: ComputerAccessControlDeps = {
      ...harness(revoked),
      manage: async () => ({ ...device, computerAccess: { screen: true } }) as AgentDevice,
      set: async (_target, access) => {
        sent.push(access)

        return { screen: true, apps: false, terminal: false }
      },
      revokeStreams: async (_devices, actorIds) => {
        cut.push(actorIds)
      },
    }

    await setComputerAccess('t1', 'owner', 'mac', { paused: true }, deps)

    expect(sent).toEqual([{ paused: true }])
    expect(revoked).toEqual(['mac'])
    expect(cut).toEqual([['owner']])
  })

  test("the owner's phone asks their own computer to resume, and nothing is cut (MEP-1241)", async () => {
    const revoked: string[] = []
    const sent: unknown[] = []
    const cut: string[][] = []
    const deps: ComputerAccessControlDeps = {
      ...harness(revoked),
      set: async (_target, access) => {
        sent.push(access)

        return { screen: true, apps: true, terminal: true }
      },
      revokeStreams: async (_devices, actorIds) => {
        cut.push(actorIds)
      },
    }

    await setComputerAccess('t1', 'owner', 'mac', { paused: false }, deps)

    expect(sent).toEqual([{ paused: false }])
    expect(revoked).toEqual([])
    expect(cut).toEqual([])
  })

  test('a teammate who manages the computer, or anyone on a team Box, cannot resume it', async () => {
    const sent: unknown[] = []
    const record = async (_target: unknown, access: unknown) => {
      sent.push(access)

      return { screen: false, apps: false, terminal: false }
    }
    const teammate = { ...harness([]), set: record }
    const box = {
      ...harness([]),
      set: record,
      manage: async () => ({ ...device, box: { provider: 'instabox' } }) as AgentDevice,
    }

    await expect(
      setComputerAccess('t1', 'manager', 'mac', { paused: false }, teammate),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      setComputerAccess('t1', 'owner', 'mac', { paused: false }, box),
    ).rejects.toMatchObject({ status: 403 })
    await setComputerAccess('t1', 'manager', 'mac', { paused: true }, teammate)
    expect(sent).toEqual([{ paused: true }])
  })
})
