// The key a restart is about to give this device (MEP-539), kept apart from the Vault key in the
// same place before it is sent: when the server's answer is lost, the device the server made
// for it is found again by this key alone, and nothing about the current key changes meanwhile.
import fs from 'node:fs/promises'
import path from 'node:path'

import { credentialServices } from '../../../../brand/credential-services.ts'

import { signedIn } from '../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../auth/token-store.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'
import { fail } from '../vault/vault.ts'

export type PendingKey = { privateKey: string; publicKey: string }

const keychain = keychainFor(credentialServices.vault)

async function where() {
  const { api, userId } = await signedIn()

  if (!userId) throw fail('Sign in again to use the vault.')

  return {
    item: `${userId}@${api}#restart`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `vault-${userId}-restart.yaml`),
  }
}

export const pendingKey = {
  async load(): Promise<PendingKey | null> {
    const { item, file } = await where()

    if (secureStorageEnabled()) {
      const stored = await keychain.get(item)

      return stored ? (JSON.parse(stored) as PendingKey) : null
    }
    const stored = await readYaml<Partial<PendingKey>>(file)

    return stored?.privateKey && stored.publicKey ? (stored as PendingKey) : null
  },
  async save(key: PendingKey): Promise<void> {
    const { item, file } = await where()

    if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(key))
    else await writeYaml(file, key)
  },
  async clear(): Promise<void> {
    const { item, file } = await where()

    if (secureStorageEnabled()) await keychain.delete(item).catch(() => null)
    else await fs.rm(file, { force: true })
  },
}
