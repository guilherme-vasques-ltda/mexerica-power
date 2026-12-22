import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasNoAppAccess } from './computers.ts'
import { otherComputers } from './contract.ts'

import type { DeviceAppGrant, PersonalComputer } from './contract.ts'

const owned = {
  deviceId: 'personal',
  label: 'Personal computer',
  online: true,
} satisfies PersonalComputer

test('the authorized list omits both registrations for this computer and preserves connection state', () => {
  const devices: PersonalComputer[] = [
    { ...owned, deviceId: 'this' },
    { ...owned, deviceId: 'this-cli' },
    owned,
    { ...owned, deviceId: 'offline', online: false },
    { ...owned, deviceId: 'unknown', online: undefined },
  ]

  assert.deepEqual(otherComputers(devices, ['this', 'this-cli']), [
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
