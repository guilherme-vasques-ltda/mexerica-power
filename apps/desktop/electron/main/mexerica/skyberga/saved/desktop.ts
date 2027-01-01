// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests on the computer itself: the password vault, the installed apps and the session.
import { join } from 'node:path'

import { ipcMain, safeStorage } from 'electron'

import { activeLocaleCode } from '../../../i18n.ts'
import { knownSite } from '../open-names.ts'
import { effectiveQuickSettings } from '../settings-wire.ts'
import { setVolume } from '../volume.ts'
import { desktopApps } from '../windows-apps.ts'

import { createSavedHost } from './host.ts'
import { createSavedStore } from './store.ts'

import type { PanelState, createDesktopSession } from '../desktop-session.ts'
import type { SavedHostDeps } from './host.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>

const vault = () =>
  safeStorage.isEncryptionAvailable()
    ? {
        seal: (text: string) => safeStorage.encryptString(text),
        open: (bytes: Buffer) => safeStorage.decryptString(bytes),
      }
    : null

export function startSaved(
  core: Core,
  state: PanelState,
  trusted: SavedHostDeps['trusted'],
  steps: SavedHostDeps['steps'],
) {
  const apps = desktopApps(core.root, () => core.values().userApps.map(({ bundleId }) => bundleId))
  const account = () => {
    try {
      return core.account()
    } catch {
      return null
    }
  }
  const host = createSavedHost({
    ipc: ipcMain,
    trusted,
    account,
    steps,
    store: createSavedStore(join(core.dir, 'skyberga-saved-v1'), vault),
    on: () =>
      process.platform === 'darwin' &&
      account() !== null &&
      effectiveQuickSettings(core.values()).saved,
    locale: activeLocaleCode,
    grant: () => core.controller.grant(),
    work: core.work,
    answering: () => core.chat.current()?.status === 'working',
    volume: setVolume,
    async target(name) {
      const app = await apps.resolve(name)

      if (app && app !== 'ambiguous') return { action: 'open_app', app: name }
      const url = app ? null : knownSite(name)

      return url ? { action: 'open_url', url } : null
    },
    barChanged: () => state.barMoved?.(),
    forgetPurchase: core.purchase.forget,
    mayAsk: () => core.takesHelp(core.active()?.conversationId ?? ''),
    ask(text) {
      const place = core.active()

      return place && core.chat.help(place, text)
    },
  })
  // The person is writing a password in the middle of it: that request has a part only they know.
  const offSecure = core.controller.subscribe((snapshot) => {
    if (snapshot.state !== 'paused_human' || snapshot.pauseReason !== 'secureInput') return
    const status = steps.current()?.status

    if ('steps' in host.recorder.now() || status === 'running' || status === 'paused')
      host.recorder.spoil('secret')
  })

  return {
    ...host,
    dispose() {
      offSecure()
      host.dispose()
    },
  }
}
