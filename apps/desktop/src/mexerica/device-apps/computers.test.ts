import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chosenComputer, deviceName, HERE, otherComputerChoices } from './computers.ts'
import { otherComputers } from './contract.ts'

import type { PersonalComputer } from './contract.ts'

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

test('a name the person gave stays; a network name or address becomes the kind of machine', () => {
  const mac = { deviceId: 'a', platform: 'macos', model: 'MacBook Pro' }

  for (const label of ['Mac do escritório', 'Studio', 'Casa 2.0'])
    assert.deepEqual(deviceName({ ...mac, label }), { name: label, generic: false })
  for (const [label, name] of [
    ['Mac-Casa', 'Mac Casa'],
    ['estudio_2', 'estudio 2'],
    ['Desktop-Casa', 'Desktop Casa'],
  ] as const)
    assert.deepEqual(deviceName({ ...mac, label }), { name, generic: false })
  for (const label of [
    'anas-macbook-pro.local',
    '192.0.2.10',
    '2001:db8::1',
    'DESKTOP-EXAMPLE',
    'ip-192-0-2-10',
    ' ',
  ])
    assert.deepEqual(deviceName({ ...mac, label }), { name: 'MacBook Pro', generic: true })
  assert.equal(deviceName({ deviceId: 'a', platform: 'macos', label: 'x.local' }).name, 'Mac')
  assert.equal(deviceName({ deviceId: 'a', label: 'x.local' }).name, 'Computer')
})

test('repeated names are numbered the same way whatever order the server lists them', () => {
  const listed = [
    { deviceId: 'c', platform: 'macos', label: 'c.local', model: 'Mac mini', online: false },
    { deviceId: 'phone', platform: 'ios', label: 'iPhone' },
    { deviceId: 'a', platform: 'macos', label: 'a.local', model: 'Mac mini', online: true },
    { deviceId: 'b', platform: 'windows', label: 'PC', apps: [] },
  ]
  const names = (devices: typeof listed) =>
    otherComputerChoices(devices).map(({ key, name, noApps }) => [key, name, noApps])

  assert.deepEqual(names(listed), [
    ['a', 'Mac mini', false],
    ['b', 'PC', true],
    ['c', 'Mac mini 2', false],
  ])
  assert.deepEqual(names([...listed].reverse()), names(listed))
})

test('the first computer shown is one that can have apps, and a pick that left is dropped', () => {
  const here = { key: HERE, name: 'This computer', generic: false, noApps: true }
  const mac = { key: 'a', deviceId: 'a', name: 'Office', generic: false, noApps: false }

  assert.equal(chosenComputer([here, mac], '')?.key, 'a')
  assert.equal(chosenComputer([here, mac], HERE)?.key, HERE)
  assert.equal(chosenComputer([here], 'a')?.key, HERE)
  assert.equal(chosenComputer([{ ...here, noApps: false }, mac], '')?.key, HERE)
})
