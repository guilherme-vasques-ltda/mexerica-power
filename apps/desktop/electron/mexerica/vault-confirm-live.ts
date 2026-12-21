// The live device behind vault-confirm.ts: Touch ID through Electron on a Mac, nothing to ask
// elsewhere (Windows Hello is a later step), the system's lock and sleep events, and the account
// as the app holds it now.
import { app, powerMonitor, systemPreferences } from 'electron'

import { signedIn } from '../account-request.ts'
import { t } from '../main/i18n.ts'
import { allItems } from '../vault/vault.ts'

import { deviceConfirm, vaultGate } from './vault-confirm.ts'

const confirm = deviceConfirm({
  canAsk: () => process.platform === 'darwin' && systemPreferences.canPromptTouchID(),
  ask: (reason) => systemPreferences.promptTouchID(reason),
  now: Date.now,
  onLock: (forget) => {
    powerMonitor.on('lock-screen', forget)
    powerMonitor.on('suspend', forget)
    app.on('before-quit', forget)
  },
})

export const vaultConfirmGate = vaultGate({
  confirm,
  account: async () => {
    const account = await signedIn()

    return `${String(account.epoch)}:${account.userId ?? ''}`
  },
  items: allItems,
  words: {
    show: (name) => t('show the value of {name}', { name }),
    share: (name) => t('let more devices use {name}', { name }),
  },
})

export type EntryConfirmKind = 'show' | 'copy' | 'share'

/** The typed Vault screens' ask (MEP-1568): the entry is named by its title. */
export const entryConfirm = (sender: number, kind: EntryConfirmKind, name: string) =>
  vaultConfirmGate.require(
    sender,
    kind === 'show'
      ? t('show the value of {name}', { name })
      : kind === 'copy'
        ? t('copy the value of {name}', { name })
        : t('let more devices use {name}', { name }),
  )
