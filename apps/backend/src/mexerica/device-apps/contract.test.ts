import { describe, expect, test } from 'bun:test'

import { READY_DEVICE_APPS } from './policy'
import { createDeviceAppsRoutes, deviceAppsCapabilities } from './routes'
import { DEVICE_APP_IDS, DEVICE_APP_PLATFORMS } from './types'

import type { DeviceAppOffer } from './types'

const calendar: DeviceAppOffer = { app: 'calendar', platforms: ['macos', 'ios'], write: true }

async function announced(enabled: boolean) {
  const res = await createDeviceAppsRoutes({ settings: () => ({ enabled }) }).request(
    '/mexerica-device-apps/capabilities',
  )

  return { status: res.status, body: await res.json() }
}

describe('the server announces device apps only when on', () => {
  test('off: an empty answer, the same an app reads from an old server', async () => {
    expect(await announced(false)).toEqual({ status: 200, body: {} })
  })

  test('on: version 1 and only the apps that work end to end', async () => {
    expect(await announced(true)).toEqual({
      status: 200,
      body: {
        deviceApps: {
          version: 1,
          installations: 1,
          personalComputers: 1,
          accountDevices: 1,
          deviceStatus: 1,
          apps: [...READY_DEVICE_APPS],
        },
      },
    })
  })

  test('an app is offered with its platforms and whether it can change things', () => {
    expect(deviceAppsCapabilities({ enabled: true }, [calendar])).toEqual({
      deviceApps: {
        version: 1,
        installations: 1,
        personalComputers: 1,
        accountDevices: 1,
        deviceStatus: 1,
        apps: [calendar],
      },
    })
    expect(deviceAppsCapabilities({ enabled: false }, [calendar])).toEqual({})
  })

  test('Calendar and Reminders work end to end with writing, Contacts reading only, on the Mac and the iPhone; Notes on the Mac only; the location and the health summary on the iPhone only', () => {
    expect(READY_DEVICE_APPS).toEqual([
      { app: 'calendar', platforms: ['macos', 'ios'], write: true },
      { app: 'reminders', platforms: ['macos', 'ios'], write: true },
      { app: 'contacts', platforms: ['macos', 'ios'], write: false },
      { app: 'notes', platforms: ['macos'], write: true },
      { app: 'location', platforms: ['ios'], write: false },
      { app: 'health', platforms: ['ios'], write: false },
    ])
  })

  test('the first version covers six apps on the Mac and the iPhone, nothing else', () => {
    expect([...DEVICE_APP_IDS]).toEqual([
      'calendar',
      'reminders',
      'notes',
      'contacts',
      'location',
      'health',
    ])
    expect([...DEVICE_APP_PLATFORMS]).toEqual(['macos', 'ios'])
  })
})
