// The key to seal with now (MEP-501): the server's current epoch, taken from the keyring this
// device trusts. The first private note makes the keyring.
import { call } from '../../atlas/client.ts'
import { fail } from '../../vault/vault.ts'

import { deviceView, errorCode, keyState, notesBase, readKeyring, writeKeyring } from './keyring.ts'
import { newKeyId, newNoteKey } from './seal.ts'

import type { DeviceView, Keyring } from './keyring.ts'

const epoch = async (teamId: string) => (await keyState(teamId)).keyId

/** Kept in the Vault before the epoch names it, so no key is ever lost. */
export async function currentKey(
  teamId: string,
  view?: DeviceView | null,
): Promise<{ keyId: string; key: Buffer }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ring = await usableRing(teamId, attempt === 0 ? view : undefined)

    if (!ring) continue
    const keyId = (await epoch(teamId)) ?? (await startEpoch(teamId, ring.current))

    if (!keyId) continue
    const key = ring.keys[keyId]

    if (!key)
      throw fail('Your private notes key changed on another device. Open the notes there first.')

    return { keyId, key: Buffer.from(key, 'base64') }
  }
  throw fail('Your private notes key is changing on another device. Try again.')
}

const REFUSED = {
  noDevice: 'Add this device to your vault in Settings to keep private notes.',
  notShared:
    'Your private notes key is on another of your devices. Open the notes there and add this device.',
  changed: 'Your private notes keyring changed in a way this computer cannot trust.',
  unverified: 'Compare your private notes key code with another of your devices first.',
  restarted:
    'Your private notes started over on another of your devices. Compare its key code here first.',
} as const

/** The keyring this device trusts, made here when there is none yet; null to read again. */
async function usableRing(teamId: string, given?: DeviceView | null): Promise<Keyring | null> {
  const view = given === undefined ? await deviceView() : given
  const read = await readKeyring(teamId, view)

  if (read.state === 'ready') return read.ring
  if (read.state !== 'none') throw fail(REFUSED[read.state])
  const id = newKeyId()
  const ring = { current: id, keys: { [id]: newNoteKey().toString('base64') } }

  try {
    await writeKeyring(teamId, ring, null, view)
  } catch (error) {
    if (errorCode(error) === 'vault_item_changed') return null
    throw error
  }

  return ring
}

/** Names the first key on the server; null when another device named one first. */
async function startEpoch(teamId: string, keyId: string): Promise<string | null> {
  try {
    await call('PUT', `${notesBase(teamId)}/notes/key`, { from: null, to: keyId }, { retry: false })
  } catch (error) {
    if (errorCode(error) === 'note_key_changed') return null
    throw error
  }

  return keyId
}
