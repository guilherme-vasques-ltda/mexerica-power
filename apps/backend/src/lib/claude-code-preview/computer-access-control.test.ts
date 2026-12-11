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
})
