// The Vault key this device opened with the Vault password (MEP-1017), kept where this app keeps
// its own device key: the system keychain in a packaged app, a file only this user reads in a dev
// build. It stays in the main process; the window never sees it.
import fs from 'node:fs/promises'
import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'
import { signedIn } from '../../account-request.ts'
import { buildAtlasError } from '../../atlas/error.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'
import { t } from '../../main/i18n.ts'

export type KeptVaultKey = { publicKey: string; privateKey: string }

const keychain = keychainFor(credentialServices.vault)

async function where() {
  const { api, userId } = await signedIn()

  if (!userId) throw buildAtlasError(t('Sign in again to use the vault.'), 'vault_desktop')

  return {
    item: `${userId}@${api}#vault-password`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `vault-password-${userId}.yaml`),
  }
}

export async function loadVaultKey(): Promise<KeptVaultKey | null> {
  const { item, file } = await where()

  if (secureStorageEnabled()) {
    const stored = await keychain.get(item)

    return stored ? (JSON.parse(stored) as KeptVaultKey) : null
  }
  const stored = await readYaml<Partial<KeptVaultKey>>(file)

  return stored?.publicKey && stored.privateKey ? (stored as KeptVaultKey) : null
}

export async function saveVaultKey(key: KeptVaultKey): Promise<void> {
  const { item, file } = await where()

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(key))
  else await writeYaml(file, key)
}

export async function forgetVaultKey(): Promise<void> {
  const { item, file } = await where()

  if (secureStorageEnabled()) await keychain.delete(item).catch(() => null)
  else await fs.rm(file, { force: true })
}
