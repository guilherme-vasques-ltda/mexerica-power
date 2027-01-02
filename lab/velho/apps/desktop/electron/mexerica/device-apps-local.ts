// This Mac's side of Desktop's device apps screen (MEP-194): what macOS allows, read without
// asking, and the system's own prompt, raised only when the person clicks in a window in front.
// None of it is reachable from a bot's call, which goes through the tunnel's stream.
import { BrowserWindow, shell } from 'electron'

import { isDestinationApp } from '../../src/mexerica/device-apps/contract.ts'
import { showAppDialog } from '../app-dialog.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { t } from '../main/i18n.ts'
import { isDestinationId } from '../main/mexerica/device-apps/destinations.ts'
import {
  deviceAppsBundleRoot,
  readDeviceAppDestinations,
  readDeviceAppsAccess,
  releaseDeviceAppDestinations,
  requestDeviceAppAccess,
} from '../main/mexerica/device-apps/index.ts'

import { readDeviceAppsCapabilities } from './device-apps.ts'

import type {
  DeviceDestinationApp,
  DeviceDestinations,
  LocalDeviceApps,
} from '../../src/mexerica/device-apps/contract.ts'
import type { AccessApp } from '../main/mexerica/device-apps/index.ts'

const ASKABLE: ReadonlySet<string> = new Set(['calendar', 'reminders', 'contacts', 'notes'])

const APP_NAMES: Record<AccessApp, () => string> = {
  calendar: () => t('Calendar|deviceApp'),
  reminders: () => t('Reminders|deviceApp'),
  contacts: () => t('Contacts|deviceApp'),
  notes: () => t('Notes|deviceApp'),
}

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
  readDestinations: (
    root: string,
    app: DeviceDestinationApp,
  ) => ReturnType<typeof readDeviceAppDestinations>
  release: (app: DeviceDestinationApp, targets: string[], on: boolean) => Promise<boolean>
  /** Whether the window that asked is the one in front. */
  inFront: (sender: unknown) => boolean
  /** The apps the server offers on a Mac right now. */
  offered: () => Promise<readonly string[]>
  /** The main process's own question, which no page or renderer can answer. */
  confirm: (sender: unknown, app: AccessApp) => Promise<boolean>
  openExternal: (url: string) => Promise<void>
  platform: () => NodeJS.Platform
}

const liveDeps: LocalDeps = {
  bundleRoot: deviceAppsBundleRoot,
  deviceId: () => readDeviceIdentity().deviceId,
  readAccess: readDeviceAppsAccess,
  requestAccess: requestDeviceAppAccess,
  readDestinations: (root, app) => readDeviceAppDestinations(root, app),
  release: (app, targets, on) => releaseDeviceAppDestinations(app, targets, on),
  inFront: (sender) => {
    const win = BrowserWindow.fromWebContents(sender as Electron.WebContents)

    return Boolean(win?.isFocused() && win.isVisible())
  },
  offered: async () =>
    (await readDeviceAppsCapabilities()).apps
      .filter((offer) => offer.platforms.includes('macos'))
      .map((offer) => offer.app),
  confirm: (sender, app) => {
    const name = APP_NAMES[app]()

    return showAppDialog(BrowserWindow.fromWebContents(sender as Electron.WebContents), {
      title: t('Allow in macOS'),
      message: t('Ask macOS to let Mexerica use {app}?', { app: name }),
      detail: t(
        'macOS asks you once. Bots use {app} only as you allow each one on the Device apps screen.',
        { app: name },
      ),
      confirmLabel: t('Ask for access'),
    })
  },
  openExternal: (url) => shell.openExternal(url),
  platform: () => process.platform,
}

const askable = (app: unknown): app is AccessApp => typeof app === 'string' && ASKABLE.has(app)

/** One calendar or list, or a default one with the `default` marker; nothing else is kept. */
const isTargets = (targets: unknown): targets is string[] =>
  Array.isArray(targets) &&
  targets.length > 0 &&
  targets.length <= 2 &&
  targets.every(isDestinationId)

export function deviceAppsLocalChannels(deps: LocalDeps = liveDeps) {
  /** Null while the server offers the app and macOS has not been asked; else why not to ask. */
  const notAskable = async (root: string, app: AccessApp) => {
    if (!(await deps.offered()).includes(app)) return 'unsupported'
    const status = (await deps.readAccess(root))?.[app]

    return status === 'not_determined' ? null : (status ?? 'unsupported')
  }

  return {
    /** Null before the local runtime starts; unsupported only when the app knows it is. */
    'agent:mexericaDeviceAppsThisMac': async (): Promise<LocalDeviceApps> => {
      if (deps.platform() !== 'darwin') return { unsupported: true }

      const root = deps.bundleRoot()

      if (!root) return null
      const apps = await deps.readAccess(root)

      return apps ? { deviceId: deps.deviceId(), apps } : { unsupported: true }
    },
    /**
     * The system prompt, only for a window in front, an app the server offers that macOS has not
     * been asked about, and only once the person says yes to the main process's own question: a
     * renderer calling this alone never reaches the helper. The offer and macOS's answer are read
     * again after the question, since either may have changed while it was open.
     */
    'agent:mexericaDeviceAppsRequestAccess': async (
      event: { sender?: unknown } | undefined,
      app: unknown,
    ): Promise<string> => {
      const root = deps.bundleRoot()

      if (deps.platform() !== 'darwin' || !root || !askable(app)) return 'unsupported'
      if (!deps.inFront(event?.sender)) return 'not_in_front'
      const before = await notAskable(root, app)

      if (before) return before
      if (!(await deps.confirm(event?.sender, app))) return 'cancelled'
      const after = await notAskable(root, app)

      if (after) return after
      if (!deps.inFront(event?.sender)) return 'not_in_front'

      return await deps.requestAccess(root, app)
    },
    /** This Mac's writable calendars, lists or Notes folders, for this screen only; no prompt. */
    'agent:mexericaDeviceAppsDestinations': async (
      _e: unknown,
      app: unknown,
    ): Promise<DeviceDestinations | null> => {
      const root = deps.bundleRoot()

      if (deps.platform() !== 'darwin' || !root || !isDestinationApp(app)) return null

      return deps.readDestinations(root, app)
    },
    /** Which calendars, lists or Notes folders Bots may write to; only ids and `default` stay. */
    'agent:mexericaDeviceAppsRelease': async (
      _e: unknown,
      app: unknown,
      targets: unknown,
      on: unknown,
    ): Promise<boolean> => {
      if (deps.platform() !== 'darwin' || !isDestinationApp(app) || typeof on !== 'boolean')
        return false
      if (!isTargets(targets)) return false

      return deps.release(app, targets, on)
    },
    'agent:mexericaDeviceAppsOpenSettings': async (_e: unknown, app: unknown) => {
      if (deps.platform() !== 'darwin' || !askable(app)) return false
      await deps.openExternal(SETTINGS_PANES[app])

      return true
    },
  }
}
