import { BrowserWindow } from 'electron'

import { resetAnalyticsUser } from '../analytics'
import { commitConfigIf } from '../auth/config.ts'
import { authSession } from '../auth-session.ts'
import * as k8s from '../k8s'
import { forgetNoticeSilence } from '../mexerica/notice-silence.ts'
import * as podExec from '../pod-exec'
import * as terminal from '../terminal'
import { raiseWindow } from '../window-raise'

import { followAccount } from './account-leave-core.ts'

let reloadWaiters = new Set<() => void>()

/**
 * Resolves once the windows start reloading as the next account. Taken before
 * a switch, so work for the next account (a link to open) waits for its page
 * rather than reaching the one about to go; `cancel` if the switch did not happen.
 */
export function nextReload(): { reloaded: Promise<void>; cancel: () => void } {
  let resolve!: () => void
  const reloaded = new Promise<void>((r) => {
    resolve = r
  })

  reloadWaiters.add(resolve)

  return { reloaded, cancel: () => reloadWaiters.delete(resolve) }
}

// A page that does not answer never holds an account change.
const ANSWER_MS = 2_000

/**
 * Asked before an account change somebody started: whether every window can let its page go. Each
 * page gets the question a closing one gets, so one with a meeting or a document not saved comes
 * to the front and says what to do first.
 */
export async function mayLeaveAccount(): Promise<boolean> {
  const answers = await Promise.all(
    BrowserWindow.getAllWindows().map(async (win) => {
      // A window with no page yet has nothing to lose, and would never answer.
      if (win.isDestroyed() || !win.webContents.getURL()) return true
      const free = await Promise.race([
        win.webContents
          .executeJavaScript(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`)
          .catch(() => true) as Promise<boolean>,
        new Promise<true>((resolve) => setTimeout(resolve, ANSWER_MS, true)),
      ])

      if (!free && !win.isDestroyed()) raiseWindow(win)

      return free
    }),
  )

  return answers.every(Boolean)
}

/**
 * Reloads a window. A page can still refuse: with nobody signed in it stays, for its owner to sign
 * in again and go on; with another account in use it is told to put its work away and reload.
 */
function reloadWindow({ webContents: page }: BrowserWindow): void {
  const refused = () => {
    if (authSession.context().token) page.send('account:left')
  }

  page.once('will-prevent-unload', refused)
  page.once('did-navigate', () => page.removeListener('will-prevent-unload', refused))
  page.reload()
}

/** Reloads every window as the account now in use, and tells whoever waits for it. */
export function reloadWindows(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) reloadWindow(win)
  }
  const waiters = reloadWaiters

  reloadWaiters = new Set()
  for (const resolve of waiters) resolve()
}

// Wires leaving an account to the app (account-leave-core.ts), once, as
// main.ts loads.
followAccount(authSession, {
  settled: () =>
    commitConfigIf(
      () => true,
      () => Promise.resolve(null),
    ),
  teardown: () => {
    k8s.stopAllPortForwards()
    terminal.closeAllSshSessions()
    // Closes exec sessions and deletes any node-shell pods.
    podExec.closeAllPodExecSessions()
    resetAnalyticsUser()
    forgetNoticeSilence()
  },
  reload: reloadWindows,
})
