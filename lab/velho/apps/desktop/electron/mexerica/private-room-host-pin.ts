// The pinned Bot-computer vault devices (MEP-396): the fingerprint the
// person confirmed per host device, with the rooms each host hosted, kept
// in main's secure storage with the vault device itself (keychain, or the
// user-only file in dev builds) — never in the renderer, and holding no key
// material. A later fingerprint change for the pinned host blocks private
// conversations, and so does any other host deviceId (the decision lives
// in hostPinDecision; the per-host records stay in storage). The
// pre-room single pin ({deviceId, fingerprint}) migrates on read to that
// host's record (migrateHostPins), never silently deleted.
import path from 'node:path'

import { credentialServices } from '../../../../brand/credential-services.ts'
import { signedIn } from '../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../auth/token-store.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'
import { migrateHostPins } from './private-room-devices.ts'

import type { HostPins } from './private-room-devices.ts'

const keychain = keychainFor(credentialServices.vault)

async function account() {
  const { api, userId } = await signedIn()

  if (!userId) throw new Error('Sign in again to use the vault.')

  return {
    item: `private-host:${userId}@${api}`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `private-host-${userId}.yaml`),
  }
}

/** The pinned hosts for this vault (old single-pin format migrated on read). */
export async function loadHostPins(): Promise<HostPins> {
  const { item, file } = await account()

  if (secureStorageEnabled()) {
    const stored = await keychain.get(item)

    return migrateHostPins(stored ? (JSON.parse(stored) as unknown) : null)
  }

  return migrateHostPins(await readYaml<Record<string, unknown>>(file).catch(() => null))
}

/** Saves the pinned hosts (current format; a migrated legacy pin rides along). */
export async function saveHostPins(pins: HostPins): Promise<void> {
  const { item, file } = await account()
  const stored = { version: 2, hosts: pins }

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(stored))
  else await writeYaml(file, stored)
}
