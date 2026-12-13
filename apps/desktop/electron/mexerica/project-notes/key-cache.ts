// A copy of the person's notes keyring kept on this device (MEP-501), where it keeps its own vault
// key: in the system keychain, or a file only this user reads in a development build. If another
// client overwrites or removes the keyring in the Vault, this device writes it back instead of
// losing the only key to the private notes.
import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'

import { signedIn } from '../../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'

type Kept = { current: string; keys: Record<string, string>; retired?: Record<string, string> }

const keychain = keychainFor(credentialServices.vault)

async function place(teamId: string) {
  const { api, userId } = await signedIn()

  return {
    item: `${userId}@${api}#project-notes/${teamId}`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `project-notes-keys-${userId}.yaml`),
  }
}

export async function keptKeyring(teamId: string): Promise<Kept | null> {
  const { item, file } = await place(teamId)

  if (secureStorageEnabled()) {
    const stored = await keychain.get(item).catch(() => null)

    return stored ? (JSON.parse(stored) as Kept) : null
  }

  return (await readYaml<Record<string, Kept>>(file))?.[teamId] ?? null
}

/** Keeps every key it was ever given, so a later copy never drops one a note still needs. */
export async function keepKeyring(teamId: string, ring: Kept): Promise<void> {
  const { item, file } = await place(teamId)
  const before = await keptKeyring(teamId).catch(() => null)
  const kept: Kept = {
    current: ring.current,
    keys: { ...before?.keys, ...ring.keys },
    ...(ring.retired ? { retired: ring.retired } : {}),
  }

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(kept))
  else await writeYaml(file, { ...(await readYaml<Record<string, Kept>>(file)), [teamId]: kept })
}
