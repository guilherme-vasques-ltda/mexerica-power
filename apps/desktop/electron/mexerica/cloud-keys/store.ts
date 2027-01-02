// Where "release on its own" and its record are kept. The file alone could be written by any program
// of the same user, an Agent's included, so the system keychain, beside this device's Vault key,
// holds the file's digest: a file this app did not write last counts as none. It names the Vault
// device too, so it ends with the device's place in the Vault.
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'
import { signedIn } from '../../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'

import type { AutoStore, Kept } from './auto.ts'

const keychain = keychainFor(credentialServices.vault)

async function where(userId: string) {
  const { api } = await signedIn()

  return {
    item: `${userId}@${api}#cloud-keys`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `cloud-keys-${userId}.yaml`),
  }
}

const digest = (kept: string) => createHash('sha256').update(kept).digest('hex')

export function autoStore(deviceId: () => Promise<string | undefined>): AutoStore {
  return {
    read: async (userId) => {
      const { item, file } = await where(userId)
      const { kept } = (await readYaml<{ kept?: unknown }>(file)) ?? {}

      if (typeof kept !== 'string') return {}
      // A dev build has no keychain, as for the Vault key itself.
      if (secureStorageEnabled() && (await keychain.get(item)) !== digest(kept)) return {}
      const { device, ...rest } = JSON.parse(kept) as Kept & { device?: string }

      return device && device === (await deviceId()) ? rest : {}
    },
    write: async (userId, next) => {
      const { item, file } = await where(userId)
      const kept = JSON.stringify({ ...next, device: await deviceId() })

      await writeYaml(file, { kept })
      if (secureStorageEnabled()) await keychain.set(item, digest(kept))
    },
  }
}

export async function forgetCloudKeysAuto(): Promise<void> {
  const { userId } = await signedIn()

  if (!userId) return
  const { item, file } = await where(userId)

  if (secureStorageEnabled()) await keychain.delete(item).catch(() => null)
  await fs.rm(file, { force: true })
}
