import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { app, Menu, nativeImage, Tray } from 'electron'

import { BRAND_NAME } from '../../../src/mexerica/brand.ts'
import { onMainLocaleChange } from '../i18n-electron.ts'
import { t } from '../i18n.ts'

import { appIconPath, onAppIconApplied, readAppIcon } from './app-icon.ts'

import type { AppIconId } from '../../../src/mexerica/appIcons.ts'

let tray: Tray | null = null
let installing = false

/**
 * Whether closing the last window hides the app instead of quitting it. A Mac app always
 * outlives its windows; on Windows and Linux only while its icon sits in the tray, where
 * the person can open it again or quit it.
 */
export function closeHidesLastWindow(): boolean {
  return process.platform === 'darwin' || tray !== null
}

const run = async (file: string, args: string[]) =>
  (await promisify(execFile)(file, args, { timeout: 2000 })).stdout

/**
 * Electron shows a Linux tray icon through the StatusNotifierItem host. GNOME without the
 * AppIndicator extension has none, and the icon would never appear: the app would then
 * vanish on close with no way to quit it, so there it keeps quitting as before.
 */
export async function linuxHasTrayHost(): Promise<boolean> {
  const watcher = 'org.kde.StatusNotifierWatcher'
  const probes: [string, string[]][] = [
    [
      'gdbus',
      [
        'call',
        '--session',
        '--dest',
        'org.freedesktop.DBus',
        '--object-path',
        '/org/freedesktop/DBus',
        '--method',
        'org.freedesktop.DBus.NameHasOwner',
        watcher,
      ],
    ],
    [
      'dbus-send',
      [
        '--session',
        '--print-reply',
        '--dest=org.freedesktop.DBus',
        '/org/freedesktop/DBus',
        'org.freedesktop.DBus.NameHasOwner',
        `string:${watcher}`,
      ],
    ],
  ]

  for (const [file, args] of probes) {
    try {
      return /\btrue\b/.test(await run(file, args))
    } catch {
      // Tool missing or no session bus: try the next one.
    }
  }

  return false
}

function trayImage(icon: AppIconId) {
  const source = nativeImage.createFromPath(appIconPath(icon))

  if (source.isEmpty()) return source
  if (process.platform !== 'win32') return source.resize({ width: 32, height: 32, quality: 'best' })
  const image = nativeImage.createEmpty()

  for (const scaleFactor of [1, 2]) {
    const size = 16 * scaleFactor

    image.addRepresentation({
      scaleFactor,
      buffer: source.resize({ width: size, height: size, quality: 'best' }).toPNG(),
    })
  }

  return image
}

function trayMenu(show: () => void) {
  return Menu.buildFromTemplate([
    { label: t('Open {account}', { account: BRAND_NAME }), click: show },
    { type: 'separator' },
    { label: t('Quit {app}', { app: BRAND_NAME }), click: () => app.quit() },
  ])
}

/** Puts the app in the Windows notification area or the Linux tray, where one is shown. */
export async function installTray(
  show: () => void,
  hasTrayHost: () => Promise<boolean> = linuxHasTrayHost,
): Promise<void> {
  if (installing || (process.platform !== 'win32' && process.platform !== 'linux')) return
  installing = true
  if (process.platform === 'linux' && !(await hasTrayHost())) {
    installing = false
    console.warn('[tray] no tray on this desktop; closing the last window quits the app')

    return
  }
  const created = new Tray(trayImage(readAppIcon()))

  created.setToolTip(BRAND_NAME)
  created.setContextMenu(trayMenu(show))
  created.on('click', show)
  onMainLocaleChange(() => created.setContextMenu(trayMenu(show)))
  onAppIconApplied((icon) => created.setImage(trayImage(icon)))
  tray = created
}
