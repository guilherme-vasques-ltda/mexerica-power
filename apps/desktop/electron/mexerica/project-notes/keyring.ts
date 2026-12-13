// The "só eu" notes key of one person in one team (MEP-501), kept as a Vault item that only
// their own devices open. C1: it is wrapped only for enrolled personal devices whose fingerprint
// this app saw: itself, or one the person compared on screen. A computer that reads on someone's
// behalf, or a key the server swapped into the device list, never gets it.
import path from 'node:path'

import { signedIn } from '../../account-request.ts'
import { call } from '../../atlas/client.ts'
import { atlasErrorInfo } from '../../atlas/error.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'
import { fingerprint, open, publicKeyFromPrivate, seal, wrap } from '../../vault/crypto.ts'
import { devices, enrolledKey, fail, item, itemKey, items } from '../../vault/vault.ts'

import { newKeyId, newNoteKey } from './seal.ts'

import type { PrivateKeyState } from '../../../src/mexerica/projects/private-contract.ts'
import type { RemoteDevice } from '../../vault/vault.ts'

/**
 * Every key still in use, so a rotation never strands a note, and the devices it was wrapped for:
 * sealed with it, so the server cannot hide that one of them left.
 */
export type Keyring = { current: string; keys: Record<string, string>; readers?: string[] }

type Read =
  | { state: Exclude<PrivateKeyState, 'ready'> }
  | { state: 'ready'; ring: Keyring; updatedAt: string; deviceIds: string[] }

const TEAM = /^[A-Za-z0-9_-]{1,64}$/u
const KEY_ID = /^[A-Za-z0-9_-]{8,64}$/u

export function checkTeam(teamId: string): string {
  if (!TEAM.test(teamId)) throw fail('Invalid team')

  return teamId
}

export const keyringName = (teamId: string) => `mexerica.project-notes.${checkTeam(teamId)}`
export const notesBase = (teamId: string) =>
  `/teams/${encodeURIComponent(checkTeam(teamId))}/mexerica-projects`

export const errorCode = (error: unknown) => atlasErrorInfo(error).code

type Local = { trusted?: string[]; seen?: Record<string, number> }

/** This app's own record for the person: the fingerprints it trusts and the versions it saw. */
export async function localState() {
  const { userId } = await signedIn()

  if (!userId) throw fail('Sign in again to use private notes.')
  const file = path.join(path.dirname(DESKTOP_CONFIG_PATH), `project-notes-${userId}.yaml`)
  const stored = (await readYaml<Local>(file)) ?? {}

  return {
    userId,
    trusted: new Set(stored.trusted ?? []),
    seen: stored.seen ?? {},
    save: (next: Local) => writeYaml(file, { ...stored, ...next }),
  }
}

function parseKeyring(raw: string): Keyring {
  const ring = JSON.parse(raw) as Partial<Keyring> | null
  const keys = ring?.keys

  if (
    !ring ||
    typeof ring.current !== 'string' ||
    !keys ||
    typeof keys !== 'object' ||
    typeof keys[ring.current] !== 'string' ||
    !Object.entries(keys).every(
      ([id, key]) => KEY_ID.test(id) && Buffer.from(key, 'base64').length === 32,
    )
  )
    throw fail('Your private notes key could not be read.')

  const readers = Array.isArray(ring.readers)
    ? ring.readers.filter((id): id is string => typeof id === 'string')
    : undefined

  return { current: ring.current, keys: { ...keys }, ...(readers ? { readers } : {}) }
}

async function mine() {
  try {
    return await enrolledKey()
  } catch {
    return null
  }
}

/** The devices the notes key may be wrapped for (C1), with the key each one is wrapped to. */
export async function readers(trusted: Set<string>, userId: string) {
  const own = await mine()

  if (!own) return null
  const ownPrint = fingerprint(publicKeyFromPrivate(own.privateKey))
  const personal = (d: RemoteDevice) =>
    d.state === 'enrolled' &&
    d.computer !== true &&
    (!d.computerLink || d.computerLink.userId === userId)
  const all = (await devices()).filter(personal)
  const self = all.find((d) => d.id === own.deviceId)

  // The server lists this device with the key it holds, or nothing here gets wrapped.
  if (!self || fingerprint(Buffer.from(self.publicKey, 'base64')) !== ownPrint) return null

  return {
    own,
    devices: all,
    wrapTo: all.filter(
      (d) => d.id === own.deviceId || trusted.has(fingerprint(Buffer.from(d.publicKey, 'base64'))),
    ),
  }
}

export async function readKeyring(teamId: string): Promise<Read> {
  const name = keyringName(teamId)
  const own = await mine()

  if (!own) return { state: 'noDevice' }
  const summary = (await items()).find((i) => i.name === name)

  if (!summary) return { state: 'none' }
  if (!summary.deviceIds.includes(own.deviceId)) return { state: 'notShared' }
  const found = await item(name)
  const ring = parseKeyring(open(itemKey(name, found, own), name, found.ciphertext).toString())

  return { state: 'ready', ring, updatedAt: summary.updatedAt, deviceIds: summary.deviceIds }
}

/**
 * Seals the keyring under a new item key for this device and the ones the person trusted. The
 * readers it names grow with each write; only a rotation (`fresh`) lets a departed one go, so a
 * device that left keeps the next read rotating until one does.
 */
export async function writeKeyring(
  teamId: string,
  ring: Keyring,
  seen: string | null,
  fresh = false,
) {
  const { trusted, userId } = await localState()
  const to = await readers(trusted, userId)

  if (!to) throw fail('Add this device to your vault first.')
  const name = keyringName(teamId)
  const itemKeyBytes = newNoteKey()
  const keys = to.wrapTo.map((d) => ({
    deviceId: d.id,
    wrapped: wrap(itemKeyBytes, name, Buffer.from(d.publicKey, 'base64')),
  }))

  await call(
    'PUT',
    `/vault/items/${name}`,
    {
      ciphertext: seal(
        itemKeyBytes,
        name,
        Buffer.from(
          JSON.stringify({
            ...ring,
            readers: [
              ...new Set([...(fresh ? [] : (ring.readers ?? [])), ...keys.map((k) => k.deviceId)]),
            ],
          }),
        ),
      ),
      keys,
      updatedAt: seen,
    },
    { retry: false },
  )
}

/** The server's current key and how many of the person's sealed notes each key still opens. */
export const keyState = (teamId: string) =>
  call<{ keyId: string | null; entries: Record<string, number> }>(
    'GET',
    `${notesBase(teamId)}/notes/key`,
  )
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
