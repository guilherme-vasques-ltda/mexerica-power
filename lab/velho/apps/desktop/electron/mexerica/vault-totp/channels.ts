// The IPC behind a login's one-time code (MEP-804). The Vault window asks for the code's state,
// opens the setup window, confirms the code after the login changed, and removes it. It never
// sends or receives the link, the key or a code: only the setup window's preload sends the link,
// on channels of its own that check it is that window (setup.ts). Every other channel answers
// the app's own window only (app-window.ts) and refuses any other sender before doing anything.
import { BrowserWindow } from 'electron'

import { appWindow } from '../app-window.ts'

import { totpStore, totpSetups, totpLogin, totpWho } from './live.ts'
import { openSetupWindow } from './setup-window.ts'
import { isLoginId } from './store-items.ts'

import type { SetupEvent, Setups } from './setup.ts'
import type { Session, TotpStore } from './store.ts'
import type { IpcMainInvokeEvent } from 'electron'

export type TotpChannelDeps = {
  store: Pick<TotpStore, 'state' | 'confirm' | 'remove'>
  setups: Setups
  /** The login as this device opens it now. */
  login: (id: string) => Promise<{ title: string; type: string; revision: number }>
  /** The session now: account, device and its signal; throws when there is none. */
  who: () => Promise<Session>
  /** The app window that asked, or null for any other sender. */
  parent: (event: IpcMainInvokeEvent) => BrowserWindow | null | undefined
  open: typeof openSetupWindow
}

const liveDeps = (): TotpChannelDeps => ({
  store: totpStore,
  setups: totpSetups,
  login: totpLogin,
  who: totpWho,
  parent: (event) => {
    const sender = appWindow(event)

    return sender && BrowserWindow.fromWebContents(sender)
  },
  open: openSetupWindow,
})

const isRevision = (revision: unknown): revision is number =>
  typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0

const denied = { ok: false, code: 'denied' } as const

export function vaultTotpChannels(deps: Partial<TotpChannelDeps> = {}) {
  let live: TotpChannelDeps | undefined
  // Built on first use: the live store and window load only in the app.
  const d = () => {
    live ??= { ...liveDeps(), ...deps }

    return live
  }

  const fromApp = (event: IpcMainInvokeEvent) => Boolean(d().parent(event))

  return {
    'vaultTotp:state': (event: IpcMainInvokeEvent, id: unknown) =>
      fromApp(event) && isLoginId(id) ? d().store.state(id) : { state: 'unavailable' },

    /** Opens the setup window for login `id` at the `revision` the person sees. */
    'vaultTotp:setup': async (event: IpcMainInvokeEvent, id: unknown, revision: unknown) => {
      const parent = d().parent(event)

      if (!parent || !isLoginId(id) || !isRevision(revision)) return denied
      const [login, who, state] = await Promise.all([
        d()
          .login(id)
          .catch(() => null),
        d()
          .who()
          .catch(() => null),
        d().store.state(id),
      ])

      if (!login || !who || state.state === 'unavailable') return { ok: false, code: 'unavailable' }
      if (login.type !== 'login') return { ok: false, code: 'not_a_login' }
      if (login.revision !== revision) return { ok: false, code: 'revision_changed' }
      const origins = 'origins' in state ? state.origins : []
      const how = await d()
        .open(d().setups, parent, { target: { ...who, id, revision }, title: login.title, origins })
        .catch(() => 'cancelled' as const)

      return how === 'saved' ? { ok: true } : { ok: false, code: 'cancelled' }
    },

    'vaultTotp:confirm': (event: IpcMainInvokeEvent, id: unknown, revision: unknown) =>
      fromApp(event) && isLoginId(id) && isRevision(revision)
        ? d().store.confirm(id, revision)
        : denied,

    'vaultTotp:remove': (event: IpcMainInvokeEvent, id: unknown) =>
      fromApp(event) && isLoginId(id) ? d().store.remove(id) : denied,

    // The setup window's own channels: setup.ts refuses every other sender.
    'vaultTotp:setupSave': (event: SetupEvent, nonce: unknown, form: unknown) =>
      d().setups.save(event, nonce, form),
    'vaultTotp:setupCancel': (event: SetupEvent, nonce: unknown) => d().setups.cancel(event, nonce),
  }
}
