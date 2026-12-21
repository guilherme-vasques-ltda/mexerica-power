// The live device behind vault-confirm.ts: on a Mac, Electron's promptTouchID, which asks for
// Touch ID, an Apple Watch or the Mac's password (user presence), so a Mac always asks and a
// failure is a no; nothing to ask elsewhere (Windows Hello is a later step). The system's lock and
// sleep events, a clock that never goes back, and the account as the app holds it now.
import { app, powerMonitor, systemPreferences } from 'electron'

import { signedIn } from '../account-request.ts'
import { t } from '../main/i18n.ts'
import { allItems, loadDevice } from '../vault/vault.ts'

import { deviceConfirm, vaultGate } from './vault-confirm.ts'

import type { SignedIn } from '../account-request.ts'

const confirm = deviceConfirm({
  canAsk: () => process.platform === 'darwin',
  ask: (reason) => systemPreferences.promptTouchID(reason),
  now: () => performance.now(),
  onLock: (forget) => {
    powerMonitor.on('lock-screen', forget)
    powerMonitor.on('suspend', forget)
    app.on('before-quit', forget)
  },
})

export const vaultConfirmGate = vaultGate({
  confirm,
  account: () => signedIn(),
  items: allItems,
  own: async () => (await loadDevice())?.deviceId ?? null,
  words: {
    show: (name) => t('show the value of {name}', { name }),
    share: (name) => t('let more devices use {name}', { name }),
  },
})

/** Trusting a compared device hands it the items it missed: asked like any wider access. */
export const confirmTrust = (sender: number, device: string) =>
  vaultConfirmGate.require(sender, t('let {device} open your vault items', { device }))

export type EntryConfirmKind = 'show' | 'copy' | 'share'

/** The typed Vault screens' ask (MEP-1568): the entry is named by its title; `since` is the
 *  account read before the entry was. */
export const entryConfirm = (
  sender: number,
  kind: EntryConfirmKind,
  name: string,
  since?: SignedIn,
) =>
  vaultConfirmGate.require(
    sender,
    kind === 'show'
      ? t('show the value of {name}', { name })
      : kind === 'copy'
        ? t('copy the value of {name}', { name })
        : t('let more devices use {name}', { name }),
    since,
  )
