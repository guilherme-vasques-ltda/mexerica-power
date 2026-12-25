// Main-process side of "Show on screen": the system shortcut (on by default, saved under
// userData), the frozen screen and the floating panel. One window of the app runs the session;
// if it closes or reloads, everything here closes and the picture goes with it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

import { app, BrowserWindow, desktopCapturer, globalShortcut, screen } from 'electron'

import { isValidShortcut } from '../../../../../../packages/personal-areas/src/global-dictation.ts'
import { parseShowOnScreenSettings } from '../../../../shared/mexerica/show-on-screen.ts'
import { appWindow } from '../../../mexerica/app-window.ts'
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { captureHeld } from '../../../mexerica/vault-totp/capture-guard.ts'
import { raiseWindow } from '../../../window-raise.ts'
import { savePastedAttachments } from '../../dialogs.ts'
import { t } from '../../i18n.ts'
import { bundleRoot } from '../../local-runtime/index.ts'
import { focusedAppWindow, showMainWindow } from '../../windows.ts'
import { meetingHoldsMic } from '../global-dictation-bridge.ts'
import {
  askScreenPermission,
  protectedNames,
  screenBlocked,
  userProtectedApps,
} from '../screen-guard/access.ts'
import { isProtectedSurface } from '../screen-guard/protected.ts'
import { readSurface } from '../skyberga/surface-look.ts'

import { freezeScreen } from './capture.ts'
import { createPanel, openSelection } from './windows.ts'

import type {
  PanelView,
  RegionResult,
  ShowOnScreenSettings,
} from '../../../../shared/mexerica/show-on-screen.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

let settings: ShowOnScreenSettings = parseShowOnScreenSettings(null)
let registered: string | null = null
let owner: WebContents | null = null
let selecting: { cancel: () => void } | null = null
const watched = new WeakSet<WebContents>()
/** Pictures written for a message; only these may be removed from here. */
const saved = new Set<string>()

const panel = createPanel((action) => {
  if (owner && !owner.isDestroyed()) owner.send('show-on-screen:action', action)
})

const settingsFile = () => join(app.getPath('userData'), 'show-on-screen.json')

function readSettings(): ShowOnScreenSettings {
  try {
    return parseShowOnScreenSettings(JSON.parse(readFileSync(settingsFile(), 'utf8')))
  } catch {
    return parseShowOnScreenSettings(null)
  }
}

function saveSettings(): void {
  try {
    writeFileSync(settingsFile(), JSON.stringify(settings))
  } catch {
    // An unwritable profile keeps today's choice for this run only.
  }
}

function closeAll(): void {
  selecting?.cancel()
  selecting = null
  panel.close()
  owner = null
}

/** The window that runs the session; what it opened closes with its page. */
function own(sender: WebContents): boolean {
  if (owner && owner !== sender && !owner.isDestroyed()) return false
  owner = sender
  if (watched.has(sender)) return true
  watched.add(sender)
  const gone = () => {
    if (owner === sender) closeAll()
  }

  sender.on('did-navigate', gone)
  sender.on('render-process-gone', gone)
  sender.once('destroyed', gone)

  return true
}

function onShortcut(): void {
  const press = { meeting: meetingHoldsMic() }

  if (owner && !owner.isDestroyed()) {
    panel.focus()
    owner.send('show-on-screen:triggered', press)

    return
  }
  const target = focusedAppWindow()

  if (target) target.webContents.send('show-on-screen:triggered', press)
  else showMainWindow()
}

function unregister(): void {
  if (!registered) return
  try {
    globalShortcut.unregister(registered)
  } catch {
    // Nothing left to release during teardown.
  }
  registered = null
}

