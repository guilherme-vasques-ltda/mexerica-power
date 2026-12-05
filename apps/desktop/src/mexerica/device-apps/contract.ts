/** The device apps the app knows (MEP-194, version 1). */
export const DEVICE_APP_IDS = ['calendar', 'reminders', 'notes', 'contacts', 'location'] as const

export type DeviceAppId = (typeof DEVICE_APP_IDS)[number]

export const DEVICE_APP_PLATFORMS = ['macos', 'ios'] as const

export type DeviceAppPlatform = (typeof DEVICE_APP_PLATFORMS)[number]

/** One app the server can reach, where, and whether it can change things there with a card. */
export type DeviceAppOffer = {
  app: DeviceAppId
  platforms: DeviceAppPlatform[]
  write: boolean
}

/** The only contract version this app reads; any other is treated as no device apps. */
export const DEVICE_APPS_VERSION = 1

/** What the server announces. An old server, one with them off or another version: none. */
export type DeviceAppsCapabilities = { apps: DeviceAppOffer[] }

export const NO_DEVICE_APPS: DeviceAppsCapabilities = { apps: [] }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const known = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

function parseOffer(value: unknown): DeviceAppOffer | null {
  const offer = record(value)

  if (!offer || !known(DEVICE_APP_IDS, offer.app) || !Array.isArray(offer.platforms)) return null
  const platforms = [
    ...new Set(
      offer.platforms.filter((p): p is DeviceAppPlatform => known(DEVICE_APP_PLATFORMS, p)),
    ),
  ]

  if (platforms.length === 0) return null

  return { app: offer.app, platforms, write: offer.write === true }
}

/**
 * Keeps only what this app understands: an app or platform it does not know is left out, and
 * only `true` turns writing on. Each app appears once, the first time it is announced.
 */
export function parseDeviceAppsCapabilities(value: unknown): DeviceAppsCapabilities {
  const body = record(record(value)?.deviceApps)

  if (body?.version !== DEVICE_APPS_VERSION || !Array.isArray(body.apps)) return NO_DEVICE_APPS
  const apps: DeviceAppOffer[] = []

  for (const item of body.apps) {
    const offer = parseOffer(item)

    if (offer && !apps.some((a) => a.app === offer.app)) apps.push(offer)
  }

  return { apps }
}

/** The apps offered on one platform, for the "This Mac" or "This iPhone" section. */
export function deviceAppsFor(
  capabilities: DeviceAppsCapabilities,
  platform: DeviceAppPlatform,
): DeviceAppOffer[] {
  return capabilities.apps.filter((offer) => offer.platforms.includes(platform))
}
