// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests on the computer itself: the password vault, the installed apps and the session.
import { join } from 'node:path'

import { ipcMain } from 'electron'

import { activeLocaleCode } from '../../../i18n.ts'
import { knownSite } from '../open-names.ts'
import { effectiveQuickSettings } from '../settings-wire.ts'
import { VOLUME_STEPS } from '../mac-settings.ts'
import { desktopApps } from '../windows-apps.ts'

import { systemVault } from './desktop-vault.ts'
import { createSavedHost } from './host.ts'
import { createSavedStore } from './store.ts'
import { yoursOnDesktop } from './yours-desktop.ts'

import type { PanelState, createDesktopSession } from '../desktop-session.ts'
import type { SavedHostDeps } from './host.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>

export function startSaved(
  core: Core,
  state: PanelState,
  trusted: SavedHostDeps['trusted'],
  steps: SavedHostDeps['steps'],
  hands: Parameters<typeof yoursOnDesktop>[1] | undefined,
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
    store: createSavedStore(join(core.dir, 'skyberga-saved-v1'), systemVault),
    on: () =>
      process.platform === 'darwin' &&
      account() !== null &&
      effectiveQuickSettings(core.values()).saved,
    locale: activeLocaleCode,
    grant: () => core.controller.grant(),
    work: core.work,
    answering: () => core.chat.current()?.status === 'working',
    async volume(change) {
      const grant = core.controller.grant()
      const signal = grant && core.controller.signalFor(grant)

      return (await core.settings.change(VOLUME_STEPS[change], signal)) === 'done'
    },
    async target(name) {
      const app = await apps.resolve(name)

      if (app && app !== 'ambiguous') return { action: 'open_app', app: name }
      const url = app ? null : knownSite(name)

      return url ? { action: 'open_url', url } : null
    },
    barChanged: () => state.barMoved?.(),
    forgetPurchase: core.purchase.forget,
    ...(hands && { yours: yoursOnDesktop(core, hands) }),
    mayAsk: () => core.takesHelp(core.active()?.conversationId ?? ''),
    ask(text) {
      const place = core.active()

      return place && core.chat.help(place, text)
    },
  })
  // The person is writing a password in the middle of it: a request keeps a stop there, and no more.
  const offSecure = core.controller.subscribe((snapshot) => {
    if (snapshot.state !== 'paused_human' || snapshot.pauseReason !== 'secureInput') return
    const job = steps.current()
    const working = job?.status === 'running' || job?.status === 'paused'

    host.recorder.yours(working ? job.steps.length : null)
  })

  return {
    ...host,
    dispose() {
      offSecure()
      host.dispose()
    },
  }
}
