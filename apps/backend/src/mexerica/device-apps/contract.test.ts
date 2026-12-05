import { describe, expect, test } from 'bun:test'

import { createDeviceAppsRoutes, deviceAppsCapabilities, READY_DEVICE_APPS } from './routes'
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
      body: { deviceApps: { version: 1, installations: 1, apps: [...READY_DEVICE_APPS] } },
    })
  })

  test('an app is offered with its platforms and whether it can change things', () => {
    expect(deviceAppsCapabilities({ enabled: true }, [calendar])).toEqual({
      deviceApps: { version: 1, installations: 1, apps: [calendar] },
    })
    expect(deviceAppsCapabilities({ enabled: false }, [calendar])).toEqual({})
  })

  test('nothing is offered before it works on a device', () => {
    expect(READY_DEVICE_APPS).toEqual([])
  })

  test('the first version covers five apps on the Mac and the iPhone, nothing else', () => {
    expect([...DEVICE_APP_IDS]).toEqual(['calendar', 'reminders', 'notes', 'contacts', 'location'])
    expect([...DEVICE_APP_PLATFORMS]).toEqual(['macos', 'ios'])
  })
})
