// The pinned Bot-computer vault device (MEP-396, Safe round 2): the
// deviceId + fingerprint the person confirmed, kept in main's secure storage
// with the vault device itself (keychain, or the user-only file in dev
// builds) — never in the renderer, and holding no key material. A later
// fingerprint change for that device blocks private conversations.
import path from 'node:path'

import { credentialServices } from '../../../../brand/credential-services.ts'
import { signedIn } from '../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../auth/token-store.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'

import type { HostPin } from './private-room-devices.ts'

const keychain = keychainFor(credentialServices.vault)

async function account() {
  const { api, userId } = await signedIn()

  if (!userId) throw new Error('Sign in again to use the vault.')

  return {
    item: `private-host:${userId}@${api}`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `private-host-${userId}.yaml`),
  }
}

const asPin = (raw: unknown): HostPin | null => {
  const pin = raw as Partial<HostPin> | null

  return pin && typeof pin.deviceId === 'string' && typeof pin.fingerprint === 'string'
    ? { deviceId: pin.deviceId, fingerprint: pin.fingerprint }
    : null
}

/** The confirmed host device for this vault, or null when none was confirmed yet. */
export async function loadHostPin(): Promise<HostPin | null> {
  const { item, file } = await account()

  if (secureStorageEnabled()) {
    const stored = await keychain.get(item)

    return stored ? asPin(JSON.parse(stored) as unknown) : null
  }

  return asPin(await readYaml<Partial<HostPin>>(file).catch(() => null))
}

/** Pins the host device the person just confirmed. */
export async function saveHostPin(pin: HostPin): Promise<void> {
  const { item, file } = await account()

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(pin))
  else await writeYaml(file, pin)
}
