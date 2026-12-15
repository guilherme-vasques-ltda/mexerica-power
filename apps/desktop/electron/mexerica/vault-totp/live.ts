// The live wiring of one-time codes for logins (MEP-804): the OS credential store, the signed-in
// account, this device's Vault id and the typed-entry client. Tests use the factories instead.
import { credentialServices } from '../../../../../brand/credential-services.ts'
import { signedIn } from '../../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { fail, loadDevice } from '../../vault/vault.ts'
import { createEntryClient } from '../vault-entries/client.ts'

import { createSetups } from './setup.ts'
import { createTotpStore } from './store.ts'

/** Its own service in the credential store, apart from the Vault's device key. */
export const TOTP_SERVICE = `${credentialServices.vault}.totp`

export const entryClient = createEntryClient()

/** The signed-in account and this device's id in the Vault. */
export async function totpWho() {
  const { api, userId } = await signedIn()
  const device = await loadDevice()

  if (!userId || !device) throw fail('Sign in and add this device to the Vault first.')

  return { userId, api, deviceId: device.deviceId }
}

/** The signed-in user now, or null. */
export const totpAccount = async () => (await signedIn().catch(() => null))?.userId ?? null

/** The login as this device opens it now; throws when it cannot. */
export async function totpLogin(id: string) {
  const { entry, revision } = await entryClient.read(id)

  return { title: entry.title, type: entry.type, revision }
}

export const totpStore = createTotpStore({
  secure: () => secureStorageEnabled(),
  keychain: keychainFor(TOTP_SERVICE),
  who: totpWho,
  login: totpLogin,
  listIds: async () => (await entryClient.list()).map((entry) => entry.id),
})

export const totpSetups = createSetups({ store: totpStore, account: totpAccount })
