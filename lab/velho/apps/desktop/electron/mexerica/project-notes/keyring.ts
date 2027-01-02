// The "só eu" notes key of one person in one team (MEP-501), kept as a Vault item that only
// their own devices open. C1: it is wrapped only for enrolled personal devices whose fingerprint
// this app saw: itself, or one the person compared on screen. A computer that reads on someone's
// behalf, or a key the server swapped into the device list, never gets it.
import { atlasErrorInfo } from '../../atlas/error.ts'
import { call } from '../../atlas/client.ts'
import { fingerprint, open, publicKeyFromPrivate, seal, wrap } from '../../vault/crypto.ts'
import { allItems, devices, fail, item, itemKey, loadDevice } from '../../vault/vault.ts'

import { keepKeyring, keptKeyring } from './key-cache.ts'
import { keyCheck, keyCode, parseKeyring } from './keyring-format.ts'
import { localState } from './local-state.ts'
import { keyringItem } from './reserved.ts'
import { newNoteKey } from './seal.ts'

import type { Keyring } from './keyring-format.ts'
import type { LocalState } from './local-state.ts'
import type { PrivateKeyState } from '../../../src/mexerica/projects/private-contract.ts'
import type { RemoteDevice } from '../../vault/vault.ts'

export { keyCheck, keyCode } from './keyring-format.ts'
export type { Keyring } from './keyring-format.ts'

type Read =
  | { state: Exclude<PrivateKeyState, 'ready' | 'unverified' | 'restarted'> }
  | { state: 'unverified' | 'restarted'; code: string }
  | { state: 'ready'; ring: Keyring; updatedAt: string; deviceIds: string[]; code: string }

const TEAM = /^[A-Za-z0-9_-]{1,64}$/u

export function checkTeam(teamId: string): string {
  if (!TEAM.test(teamId)) throw fail('Invalid team')

  return teamId
}

export const keyringName = (teamId: string) => keyringItem(checkTeam(teamId))
export const notesBase = (teamId: string) =>
  `/teams/${encodeURIComponent(checkTeam(teamId))}/mexerica-projects`

export const errorCode = (error: unknown) => atlasErrorInfo(error).code

/** One look at the vault's devices for an operation: this device and who may hold the key. */
export type DeviceView = {
  local: LocalState
  own: { deviceId: string; privateKey: Buffer }
  /** The person's enrolled personal devices. */
  devices: RemoteDevice[]
  /** This device and the ones whose fingerprint the person compared (C1). */
  wrapTo: RemoteDevice[]
}

/** Null when this device is not enrolled, or the server lists it with a key it does not hold. */
export async function deviceView(local?: LocalState): Promise<DeviceView | null> {
  const state = local ?? (await localState())
  const device = await loadDevice()

  if (!device) return null
  const privateKey = Buffer.from(device.privateKey, 'base64')
  const personal = (await devices()).filter(
    (d) =>
      d.state === 'enrolled' &&
      d.computer !== true &&
      (!d.computerLink || d.computerLink.userId === state.userId),
  )
  const self = personal.find((d) => d.id === device.deviceId)
  const print = (d: RemoteDevice) => fingerprint(Buffer.from(d.publicKey, 'base64'))

  if (!self || print(self) !== fingerprint(publicKeyFromPrivate(privateKey))) return null

  return {
    local: state,
    own: { deviceId: device.deviceId, privateKey },
    devices: personal,
    wrapTo: personal.filter((d) => d === self || state.trusted.has(print(d))),
  }
}

type Opened =
  | { state: Exclude<PrivateKeyState, 'ready' | 'unverified' | 'changed' | 'restarted'> }
  | { state: 'changed'; updatedAt: string }
  | { state: 'opened'; ring: Keyring; updatedAt: string; deviceIds: string[] }

async function openKeyring(teamId: string, view: DeviceView | null): Promise<Opened> {
  const name = keyringName(teamId)

  if (!view) return { state: 'noDevice' }
  const summary = (await allItems()).find((i) => i.name === name)

  if (!summary) return { state: 'none' }
  if (!summary.deviceIds.includes(view.own.deviceId)) return { state: 'notShared' }
  let ring: Keyring | null = null

  try {
    const found = await item(name)

    ring = parseKeyring(open(itemKey(name, found, view.own), name, found.ciphertext).toString())
  } catch (error) {
    if (errorCode(error) !== undefined) throw error
  }
  if (!ring) return { state: 'changed', updatedAt: summary.updatedAt }

  return { state: 'opened', ring, updatedAt: summary.updatedAt, deviceIds: summary.deviceIds }
}

/**
 * The keyring, once this app trusts it. A keyring only ever gains keys, or retires them with a
 * check its holder computed: one that lost a key this app saw was made by someone who never had
 * it. On a first contact this app has seen no key yet, and the server could have wrapped one of
 * its own for this device, so the person first compares its code with another of their devices.
 */
