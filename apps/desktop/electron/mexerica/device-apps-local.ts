// This Mac's side of Desktop's device apps screen (MEP-194): what macOS allows, read without
// asking, and the system's own prompt, raised only when the person clicks in a window in front.
// None of it is reachable from a bot's call, which goes through the tunnel's stream.
import { BrowserWindow, shell } from 'electron'

import {
  deviceAppsBundleRoot,
  readDeviceAppsAccess,
  requestDeviceAppAccess,
} from '../main/mexerica/device-apps/index.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'

import type { AccessApp } from '../main/mexerica/device-apps/index.ts'
import type { ThisMac } from '../../src/mexerica/device-apps/contract.ts'

const ASKABLE: ReadonlySet<string> = new Set(['calendar', 'reminders', 'contacts', 'notes'])

/** macOS's privacy panes, one per app; Notes is an Automation permission. */
export const SETTINGS_PANES: Record<AccessApp, string> = {
  calendar: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars',
  reminders: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders',
  contacts: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts',
  notes: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
}

export type LocalDeps = {
  bundleRoot: () => string | null
  deviceId: () => string
  readAccess: typeof readDeviceAppsAccess
  requestAccess: typeof requestDeviceAppAccess
  /** Whether the window that asked is the one in front. */
  inFront: (sender: unknown) => boolean
  openExternal: (url: string) => Promise<void>
  platform: () => NodeJS.Platform
}

const liveDeps: LocalDeps = {
  bundleRoot: deviceAppsBundleRoot,
  deviceId: () => readDeviceIdentity().deviceId,
  readAccess: readDeviceAppsAccess,
  requestAccess: requestDeviceAppAccess,
  inFront: (sender) => {
    const win = BrowserWindow.fromWebContents(sender as Electron.WebContents)

    return Boolean(win?.isFocused() && win.isVisible())
  },
  openExternal: (url) => shell.openExternal(url),
  platform: () => process.platform,
}

const askable = (app: unknown): app is AccessApp => typeof app === 'string' && ASKABLE.has(app)

export function deviceAppsLocalChannels(deps: LocalDeps = liveDeps) {
  return {
    /** Null on Windows, Linux, an older macOS or before the local runtime started. */
    'agent:mexericaDeviceAppsThisMac': async (): Promise<ThisMac | null> => {
      const root = deps.bundleRoot()

      if (deps.platform() !== 'darwin' || !root) return null
      const apps = await deps.readAccess(root)

      return apps ? { deviceId: deps.deviceId(), apps } : null
    },
    /** The system prompt, only for a click in the window in front; anything else is refused. */
    'agent:mexericaDeviceAppsRequestAccess': async (
      event: { sender?: unknown } | undefined,
      app: unknown,
    ): Promise<string> => {
      const root = deps.bundleRoot()

      if (deps.platform() !== 'darwin' || !root || !askable(app)) return 'unsupported'
      if (!deps.inFront(event?.sender)) return 'not_in_front'

      return await deps.requestAccess(root, app)
    },
    'agent:mexericaDeviceAppsOpenSettings': async (_e: unknown, app: unknown) => {
      if (deps.platform() !== 'darwin' || !askable(app)) return false
      await deps.openExternal(SETTINGS_PANES[app])

      return true
    },
  }
}
