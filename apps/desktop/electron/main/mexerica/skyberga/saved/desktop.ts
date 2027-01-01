// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests on this computer: the host with the real windows, apps, volume and files.
import { BrowserWindow, ipcMain } from 'electron'

import { activeLocaleCode } from '../../../i18n.ts'
import { effectiveQuickSettings } from '../settings-wire.ts'
import { setVolume } from '../volume.ts'
import { desktopApps } from '../windows-apps.ts'

import { savedFiles } from './files.ts'
import { createSavedHost } from './host.ts'
import { createTarget } from './target.ts'

import type { createDesktopSession } from '../desktop-session.ts'
import type { SavedHostDeps } from './host.ts'

export function startSaved(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  given: Pick<SavedHostDeps, 'trusted' | 'engine' | 'handled' | 'moved'>,
) {
  const apps = desktopApps(core.root, () => core.values().userApps.map(({ bundleId }) => bundleId))

  return createSavedHost({
    ...given,
    ipc: ipcMain,
    windows: () => BrowserWindow.getAllWindows().map((win) => win.webContents),
    controller: core.controller,
    work: core.work,
    busy: () => core.chat.current()?.status === 'working',
    volume: (change) => setVolume(change),
    locale: activeLocaleCode,
    on: () => process.platform === 'darwin' && effectiveQuickSettings(core.values()).saved,
    account: core.account,
    store: savedFiles(),
    target: createTarget(apps),
  })
}
