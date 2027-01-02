import fsSync from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow, nativeImage } from 'electron'

import { APP_ICON_DEFAULT, isAppIcon } from '../../../src/mexerica/appIcons.ts'

import type { AppIconId } from '../../../src/mexerica/appIcons.ts'

const file = () => path.join(app.getPath('userData'), 'app-icon.json')

/** The packaged app carries the images in Resources/app-icons; dev reads them from brand/. */
export function appIconPath(icon: AppIconId) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app-icons', `${icon}.png`)
    : path.join(
        app.getAppPath(),
        '..',
        '..',
        'brand',
        'assets',
        'logo',
        '05-icone-app',
        'opcoes',
        `${icon}.png`,
      )
}

export function readAppIcon(): AppIconId {
  try {
    const { icon } = JSON.parse(fsSync.readFileSync(file(), 'utf8')) as { icon?: unknown }

    if (isAppIcon(icon)) return icon
  } catch {
    // No choice saved yet.
  }

  return APP_ICON_DEFAULT
}

let applied: AppIconId = APP_ICON_DEFAULT
let followingWindows = false
const appliedListeners = new Set<(icon: AppIconId) => void>()

/** Runs after each change of the icon on Windows and Linux, so the tray follows it. */
export function onAppIconApplied(listener: (icon: AppIconId) => void) {
  appliedListeners.add(listener)
}

/**
 * Shows the icon while the app runs: on the Dock on macOS, on every window (and so the
 * taskbar) elsewhere. Finder, Spotlight and Start keep the packaged icon.
 */
export function applyAppIcon(icon: AppIconId) {
  if (process.platform === 'darwin') {
    if (icon === applied) return
    // An empty image hands the Dock back the bundle icon, the Icon Composer one on macOS 26.
    app.dock?.setIcon(icon === APP_ICON_DEFAULT ? nativeImage.createEmpty() : appIconPath(icon))
    applied = icon

    return
  }
  if (!followingWindows) {
    followingWindows = true
    app.on('browser-window-created', (_event, win) => {
      try {
        win.setIcon(appIconPath(applied))
      } catch {
        // A window that cannot take the image keeps the packaged icon.
      }
    })
  }
  for (const win of BrowserWindow.getAllWindows()) win.setIcon(appIconPath(icon))
  applied = icon
  for (const listener of appliedListeners) listener(icon)
}

export function setAppIcon(icon: unknown) {
  if (!isAppIcon(icon)) throw new Error(`Invalid app icon: ${String(icon)}`)
  applyAppIcon(icon)
  fsSync.writeFileSync(file(), JSON.stringify({ icon }), 'utf8')
}
