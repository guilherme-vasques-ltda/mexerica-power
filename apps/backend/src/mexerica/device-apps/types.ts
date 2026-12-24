// The device apps contract (MEP-194), version 1. The server announces which apps it can reach on
// which platform; an app intersects that with what the device itself supports and what the
// person allowed. Everything lives in collections and routes of our own, so an old app or
// server sees nothing new.

/** The contract's major version. An app that reads another one shows nothing. */
export const DEVICE_APPS_VERSION = 1

/** The apps of the first version. Messages, Mail, Home and Alarms come later. */
export const DEVICE_APP_IDS = [
  'calendar',
  'reminders',
  'notes',
  'contacts',
  'location',
  'health',
] as const

export type DeviceAppId = (typeof DEVICE_APP_IDS)[number]

/**
 * The apps whose answer is for the model only: it leaves the iPhone sealed to the call's own key
 * and never reaches the chat stream, Redis or the turn's steps.
 */
const SEALED_APPS: ReadonlySet<unknown> = new Set<DeviceAppId>(['location', 'health'])

export const isSealedApp = (app: unknown): boolean => SEALED_APPS.has(app)

/** The systems that host a device app; Windows, Linux and Android host none in version 1. */
export const DEVICE_APP_PLATFORMS = ['macos', 'ios'] as const

export type DeviceAppPlatform = (typeof DEVICE_APP_PLATFORMS)[number]

/** One app the server can reach: where, and whether it can change things there with a card. */
export type DeviceAppOffer = {
  app: DeviceAppId
  platforms: DeviceAppPlatform[]
  /**
   * Writing where the person allowed it: creating needs no card, while editing, completing and
   * deleting ask with a card each time. Off means reading only.
   */
  write: boolean
}

/**
 * The iPhone's own routes (register, wait for a call, answer it), version 1. An app that does not
 * read it registers nothing, and a server without it never lists an iPhone.
 */
export const DEVICE_APP_INSTALLATIONS_VERSION = 1
export const PERSONAL_COMPUTERS_VERSION = 1
/** The read-only list of the person's computers and phones, with the apps each can connect. */
export const ACCOUNT_DEVICES_VERSION = 1
/** The live state of one own Mac's permissions, for the person's screen (device-status.ts). */
export const DEVICE_STATUS_VERSION = 1

export type DeviceAppsAnnouncement = {
  version: typeof DEVICE_APPS_VERSION
  installations: typeof DEVICE_APP_INSTALLATIONS_VERSION
  personalComputers: typeof PERSONAL_COMPUTERS_VERSION
  accountDevices: typeof ACCOUNT_DEVICES_VERSION
  deviceStatus: typeof DEVICE_STATUS_VERSION
  apps: DeviceAppOffer[]
}
