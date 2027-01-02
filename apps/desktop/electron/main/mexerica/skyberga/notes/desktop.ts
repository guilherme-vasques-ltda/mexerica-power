// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Notes for apps on the Mac itself: the window that chooses an app and the names of the installed ones.
import { dialog, ipcMain } from 'electron'

import { pickMacProtectedApp } from '../settings-native.ts'
import { desktopApps } from '../windows-apps.ts'

import { createNotesHost } from './host.ts'
import { notesStore } from './store.ts'

import type { createDesktopSession } from '../desktop-session.ts'
import type { NotesHostDeps } from './host.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>

export function startNotes(core: Core, trusted: NotesHostDeps['trusted']) {
  if (process.platform !== 'darwin') return
  const apps = desktopApps(core.root, () => core.values().userApps.map(({ bundleId }) => bundleId))
  const host = createNotesHost({
    ipc: ipcMain,
    trusted,
    store: notesStore(core.dir),
    account() {
      try {
        return core.account()
      } catch {
        return null
      }
    },
    pick: () => pickMacProtectedApp(dialog),
    async known({ bundleId, name }) {
      const app = await apps.resolveBundle(bundleId)

      // Nobody could tell its name on the screen: the one of its file stays.
      if (!app || app === 'ambiguous') return { bundleId, name }

      return app.sensitive || app.ownApp ? null : { bundleId, name: app.shown ?? app.name }
    },
  })
  const off = core.controller.subscribe(() => void host.refresh().catch(() => {}))

  return {
    noteFor: host.noteFor,
    dispose() {
      off()
      host.dispose()
    },
  }
}