export async function readKeyring(
  teamId: string,
  given?: DeviceView | null,
  restored = false,
): Promise<Read> {
  const view = given === undefined ? await deviceView() : given

  if (!view) return { state: 'noDevice' }
  const opened = await openKeyring(teamId, view)
  const known = view.local.keys[teamId] ?? {}

  if (opened.state === 'opened' && !Object.keys(known).length)
    return { state: 'unverified', code: keyCode(opened.ring) }
  if (opened.state === 'opened' && holds(opened.ring, known)) {
    await remember(view.local, teamId, opened.ring)

    return { ...opened, state: 'ready', code: keyCode(opened.ring) }
  }
  // Started over on another of the person's devices: the server's key is in this keyring and in
  // no copy here. Writing ours back would fight that device on every read, so the person compares
  // the new keyring's code instead.
  if (opened.state === 'opened' && (await startedOverElsewhere(teamId, opened.ring)))
    return { state: 'restarted', code: keyCode(opened.ring) }
  // Overwritten (unreadable, or missing a key this app saw) or removed by another client: write
  // back the copy this device kept, once, instead of losing the key to the private notes.
  const seen =
    opened.state === 'opened' || opened.state === 'changed'
      ? opened.updatedAt
      : opened.state === 'none'
        ? null
        : undefined

  if (seen !== undefined && !restored && Object.keys(known).length) {
    if (await restore(teamId, view, known, seen)) return readKeyring(teamId, view, true)
  }

  return opened.state === 'opened' ? { state: 'changed' } : { state: opened.state }
}

async function startedOverElsewhere(teamId: string, ring: Keyring): Promise<boolean> {
  const epoch = (await keyState(teamId)).keyId
  const kept = await keptKeyring(teamId).catch(() => null)

  return Boolean(epoch && ring.keys[epoch] && !kept?.keys[epoch])
}

/** Every key this app saw is in the ring, or retired with the check only its holder computes. */
function holds(ring: Keyring, known: Record<string, string>) {
  return Object.entries(known).every(
    ([id, check]) =>
      (ring.keys[id] !== undefined && keyCheck(ring.keys[id]) === check) ||
      ring.retired?.[id] === check,
  )
}

async function restore(
  teamId: string,
  view: DeviceView,
  known: Record<string, string>,
  seen: string | null,
): Promise<boolean> {
  const kept = await keptKeyring(teamId).catch(() => null)

  if (!kept || !holds(kept, known)) return false
  const keys = Object.fromEntries(
    Object.entries(kept.keys).filter(([id]) => !kept.retired?.[id] || id === kept.current),
  )

  try {
    await writeKeyring(teamId, { ...kept, keys }, seen, view)
  } catch (error) {
    if (errorCode(error) === 'vault_item_changed') return false
    throw error
  }

  return true
}

/** The person compared the keyring's code with another of their devices: trust it from now on. */
export async function confirmKeyring(teamId: string, code: string) {
  const view = await deviceView()
  const opened = await openKeyring(teamId, view)

  if (opened.state !== 'opened' || !view || keyCode(opened.ring) !== code)
    throw fail('That code changed since you compared it. Nothing was trusted.')
  const known = view.local.keys[teamId] ?? {}

  if (holds(opened.ring, known)) return remember(view.local, teamId, opened.ring)
  // The keyring started over on another device: the keys this app knew are gone for good.
  const { ring } = opened

  await view.local.startTeamOver(
    teamId,
    Object.fromEntries(Object.entries(ring.keys).map(([id, key]) => [id, keyCheck(key)])),
  )
  await keepKeyring(teamId, ring, 'archive')
}

async function remember(local: LocalState, teamId: string, ring: Keyring) {
  const known = local.keys[teamId] ?? {}

  // The copy also follows who reads, so a write-back still knows a reader that left.
  await keepKeyring(teamId, ring)
  if (Object.keys(ring.keys).every((id) => known[id])) return
  await local.save({
    keys: {
      [teamId]: Object.fromEntries(
        Object.entries(ring.keys).map(([id, key]) => [id, keyCheck(key)]),
      ),
    },
  })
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
  given?: DeviceView | null,
  fresh = false,
) {
  const view = given === undefined ? await deviceView() : given

  if (!view) throw fail('Add this device to your vault first.')
  const name = keyringName(teamId)
  const itemKeyBytes = newNoteKey()
  const keys = view.wrapTo.map((d) => ({
    deviceId: d.id,
    wrapped: wrap(itemKeyBytes, name, Buffer.from(d.publicKey, 'base64')),
  }))
  const stored: Keyring = {
    ...ring,
    readers: [...new Set([...(fresh ? [] : (ring.readers ?? [])), ...keys.map((k) => k.deviceId)])],
  }

  await call(
    'PUT',
    `/vault/items/${name}`,
    {
      ciphertext: seal(itemKeyBytes, name, Buffer.from(JSON.stringify(stored))),
      keys,
      updatedAt: seen,
    },
    { retry: false },
  )
  await remember(view.local, teamId, stored)
}

/** The server's current key and how many of the person's sealed notes each key still opens. */
export const keyState = (teamId: string) =>
  call<{ keyId: string | null; entries: Record<string, number> }>(
    'GET',
    `${notesBase(teamId)}/notes/key`,
  )
