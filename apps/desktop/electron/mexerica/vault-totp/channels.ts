// The IPC behind a login's one-time code (MEP-804). The Vault window asks for the code's state,
// opens the setup window, confirms the code after the login changed, and removes it. It never
// sends or receives the link, the key or a code: only the setup window's preload sends the link,
// on channels of its own that check it is that window (setup.ts).
import { BrowserWindow } from 'electron'

import { appWindow } from '../app-window.ts'

import { totpStore, totpSetups, totpLogin, totpAccount } from './live.ts'
import { openSetupWindow } from './setup-window.ts'

import type { SetupEvent, Setups } from './setup.ts'
import type { TotpStore } from './store.ts'
import type { IpcMainInvokeEvent } from 'electron'

export type TotpChannelDeps = {
  store: Pick<TotpStore, 'state' | 'confirm' | 'remove'>
  setups: Setups
  /** The login as this device opens it now. */
  login: (id: string) => Promise<{ title: string; type: string; revision: number }>
  account: () => Promise<string | null>
  /** The app window that asked, or null for any other sender. */
  parent: (event: IpcMainInvokeEvent) => BrowserWindow | null | undefined
  open: typeof openSetupWindow
}

const liveDeps = (): TotpChannelDeps => ({
  store: totpStore,
  setups: totpSetups,
  login: totpLogin,
  account: totpAccount,
  parent: (event) => {
    const sender = appWindow(event)

    return sender && BrowserWindow.fromWebContents(sender)
  },
  open: openSetupWindow,
})

const isId = (id: unknown): id is string => typeof id === 'string' && id.length > 0
const isRevision = (revision: unknown): revision is number =>
  typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0

export function vaultTotpChannels(deps: Partial<TotpChannelDeps> = {}) {
  let live: TotpChannelDeps | undefined
  // Built on first use: the live store and window load only in the app.
  const d = () => {
    live ??= { ...liveDeps(), ...deps }

    return live
  }

  return {
    'vaultTotp:state': (_e: unknown, id: unknown) =>
      isId(id) ? d().store.state(id) : { state: 'unavailable' },

    /** Opens the setup window for login `id` at the `revision` the person sees. */
    'vaultTotp:setup': async (event: IpcMainInvokeEvent, id: unknown, revision: unknown) => {
      const parent = d().parent(event)

      if (!parent || !isId(id) || !isRevision(revision)) return { ok: false, code: 'denied' }
      const [login, userId, state] = await Promise.all([
        d()
          .login(id)
          .catch(() => null),
        d().account(),
        d().store.state(id),
      ])

      if (!login || !userId || state.state === 'unavailable')
        return { ok: false, code: 'unavailable' }
      if (login.type !== 'login') return { ok: false, code: 'not_a_login' }
      if (login.revision !== revision) return { ok: false, code: 'revision_changed' }
      const origins = 'origins' in state ? state.origins : []
      const how = await d().open(d().setups, parent, {
        id,
        revision,
        userId,
        title: login.title,
        origins,
      })

      return how === 'saved' ? { ok: true } : { ok: false, code: 'cancelled' }
    },

    'vaultTotp:confirm': (_e: unknown, id: unknown, revision: unknown) =>
      isId(id) && isRevision(revision)
        ? d().store.confirm(id, revision)
        : { ok: false, code: 'denied' },

    'vaultTotp:remove': (_e: unknown, id: unknown) =>
      isId(id) ? d().store.remove(id) : { ok: false, code: 'denied' },

    // The setup window's own channels: setup.ts refuses every other sender.
    'vaultTotp:setupSave': (event: SetupEvent, nonce: unknown, form: unknown) =>
      d().setups.save(event, nonce, form),
    'vaultTotp:setupCancel': (event: SetupEvent, nonce: unknown) => d().setups.cancel(event, nonce),
  }
}
