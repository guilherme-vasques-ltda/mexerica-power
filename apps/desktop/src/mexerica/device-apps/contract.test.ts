import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  deviceAppsFor,
  NO_DEVICE_APPS,
  parseAccountDevices,
  parseDeviceAppsCapabilities,
  parseDeviceStatus,
  parsePersonalComputers,
} from './contract.ts'

describe('the app asks the server before showing device apps', () => {
  test('an old server, one with them off, or a strange answer: none', () => {
    assert.deepEqual(parseDeviceAppsCapabilities({}), NO_DEVICE_APPS)
    assert.deepEqual(parseDeviceAppsCapabilities(null), NO_DEVICE_APPS)
    assert.deepEqual(parseDeviceAppsCapabilities({ reactions: true }), NO_DEVICE_APPS)
    assert.deepEqual(parseDeviceAppsCapabilities({ deviceApps: true }), NO_DEVICE_APPS)
    assert.deepEqual(parseDeviceAppsCapabilities({ deviceApps: { version: 1 } }), NO_DEVICE_APPS)
  })

  test('a server on with nothing ready yet offers no app', () => {
    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [] } }),
      NO_DEVICE_APPS,
    )
  })

  test('another contract version shows nothing', () => {
    const apps = [{ app: 'calendar', platforms: ['macos'], write: true }]

    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: 2, apps } }),
      NO_DEVICE_APPS,
    )
    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: '1', apps } }),
      NO_DEVICE_APPS,
    )
  })

  test('personal computers are optional and only the supported version is understood', () => {
    for (const personalComputers of [undefined, 2, '1', true]) {
      assert.deepEqual(
        parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], personalComputers } }),
        NO_DEVICE_APPS,
      )
    }
    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], personalComputers: 1 } }),
      { apps: [], personalComputers: 1 },
    )
  })

  test('the personal list accepts only display fields and never treats a malformed list as empty', () => {
    assert.deepEqual(
      parsePersonalComputers({
        computers: [{ deviceId: 'a', label: 'Studio', online: false, apps: ['notes'] }],
      }),
      [{ deviceId: 'a', label: 'Studio', online: false }],
    )
    assert.deepEqual(parsePersonalComputers({ computers: [] }), [])
    assert.throws(() => parsePersonalComputers({}))
    assert.throws(() =>
      parsePersonalComputers({ computers: [{ deviceId: 'a', label: 'Studio', online: 1 }] }),
    )
  })

  test('the devices list is optional, and none, not verified and a failure stay apart', () => {
    for (const accountDevices of [undefined, 2, '1', true]) {
      assert.deepEqual(
        parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], accountDevices } }),
        NO_DEVICE_APPS,
      )
    }
    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], accountDevices: 1 } }),
      { apps: [], accountDevices: 1 },
    )
    const device = { deviceId: 'a', platform: 'ios' }

    assert.deepEqual(
      parseAccountDevices({
        devices: [
          { ...device, label: 'iPhone', apps: ['calendar', 'messages'], ip: '192.0.2.1' },
          { ...device, apps: [] },
          { ...device, apps: ['messages'] },
          { ...device, online: true },
        ],
      }),
      [
        { ...device, label: 'iPhone', apps: ['calendar'] },
        { ...device, apps: [] },
        device,
        { ...device, online: true },
      ],
    )
    for (const bad of [{}, { devices: [{ deviceId: 'a' }] }, { devices: [{ ...device, apps: 1 }] }])
      assert.throws(() => parseAccountDevices(bad))
  })

  test('a computer’s model is optional, and an empty one is none', () => {
    const device = { deviceId: 'a', platform: 'macos' }

    assert.deepEqual(
      parseAccountDevices({
        devices: [
          { ...device, model: 'Mac mini' },
          { ...device, model: '' },
          { ...device, model: 3 },
        ],
      }),
      [{ ...device, model: 'Mac mini' }, device, device],
    )
  })

  test('another Mac’s state is asked only of a server that announces it, and never guessed', () => {
    for (const deviceStatus of [undefined, 2, true])
      assert.deepEqual(
        parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], deviceStatus } }),
        NO_DEVICE_APPS,
      )
    assert.deepEqual(
      parseDeviceAppsCapabilities({ deviceApps: { version: 1, apps: [], deviceStatus: 1 } }),
      { apps: [], deviceStatus: 1 },
    )
    assert.deepEqual(
      parseDeviceStatus({
        state: 'ready',
        apps: { calendar: 'authorized', notes: 'later', mail: 'authorized' },
      }),
      { state: 'ready', apps: { calendar: 'authorized' } },
    )
    for (const state of ['offline', 'unsupported', 'unknown'] as const)
      assert.deepEqual(parseDeviceStatus({ state, apps: { calendar: 'authorized' } }), { state })
    for (const odd of [null, {}, { state: 'ready' }, { state: 'later' }])
      assert.deepEqual(parseDeviceStatus(odd), { state: 'unknown' })
  })

  test('a newer server: unknown apps, platforms and fields are left out', () => {
    const parsed = parseDeviceAppsCapabilities({
      deviceApps: {
        version: 1,
        extra: 'later',
        apps: [
          { app: 'messages', platforms: ['macos'], write: true },
          { app: 'calendar', platforms: ['macos', 'ios', 'android'], write: true, batch: true },
          { app: 'contacts', platforms: ['windows'], write: false },
          { app: 'location', platforms: ['ios'] },
          { app: 'health', platforms: ['ios'] },
          { app: 'calendar', platforms: ['ios'], write: false },
        ],
      },
    })

    assert.deepEqual(parsed, {
      apps: [
        { app: 'calendar', platforms: ['macos', 'ios'], write: true },
        { app: 'location', platforms: ['ios'], write: false },
        { app: 'health', platforms: ['ios'], write: false },
      ],
    })
  })

  test('only true turns writing on', () => {
    const parsed = parseDeviceAppsCapabilities({
      deviceApps: { version: 1, apps: [{ app: 'reminders', platforms: ['ios'], write: 'yes' }] },
    })

    assert.deepEqual(parsed.apps, [{ app: 'reminders', platforms: ['ios'], write: false }])
  })

  test('each section lists only the apps of its platform', () => {
    const capabilities = parseDeviceAppsCapabilities({
      deviceApps: {
        version: 1,
        apps: [
          { app: 'notes', platforms: ['macos'], write: true },
          { app: 'location', platforms: ['ios'], write: false },
          { app: 'contacts', platforms: ['macos', 'ios'], write: false },
        ],
      },
    })

    assert.deepEqual(
      deviceAppsFor(capabilities, 'macos').map((o) => o.app),
      ['notes', 'contacts'],
    )
    assert.deepEqual(
      deviceAppsFor(capabilities, 'ios').map((o) => o.app),
      ['location', 'contacts'],
    )
  })
})
