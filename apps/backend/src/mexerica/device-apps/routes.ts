// Routes for device apps (MEP-194), announced on /agent/mexerica-device-apps/capabilities. An app
// asks before showing anything; a server without them answers 404 and the app shows nothing new.
import { Hono } from 'hono'

import { config } from '@/config'

import { DEVICE_APPS_VERSION } from './types'

import type { DeviceAppOffer, DeviceAppsAnnouncement } from './types'
import type { MexericaDeviceAppsSettings } from '@/config/mexerica-device-apps'
import type { AuthVariables } from '@/middleware/auth'

/**
 * The apps this server reaches end to end. Each one joins this list only in the change that
 * makes it work on a device, so turning the flag on never offers an app that does nothing.
 */
export const READY_DEVICE_APPS: readonly DeviceAppOffer[] = []

/** What this server supports, present only when on: an old app reads none of it. */
export function deviceAppsCapabilities(
  settings: Pick<MexericaDeviceAppsSettings, 'enabled'>,
  ready: readonly DeviceAppOffer[] = READY_DEVICE_APPS,
): { deviceApps?: DeviceAppsAnnouncement } {
  if (!settings.enabled) return {}

  return {
    deviceApps: {
      version: DEVICE_APPS_VERSION,
      apps: ready.map((offer) => ({ ...offer, platforms: [...offer.platforms] })),
    },
  }
}

export function createDeviceAppsRoutes(
  settings: () => MexericaDeviceAppsSettings = () => config.mexericaDeviceApps,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-device-apps/capabilities', (c) => c.json(deviceAppsCapabilities(settings())))

  return app
}
