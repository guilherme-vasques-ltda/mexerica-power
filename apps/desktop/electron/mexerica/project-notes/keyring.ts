// The "só eu" notes key of one person in one team (MEP-501), kept as a Vault item that only
// their own devices open. C1: it is wrapped only for enrolled personal devices whose fingerprint
// this app saw: itself, or one the person compared on screen. A computer that reads on someone's
// behalf, or a key the server swapped into the device list, never gets it.
import { createHmac } from 'node:crypto'
import path from 'node:path'

import { signedIn } from '../../account-request.ts'
import { call } from '../../atlas/client.ts'
import { atlasErrorInfo } from '../../atlas/error.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'
import { fingerprint, open, publicKeyFromPrivate, seal, wrap } from '../../vault/crypto.ts'
import { allItems, devices, enrolledKey, fail, item, itemKey } from '../../vault/vault.ts'

import { keyringItem } from './reserved.ts'
import { newKeyId, newNoteKey } from './seal.ts'

import type { PrivateKeyState } from '../../../src/mexerica/projects/private-contract.ts'
import type { RemoteDevice } from '../../vault/vault.ts'

/**
 * Every key the person still uses here, so a rotation never strands a note. A key no note uses
 * any more leaves `keys` for `retired`, with a check only its holder could compute.
 */
export type Keyring = {
  current: string
  keys: Record<string, string>
  retired?: Record<string, string>
}

/** Proves a key was known without revealing it: kept locally and in `retired`. */
export const keyCheck = (key: string) =>
  createHmac('sha256', Buffer.from(key, 'base64'))
    .update('mexerica-project-note/key-check/v1')
    .digest('base64url')

type Read =
  | { state: Exclude<PrivateKeyState, 'ready'> }
  | { state: 'ready'; ring: Keyring; updatedAt: string; deviceIds: string[] }

const TEAM = /^[A-Za-z0-9_-]{1,64}$/u
const KEY_ID = /^[A-Za-z0-9_-]{8,64}$/u

export function checkTeam(teamId: string): string {
  if (!TEAM.test(teamId)) throw fail('Invalid team')

  return teamId
}

export const keyringName = (teamId: string) => keyringItem(checkTeam(teamId))
export const notesBase = (teamId: string) =>
  `/teams/${encodeURIComponent(checkTeam(teamId))}/mexerica-projects`

export const errorCode = (error: unknown) => atlasErrorInfo(error).code

type Local = {
  trusted?: string[]
  seen?: Record<string, number>
  /** Per team, every key this app saw in the keyring, as its check. */
  keys?: Record<string, Record<string, string>>
}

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
    keys: stored.keys ?? {},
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

  const retired =
    ring.retired && typeof ring.retired === 'object'
      ? Object.fromEntries(
          Object.entries(ring.retired).filter(([, check]) => typeof check === 'string'),
        )
      : undefined

  return { current: ring.current, keys: { ...keys }, ...(retired ? { retired } : {}) }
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
  const summary = (await allItems()).find((i) => i.name === name)

  if (!summary) return { state: 'none' }
  if (!summary.deviceIds.includes(own.deviceId)) return { state: 'notShared' }
  const found = await item(name)
  const ring = parseKeyring(open(itemKey(name, found, own), name, found.ciphertext).toString())

  if (!(await stillHolds(teamId, ring))) return { state: 'changed' }

  return { state: 'ready', ring, updatedAt: summary.updatedAt, deviceIds: summary.deviceIds }
}

/**
 * A keyring only ever gains keys or retires them with a check its holder computed. One that lost
 * a key this app saw was made by someone who never had it, such as a server swapping it out.
 */
async function stillHolds(teamId: string, ring: Keyring): Promise<boolean> {
  const local = await localState()
  const known = local.keys[teamId] ?? {}
  const kept = Object.entries(known).every(
    ([id, check]) =>
      (ring.keys[id] !== undefined && keyCheck(ring.keys[id]) === check) ||
      ring.retired?.[id] === check,
  )

  if (kept) await remember(teamId, ring)

  return kept
}

/** Adds the keyring's keys to the ones this app saw. */
async function remember(teamId: string, ring: Keyring) {
  const local = await localState()
  const known = local.keys[teamId] ?? {}
  const seen = { ...known }

  for (const [id, key] of Object.entries(ring.keys)) seen[id] = keyCheck(key)
  if (Object.keys(seen).length !== Object.keys(known).length)
    await local.save({ keys: { ...local.keys, [teamId]: seen } })
}

/** Seals the keyring under a new item key for this device and the ones the person trusted. */
export async function writeKeyring(teamId: string, ring: Keyring, seen: string | null) {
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
      ciphertext: seal(itemKeyBytes, name, Buffer.from(JSON.stringify(ring))),
      keys,
      updatedAt: seen,
    },
    { retry: false },
  )
  await remember(teamId, ring)
}

const epoch = async (teamId: string) =>
  (await call<{ keyId: string | null }>('GET', `${notesBase(teamId)}/notes/key`)).keyId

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
