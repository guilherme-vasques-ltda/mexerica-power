// The key to seal with now (MEP-501): the server's current epoch, taken from the keyring this
// device opens. The first private note makes the keyring.
import { call } from '../../atlas/client.ts'
import { fail } from '../../vault/vault.ts'

import { errorCode, keyState, notesBase, readKeyring, writeKeyring } from './keyring.ts'
import { newKeyId, newNoteKey } from './seal.ts'

import type { Keyring } from './keyring.ts'

const epoch = async (teamId: string) => (await keyState(teamId)).keyId

/**
 * The key to seal with now: the server's current epoch, from the keyring. The first private note
 * makes the keyring (kept in the Vault before the epoch names it, so no key is ever lost).
 */
export async function currentKey(teamId: string): Promise<{ keyId: string; key: Buffer }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ring = await usableRing(teamId)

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

/** The keyring this device opens, made here on the first private note; null to read again. */
async function usableRing(teamId: string): Promise<Keyring | null> {
  const read = await readKeyring(teamId)

  if (read.state === 'noDevice')
    throw fail('Add this device to your vault in Settings to keep private notes.')
  if (read.state === 'notShared')
    throw fail(
      'Your private notes key is on another of your devices. Open the notes there and add this device.',
    )
  if (read.state === 'changed')
    throw fail('Your private notes keyring changed in a way this computer cannot trust.')
  if (read.state === 'ready') return read.ring
  const id = newKeyId()
  const ring = { current: id, keys: { [id]: newNoteKey().toString('base64') } }

  try {
    await writeKeyring(teamId, ring, null)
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
