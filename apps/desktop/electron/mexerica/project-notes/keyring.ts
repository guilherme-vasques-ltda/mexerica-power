// The "só eu" notes key of one person in one team (MEP-501), kept as a Vault item that only
// their own devices open. C1: it is wrapped only for enrolled personal devices whose fingerprint
// this app saw: itself, or one the person compared on screen. A computer that reads on someone's
// behalf, or a key the server swapped into the device list, never gets it.
import { createHmac } from 'node:crypto'

import { atlasErrorInfo } from '../../atlas/error.ts'
import { call } from '../../atlas/client.ts'
import { fingerprint, open, publicKeyFromPrivate, seal, wrap } from '../../vault/crypto.ts'
import { allItems, devices, fail, item, itemKey, loadDevice } from '../../vault/vault.ts'

import { localState } from './local-state.ts'
import { keyringItem } from './reserved.ts'
import { newNoteKey } from './seal.ts'

import type { LocalState } from './local-state.ts'
import type { PrivateKeyState } from '../../../src/mexerica/projects/private-contract.ts'
import type { RemoteDevice } from '../../vault/vault.ts'

/**
 * Every key the person still uses here, so a rotation never strands a note; a key no note uses any
 * more leaves `keys` for `retired`, with a check only its holder could compute. `readers` are the
 * devices it was wrapped for, sealed with it, so the server cannot hide that one of them left.
 */
export type Keyring = {
  current: string
  keys: Record<string, string>
  retired?: Record<string, string>
  readers?: string[]
}

const hmac = (key: string, label: string) =>
  createHmac('sha256', Buffer.from(key, 'base64')).update(label)

/** Proves a key was known without revealing it: kept locally and in `retired`. */
export const keyCheck = (key: string) =>
  hmac(key, 'mexerica-project-note/key-check/v1').digest('base64url')

/**
 * What a person compares between two of their devices before a new one trusts the keyring, in the
 * Vault's fingerprint format. Matching it means knowing the key, which the server never does.
 */
export function keyCode(ring: Keyring): string {
  const hex = hmac(ring.keys[ring.current] ?? '', 'mexerica-project-note/key-code/v1')
    .digest('hex')
    .toUpperCase()

  return [0, 4, 8, 12, 16].map((at) => hex.slice(at, at + 4)).join('-')
}

type Read =
  | { state: Exclude<PrivateKeyState, 'ready' | 'unverified'> }
  | { state: 'unverified'; code: string }
  | { state: 'ready'; ring: Keyring; updatedAt: string; deviceIds: string[]; code: string }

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

/** The keyring's bytes as one this app can use, or null for anything else. */
function parseKeyring(raw: string): Keyring | null {
  let ring: Partial<Keyring> | null

  try {
    ring = JSON.parse(raw) as Partial<Keyring> | null
  } catch {
    return null
  }
  const keys = ring?.keys

  if (
    !ring ||
    typeof ring.current !== 'string' ||
    !keys ||
    typeof keys !== 'object' ||
    typeof keys[ring.current] !== 'string' ||
    !Object.entries(keys).every(
      ([id, key]) =>
        KEY_ID.test(id) && typeof key === 'string' && Buffer.from(key, 'base64').length === 32,
    )
  )
    return null
  const retired =
    ring.retired && typeof ring.retired === 'object'
      ? Object.fromEntries(
          Object.entries(ring.retired).filter(([, check]) => typeof check === 'string'),
        )
      : undefined

  const readers = Array.isArray(ring.readers)
    ? ring.readers.filter((id): id is string => typeof id === 'string')
    : undefined

  return {
    current: ring.current,
    keys: { ...keys },
    ...(retired ? { retired } : {}),
    ...(readers ? { readers } : {}),
  }
}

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
  | { state: Exclude<PrivateKeyState, 'ready' | 'unverified'> }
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
  if (!ring) return { state: 'changed' }

  return { state: 'opened', ring, updatedAt: summary.updatedAt, deviceIds: summary.deviceIds }
}

/**
 * The keyring, once this app trusts it. A keyring only ever gains keys, or retires them with a
 * check its holder computed: one that lost a key this app saw was made by someone who never had
 * it. On a first contact this app has seen no key yet, and the server could have wrapped one of
 * its own for this device, so the person first compares its code with another of their devices.
 */
export async function readKeyring(teamId: string, given?: DeviceView | null): Promise<Read> {
  const view = given === undefined ? await deviceView() : given

  if (!view) return { state: 'noDevice' }
  const opened = await openKeyring(teamId, view)

  if (opened.state !== 'opened') return opened
  const { ring } = opened
  const known = view.local.keys[teamId] ?? {}

  if (!Object.keys(known).length) return { state: 'unverified', code: keyCode(ring) }
  const kept = Object.entries(known).every(
    ([id, check]) =>
      (ring.keys[id] !== undefined && keyCheck(ring.keys[id]) === check) ||
      ring.retired?.[id] === check,
  )

  if (!kept) return { state: 'changed' }
  await remember(view.local, teamId, ring)

  return { ...opened, state: 'ready', code: keyCode(ring) }
}

/** The person compared the keyring's code with another of their devices: trust it from now on. */
export async function confirmKeyring(teamId: string, code: string) {
  const view = await deviceView()
  const opened = await openKeyring(teamId, view)

  if (opened.state !== 'opened' || !view || keyCode(opened.ring) !== code)
    throw fail('That code changed since you compared it. Nothing was trusted.')
  await remember(view.local, teamId, opened.ring)
}

async function remember(local: LocalState, teamId: string, ring: Keyring) {
  const known = local.keys[teamId] ?? {}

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
  await remember(view.local, teamId, ring)
}

/** The server's current key and how many of the person's sealed notes each key still opens. */
export const keyState = (teamId: string) =>
  call<{ keyId: string | null; entries: Record<string, number> }>(
    'GET',
    `${notesBase(teamId)}/notes/key`,
  )
