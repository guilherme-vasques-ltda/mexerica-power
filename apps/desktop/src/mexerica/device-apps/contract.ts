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
export const PERSONAL_COMPUTERS_VERSION = 1
export const ACCOUNT_DEVICES_VERSION = 1
export const DEVICE_STATUS_VERSION = 1
export const SKYBERGA_CHAT_VERSION = 1

/** What the server announces. An old server, one with them off or another version: none. */
export type DeviceAppsCapabilities = {
  apps: DeviceAppOffer[]
  personalComputers?: typeof PERSONAL_COMPUTERS_VERSION
  accountDevices?: typeof ACCOUNT_DEVICES_VERSION
  deviceStatus?: typeof DEVICE_STATUS_VERSION
  skybergaChat?: typeof SKYBERGA_CHAT_VERSION
}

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

  return {
    apps,
    ...(body.personalComputers === PERSONAL_COMPUTERS_VERSION && {
      personalComputers: PERSONAL_COMPUTERS_VERSION,
    }),
    ...(body.accountDevices === ACCOUNT_DEVICES_VERSION && {
      accountDevices: ACCOUNT_DEVICES_VERSION,
    }),
    ...(body.deviceStatus === DEVICE_STATUS_VERSION && { deviceStatus: DEVICE_STATUS_VERSION }),
    ...(body.skybergaChat === SKYBERGA_CHAT_VERSION && { skybergaChat: SKYBERGA_CHAT_VERSION }),
  }
}

export type PersonalComputer = { deviceId: string; label: string; online?: boolean }

/** A computer or phone of the person's: no `apps` is not verified, an empty list is none. */
export type AccountDevice = Omit<PersonalComputer, 'label'> & {
  label?: string
  platform?: string
  /** What the system calls the machine, such as "MacBook Pro". */
  model?: string
  apps?: DeviceAppId[]
}

export function otherComputers<T extends { deviceId: string }>(
  devices: T[],
  localIds: readonly string[],
) {
  return devices.filter(({ deviceId }) => !localIds.includes(deviceId))
}

export function parsePersonalComputers(value: unknown): PersonalComputer[] {
  const computers = record(value)?.computers

  if (!Array.isArray(computers)) throw new Error('Personal computers unavailable')

  return computers.map((item) => {
    const row = record(item)

    if (
      !row ||
      typeof row.deviceId !== 'string' ||
      !row.deviceId ||
      typeof row.label !== 'string' ||
      (row.online !== undefined && typeof row.online !== 'boolean')
    )
      throw new Error('Invalid personal computer')

    return {
      deviceId: row.deviceId,
      label: row.label,
      ...(typeof row.online === 'boolean' && { online: row.online }),
    }
  })
}

/** Reads the list whole or not at all; only an app this Desktop does not know is left out. */
export function parseAccountDevices(value: unknown): AccountDevice[] {
  const devices = record(value)?.devices

  if (!Array.isArray(devices)) throw new Error('Devices unavailable')

  return devices.map((item) => {
    const row = record(item)

    if (
      !row ||
      typeof row.deviceId !== 'string' ||
      !row.deviceId ||
      typeof row.platform !== 'string' ||
      (row.label !== undefined && typeof row.label !== 'string') ||
      (row.online !== undefined && typeof row.online !== 'boolean') ||
      (row.apps !== undefined && !Array.isArray(row.apps))
    )
      throw new Error('Invalid device')
    const apps = row.apps?.filter((app): app is DeviceAppId => known(DEVICE_APP_IDS, app))
    const unknownOnly = apps?.length === 0 && row.apps?.length !== 0

    return {
      deviceId: row.deviceId,
      platform: row.platform,
      ...(typeof row.label === 'string' && { label: row.label }),
      ...(typeof row.model === 'string' && row.model && { model: row.model }),
      ...(typeof row.online === 'boolean' && { online: row.online }),
      ...(apps && !unknownOnly && { apps }),
    }
  })
}

/** The apps offered on one platform, for the "This Mac" or "This iPhone" section. */
export function deviceAppsFor(
  capabilities: DeviceAppsCapabilities,
  platform: DeviceAppPlatform,
): DeviceAppOffer[] {
  return capabilities.apps.filter((offer) => offer.platforms.includes(platform))
}

