import { expect, test } from 'bun:test'

import { canUseComputerAccess, computerAccessOf } from './computer-access'

import type { AgentDevice, DeviceGrant } from './store'

const grant = (over: Partial<DeviceGrant> = {}): DeviceGrant => ({
  teamId: 't1',
  everyone: false,
  userIds: [],
  managerIds: [],
  ...over,
})

const laptop = (access?: AgentDevice['computerAccess']): AgentDevice =>
  ({
    userId: 'owner',
    deviceId: 'mac',
    label: 'Mac mini',
    platform: 'darwin',
    allowLocalExec: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    access: [grant({ userIds: ['mate'], managerIds: ['lead'] })],
    computerAccess: access,
  }) as AgentDevice

test('standing access defaults off when a computer recorded none', () => {
  expect(computerAccessOf(laptop())).toEqual({ screen: false, apps: false, terminal: false })
  expect(computerAccessOf(laptop({ apps: true }))).toEqual({
    screen: false,
    apps: true,
    terminal: false,
  })
})

test('only the owner and named managers use standing access, per kind', () => {
  const device = laptop({ screen: true, apps: true, terminal: true })

  expect(canUseComputerAccess(device, 'owner', 't1', 'apps')).toBe(true)
  expect(canUseComputerAccess(device, 'lead', 't1', 'terminal')).toBe(true)
  // A plain user of the computer never inherits its switches.
  expect(canUseComputerAccess(device, 'mate', 't1', 'apps')).toBe(false)
  // Another team grants nothing.
  expect(canUseComputerAccess(device, 'lead', 't2', 'apps')).toBe(false)
  // Off stays off for everyone, owner included.
  expect(canUseComputerAccess(laptop(), 'owner', 't1', 'apps')).toBe(false)
  expect(canUseComputerAccess(laptop({ screen: true }), 'owner', 't1', 'apps')).toBe(false)
})
