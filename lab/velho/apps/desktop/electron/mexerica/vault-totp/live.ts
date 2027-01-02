// The live wiring of one-time codes for logins (MEP-804): the OS credential store, the signed-in
// account, this device's Vault id and the typed-entry client. Tests use the factories instead.
import { credentialServices } from '../../../../../brand/credential-services.ts'
import { signedIn, stillCurrent } from '../../account-request.ts'
import { keychainFor } from '../../auth/token-store.ts'
import { fail, loadDevice } from '../../vault/vault.ts'
import { createEntryClient } from '../vault-entries/client.ts'

import { totpSupported } from './platform.ts'
import { createSetups } from './setup.ts'
import { createTotpStore } from './store.ts'

/** Its own service in the credential store, apart from the Vault's device key. */
export const TOTP_SERVICE = `${credentialServices.vault}.totp`

export const entryClient = createEntryClient()

/**
 * One sign-in, as the store and setups use it from start to end: the account, its backend and
 * signal, and this device's Vault id read while that account stayed signed in.
 */
export async function totpWho() {
  const account = await signedIn()
  const device = await loadDevice()

  if (!account.userId || !device) throw fail('Sign in and add this device to the Vault first.')
  // The device read after another account signed in may be that account's.
  stillCurrent(account)

  return {
    userId: account.userId,
    api: account.api,
    deviceId: device.deviceId,
    signal: account.signal,
    account,
  }
}

/** The login as this device opens it now; throws when it cannot. */
export async function totpLogin(id: string) {
  const { entry, revision } = await entryClient.read(id)

  return { title: entry.title, type: entry.type, revision }
}

export const totpStore = createTotpStore({
  secure: () => totpSupported(),
  keychain: keychainFor(TOTP_SERVICE),
  who: totpWho,
  login: totpLogin,
  // The list goes out as the session's own account, never whoever is signed in by then.
  listIds: async (session) => (await entryClient.list(session.account)).map((entry) => entry.id),
})

export const totpSetups = createSetups({ store: totpStore })