/** What a person lets one bot do with one app on one device; `none` is no grant at all. */
export const DEVICE_APP_ACCESS = ['none', 'read', 'readWrite'] as const

export type DeviceAppAccess = (typeof DEVICE_APP_ACCESS)[number]

export type DeviceAppGrant = {
  botId: string
  deviceId: string
  app: DeviceAppId
  access: Exclude<DeviceAppAccess, 'none'>
}

/** The grants the server lists; anything it says that this app does not know is left out. */
export function parseDeviceAppGrants(value: unknown): DeviceAppGrant[] {
  const grants = record(value)?.grants

  if (!Array.isArray(grants)) return []

  return grants.flatMap((item) => {
    const grant = record(item)

    if (
      !grant ||
      typeof grant.botId !== 'string' ||
      typeof grant.deviceId !== 'string' ||
      !known(DEVICE_APP_IDS, grant.app) ||
      (grant.access !== 'read' && grant.access !== 'readWrite')
    )
      return []

    return [{ botId: grant.botId, deviceId: grant.deviceId, app: grant.app, access: grant.access }]
  })
}

/** What the system (macOS's privacy settings, or iOS's) says about this app reaching one app. */
export const DEVICE_APP_SYSTEM_STATUSES = [
  'authorized',
  'write_only',
  'denied',
  'restricted',
  'not_determined',
  'unsupported',
] as const

export type DeviceAppSystemStatus = (typeof DEVICE_APP_SYSTEM_STATUSES)[number]

export const isSystemStatus = (value: unknown): value is DeviceAppSystemStatus =>
  known(DEVICE_APP_SYSTEM_STATUSES, value)

/**
 * What one of the person's other Macs said just now. Only `unsupported` means it has no app to
 * offer: `offline` and `unknown` are not an answer about its apps.
 */
export type DeviceStatus =
  | { state: 'ready'; apps: Partial<Record<DeviceAppId, DeviceAppSystemStatus>> }
  | { state: 'offline' | 'unsupported' | 'unknown' }

/** Anything this app does not understand is `unknown`, never a permission. */
export function parseDeviceStatus(value: unknown): DeviceStatus {
  const body = record(value)

  if (body?.state === 'offline' || body?.state === 'unsupported') return { state: body.state }
  const said = body?.state === 'ready' ? record(body.apps) : null

  if (!said) return { state: 'unknown' }
  const apps: Partial<Record<DeviceAppId, DeviceAppSystemStatus>> = {}

  for (const app of DEVICE_APP_IDS) {
    const status = said[app]

    if (isSystemStatus(status)) apps[app] = status
  }

  return { state: 'ready', apps }
}

/** This Mac as Desktop's main process sees it: its device id and what macOS allows. */
export type ThisMac = {
  deviceId: string
  apps: Partial<Record<DeviceAppId, DeviceAppSystemStatus>>
}

export type LocalDeviceApps = ThisMac | { unsupported: true } | null

/** The apps whose writes go only to the calendars, lists or Notes folders the person released on this device. */
export const DESTINATION_APPS = ['calendar', 'reminders', 'notes'] as const
export type DeviceDestinationApp = (typeof DESTINATION_APPS)[number]
export const isDestinationApp = (value: unknown): value is DeviceDestinationApp =>
  known(DESTINATION_APPS, value)

/** Stands for whichever calendar, list or Notes folder is the person's default when a Bot writes. */
export const DEFAULT_DESTINATION = 'default'

/** A calendar, list or Notes folder a Bot could write to, for this device's own screen; it never leaves it. */
export type DeviceDestination = {
  id: string
  title: string
  isDefault: boolean
  /** Kept on this device alone; any other may be shared with other people. */
  local: boolean
  released: boolean
}

/** What the system allows for the app, and where a Bot could write: nothing without access. */
export type DeviceDestinations = { status: DeviceAppSystemStatus; items: DeviceDestination[] }

/** Answering a card, or asking the system, may only come from the person in the app. */
export type DeviceAppDecision = 'approve' | 'reject'
