import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasNoAppAccess, otherComputers } from './computers.ts'

import type { AgentDevice } from '../../api/device-types.ts'
import type { DeviceAppGrant } from './contract.ts'

const owned = {
  deviceId: 'personal',
  label: 'Personal computer',
  ownerUserId: 'me',
  access: 'owner',
  platform: 'darwin',
  online: true,
  computerAccess: { apps: true },
} satisfies AgentDevice

test('the list retains just the viewer’s other personal computers and their connection state', () => {
  const devices: AgentDevice[] = [
    { ...owned, deviceId: 'this' },
    { ...owned, ownerUserId: undefined },
    { ...owned, ownerUserId: 'someone-else' },
    { ...owned, access: 'manage' },
    owned,
    { ...owned, deviceId: 'offline', online: false, platform: 'linux' },
    { ...owned, deviceId: 'unknown', online: undefined },
  ]

  assert.deepEqual(otherComputers(devices, 'me', 'this'), [
    { deviceId: 'personal', label: 'Personal computer', online: true },
    { deviceId: 'offline', label: 'Personal computer', online: false },
    { deviceId: 'unknown', label: 'Personal computer', online: undefined },
  ])
})

test('lack of saved access is specific to both the selected Bot and the computer', () => {
  const grants: DeviceAppGrant[] = [
    { botId: 'first', deviceId: 'personal', app: 'contacts', access: 'read' },
  ]

  assert.equal(hasNoAppAccess(grants, 'personal', 'first'), false)
  assert.equal(hasNoAppAccess(grants, 'personal', 'second'), true)
  assert.equal(hasNoAppAccess(grants, 'offline', 'first'), true)
})