export function configureShowOnScreen(
  patch: Partial<ShowOnScreenSettings>,
  { persist } = { persist: true },
): { ok: boolean; error?: string; state: ShowOnScreenSettings } {
  const shortcut = typeof patch?.shortcut === 'string' ? patch.shortcut.trim() : settings.shortcut
  const enabled = typeof patch?.enabled === 'boolean' ? patch.enabled : settings.enabled

  if (!isValidShortcut(shortcut))
    return {
      ok: false,
      error: t('Use at least one modifier key with a letter, number or function key.'),
      state: settings,
    }
  unregister()
  let taken = false

  if (enabled)
    try {
      taken = !globalShortcut.register(shortcut, onShortcut)
    } catch {
      taken = true
    }
  settings = { enabled: enabled && !taken, shortcut }
  if (settings.enabled) registered = shortcut
  else {
    if (owner && !owner.isDestroyed()) owner.send('show-on-screen:action', { kind: 'cancel' })
    closeAll()
  }
  if (taken)
    return {
      ok: false,
      error: t('Another app already uses this shortcut. Choose a different one.'),
      state: settings,
    }
  if (persist) saveSettings()

  return { ok: true, state: settings }
}

export function initShowOnScreen(): void {
  configureShowOnScreen(readSettings(), { persist: false })
}

export function disposeShowOnScreen(): void {
  unregister()
  closeAll()
}

/** Whether a protected app is in front. The app itself may be framed, like any other window. */
function frontProtected(): boolean {
  if (process.platform !== 'darwin') return false
  const guard = join(bundleRoot(), 'skyberga-guard')
  const surface = existsSync(guard) ? readSurface(guard) : null

  return Boolean(
    surface &&
    !isOwnApp({ pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }) &&
    isProtectedSurface(surface, userProtectedApps()),
  )
}

async function select(sender: WebContents): Promise<RegionResult> {
  if (selecting || !own(sender)) return { ok: false, reason: 'cancelled' }
  let stopped = false
  const mine = {
    cancel: () => {
      stopped = true
    },
  }

  selecting = mine
  try {
    const frozen = await freezeScreen({
      platform: process.platform,
      sessionType: process.env.XDG_SESSION_TYPE,
      held: captureHeld,
      permissionBlocked: screenBlocked,
      frontProtected,
      protectedNames,
      ownSourceIds: () =>
        BrowserWindow.getAllWindows()
          .filter((win) => !win.isDestroyed())
          .map((win) => win.getMediaSourceId()),
      displays: () => screen.getAllDisplays(),
      display: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()),
      getSources: (options) => desktopCapturer.getSources(options),
    })

    if (stopped) return { ok: false, reason: 'cancelled' }
    if (!frozen.ok) return frozen
    panel.place(frozen.display)
    const selection = openSelection(frozen)

    mine.cancel = selection.cancel

    return await selection.result
  } finally {
    if (selecting === mine) selecting = null
  }
}

export const showOnScreenChannels = {
  'show-on-screen:get-state': () => settings,
  'show-on-screen:configure': (event: IpcMainInvokeEvent, patch: Partial<ShowOnScreenSettings>) =>
    appWindow(event) ? configureShowOnScreen(patch) : { ok: false, state: settings },
  'show-on-screen:select': (event: IpcMainInvokeEvent): Promise<RegionResult> | RegionResult =>
    appWindow(event) && settings.enabled
      ? select(event.sender)
      : { ok: false, reason: 'cancelled' },
  'show-on-screen:cancel-select': (event: IpcMainInvokeEvent) => {
    if (owner === event.sender) selecting?.cancel()
  },
  'show-on-screen:panel': (event: IpcMainInvokeEvent, view: PanelView | null) => {
    if (!appWindow(event) || !own(event.sender)) return
    panel.show(view)
    if (!view) owner = null
  },
  'show-on-screen:save': async (event: IpcMainInvokeEvent, bytes: unknown) => {
    if (!appWindow(event) || !(bytes instanceof Uint8Array) || bytes.length === 0) return null
    const [path] = await savePastedAttachments({
      files: [{ name: `tela-${String(Date.now())}.png`, type: 'image/png', bytes }],
    })

    if (path) saved.add(path)

    return path ?? null
  },
  'show-on-screen:discard': async (event: IpcMainInvokeEvent, path: unknown) => {
    if (appWindow(event) && typeof path === 'string' && saved.delete(path))
      await rm(path, { force: true })
  },
  'show-on-screen:allow-screen': async (event: IpcMainInvokeEvent) => {
    if (appWindow(event)) await askScreenPermission()
  },
  'show-on-screen:raise': (event: IpcMainInvokeEvent) => {
    if (appWindow(event)) raiseWindow(BrowserWindow.fromWebContents(event.sender))
  },
} as const
