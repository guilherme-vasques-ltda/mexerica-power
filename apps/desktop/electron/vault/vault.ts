// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; MEP-1568 adds the check right before a write */
// Vault for Desktop, as the CLI's `nuphos vault` (`apps/cli/src/vault.rs`).
// This app enrolls as a device of its own, and its private key never leaves
// the main process: the renderer gets fingerprints, names and the one value it
// asked for.

import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { credentialServices } from '../../../../brand/credential-services.ts'

import { signedIn } from '../account-request.ts'
import { forgetLocalKeys } from '../mexerica/forget-local-keys.ts'
import { keptByApp } from '../mexerica/project-notes/reserved.ts'
import { vaultDeviceName } from '../mexerica/vault-device-name.ts'
import { keysFor, printOf, trustPrint, untrust } from '../mexerica/vault-trust.ts'
import { call } from '../atlas/client.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { keychainFor, secureStorageEnabled } from '../auth/token-store.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'

import {
  MAX_VALUE,
  fingerprint,
  generateDeviceKey,
  open,
  publicKeyFromPrivate,
  seal,
  unwrap,
  validName,
  wrap,
} from './crypto.ts'

import type { VaultDevice, VaultItemSummary, VaultStatus } from '../../src/types/vault'
import type { SignedIn } from '../account-request.ts'

export type RemoteDevice = {
  id: string
  name: string
  publicKey: string
  state: 'pending' | 'enrolled'
  /** A computer that reads on someone's behalf; Desktop's link on its owner's device is not one. */
  computer?: boolean
  computerLink?: { userId: string; deviceId: string }
}
export type Item = { ciphertext: string; keys: { deviceId: string; wrapped: string }[] }
type Device = { deviceId: string; privateKey: string }

const keychain = keychainFor(credentialServices.vault)

/** A failure worth showing as written: the toast shows only errors with a code. */
export const fail = (message: string) => buildAtlasError(message, 'vault_desktop')

async function account() {
  const { api, userId } = await signedIn()

  if (!userId) throw fail('Sign in again to use the vault.')

  return {
    item: `${userId}@${api}`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `vault-${userId}.yaml`),
  }
}

// Where the packaged app keeps the session token, it keeps the key; a dev
// build keeps it in a file only this user can read.
export async function loadDevice(): Promise<Device | null> {
  const { item, file } = await account()

  if (secureStorageEnabled()) {
    const stored = await keychain.get(item)

    return stored ? (JSON.parse(stored) as Device) : null
  }
  const stored = await readYaml<Partial<Device>>(file)

  return stored?.deviceId && stored.privateKey ? (stored as Device) : null
}

export async function saveDevice(device: Device): Promise<void> {
  const { item, file } = await account()

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(device))
  else await writeYaml(file, device)
}

export async function forgetDevice(): Promise<void> {
  const { item, file } = await account()

  if (secureStorageEnabled()) await keychain.delete(item).catch(() => null)
  else await fs.rm(file, { force: true })
  // The private notes keys (MEP-501) and the Vault password's key (MEP-1017) leave with it.
  await forgetLocalKeys()
}

export const devices = async () =>
  (await call<{ devices: RemoteDevice[] }>('GET', '/vault/devices')).devices
export const item = async (name: string) =>
  (await call<{ item: Item }>('GET', `/vault/items/${name}`)).item

export function checkName(name: string): string {
  if (!validName(name))
    throw fail(
      'A name is up to 128 letters, digits, ".", "_" or "-", starting with a letter or digit.',
    )
  if (keptByApp(name)) throw fail('This item is kept by the app and cannot be used here.')

  return name
}

/** This device as the vault knows it, or null when it is not in the vault. */
async function thisDevice(remote: RemoteDevice[]) {
  const device = await loadDevice()
  const known = remote.find((d) => d.id === device?.deviceId)

  return device && known
    ? { ...device, privateKey: Buffer.from(device.privateKey, 'base64'), state: known.state }
    : null
}

export async function enrolledKey() {
  const mine = await thisDevice(await devices())

  if (mine?.state !== 'enrolled')
    throw fail('Approve this device from a device already in your vault first.')

  return mine
}

export function itemKey(name: string, found: Item, mine: { deviceId: string; privateKey: Buffer }) {
  const wrapped = found.keys.find((k) => k.deviceId === mine.deviceId)

  if (!wrapped) throw fail(`${name} is not shared with this device.`)

  return unwrap(wrapped.wrapped, name, mine.privateKey)
}

/** Wraps `key` for each of `deviceIds` that is enrolled, reusing the wraps `kept` has (MEP-658). */
async function wrapFor(name: string, key: () => Buffer, deviceIds: string[], kept: Item['keys']) {
  const fresh = (d: RemoteDevice) => wrap(key(), name, Buffer.from(d.publicKey, 'base64'))

  return keysFor(await devices(), { deviceIds, kept, own: loadDevice, fresh, ref: `item:${name}` })
}

export async function status(): Promise<VaultStatus> {
  const remote = await devices()
  const mine = await thisDevice(remote)

  return {
    thisDeviceId: mine?.deviceId ?? null,
    devices: remote.map((d): VaultDevice => ({
      id: d.id,
      name: d.name,
      state: d.state,
      computer: d.computer,
      // Use this device's own key so a swapped server key cannot show a matching print.
      fingerprint: fingerprint(
        d.id === mine?.deviceId
          ? publicKeyFromPrivate(mine.privateKey)
          : Buffer.from(d.publicKey, 'base64'),
      ),
    })),
  }
}

/**
 * Adds a computer this person manages to their vault (nuphos/nuphos#5016). It makes
 * its own key and waits for approval. Its key and fingerprint come through Nuphos, so
 * the most sensitive computers enroll over the person's own SSH instead.
 */
export async function addComputer(deviceId: string, teamId: string): Promise<VaultDevice> {
  const { device } = await call<{ device: RemoteDevice }>(
    'POST',
    `/teams/${encodeURIComponent(teamId)}/computers/${encodeURIComponent(deviceId)}/vault`,
    undefined,
    { retry: false },
  )

  return {
    id: device.id,
    name: device.name,
    state: device.state,
    fingerprint: fingerprint(Buffer.from(device.publicKey, 'base64')),
  }
}

let enrolling: Promise<VaultStatus> | null = null

/** Adds this device. The first one is trusted on first use; a later one waits for approval. */
export function enroll(): Promise<VaultStatus> {
  // A second click while the first is out joins it instead of adding a second device.
  enrolling ??= addThisDevice().finally(() => {
    enrolling = null
  })

  return enrolling
}

async function addThisDevice(): Promise<VaultStatus> {
  if (!(await thisDevice(await devices()))) {
    // Removed from the vault elsewhere: start over with a new key.
    await forgetDevice()
    const key = generateDeviceKey()
    const { device } = await call<{ device: RemoteDevice }>(
      'POST',
      '/vault/devices',
      { name: vaultDeviceName(), publicKey: key.publicKey.toString('base64') },
      { retry: false },
    )

    // A device whose key was never kept could approve nobody: take it back out.
    await saveDevice({
      deviceId: device.id,
      privateKey: key.privateKey.toString('base64'),
    }).catch(async (err: unknown) => {
      await removeDevice(device.id).catch(() => null)
      throw err
    })
  }

  return status()
}

/**
 * Approves a pending device, only with the key whose fingerprint the person compared: one
 * swapped in since then is refused. It wraps nothing: the device gets items as they are
 * shared with it (nuphos/nuphos#5088).
 */
export async function approve(deviceId: string, confirmed: string): Promise<void> {
  const target = (await devices()).find((d) => d.id === deviceId)

  if (target?.state !== 'pending') throw fail('That device is no longer waiting for approval.')
  if (fingerprint(Buffer.from(target.publicKey, 'base64')) !== confirmed)
    throw fail('That device’s key changed since you compared it. Nothing was approved.')
  await call('POST', `/vault/devices/${encodeURIComponent(deviceId)}/approve`, undefined, {
    retry: false,
  })
  await trustPrint(printOf(target.publicKey), deviceId)
}

/** Items are not re-keyed: a removed device that kept a copy of a key can still open that copy. */
export async function removeDevice(deviceId: string): Promise<void> {
  await untrust(deviceId, await devices())
  await call('DELETE', `/vault/devices/${encodeURIComponent(deviceId)}`, undefined, {
    retry: false,
  })
  if ((await loadDevice())?.deviceId === deviceId) await forgetDevice()
}

export async function allItems(): Promise<VaultItemSummary[]> {
  return (await call<{ items: VaultItemSummary[] }>('GET', '/vault/items')).items
}

/** What the person manages in the Vault: not the items the app keeps for itself. */
export async function items(): Promise<VaultItemSummary[]> {
  return (await allItems()).filter((summary) => !keptByApp(summary.name))
}

export async function getItem(name: string): Promise<string> {
  const mine = await enrolledKey()
  const found = await item(checkName(name))

  return open(itemKey(name, found, mine), name, found.ciphertext).toString('utf-8')
}

/** Saves a value under a new key for `ids`, also how one is rotated; `seen` as in `putItem`. */
export async function setItem(
  name: string,
  value: string,
  ids: string[],
  seen: string | null,
  ready?: Ready,
): Promise<void> {
  checkName(name)
  await enrolledKey()
  const plain = Buffer.from(value, 'utf-8')

  if (plain.length > MAX_VALUE)
    throw fail(`A vault item holds at most ${String(MAX_VALUE / 1024)} KiB.`)
  const key = randomBytes(32)

  await putItem(name, seal(key, name, plain), await wrapFor(name, () => key, ids, []), seen, ready)
}

/** Mexerica (MEP-1568): rejects when the device's yes no longer holds; else the account the PUT
 *  goes out under, with nothing awaited in between. */
export type Ready = () => Promise<SignedIn | undefined>

/** `seen` is the item's `updatedAt` as last read, null for a new one: a changed item is refused. */
const putItem = async (
  name: string,
  ciphertext: string,
  keys: Item['keys'],
  seen: string | null,
  ready?: Ready,
) => {
  const account = await ready?.()

  return call(
    'PUT',
    `/vault/items/${name}`,
    { ciphertext, keys, updatedAt: seen },
    { retry: false, account },
  )
}

/** Shares an item with exactly `ids`; one left out keeps what it read until `setItem`. */
export async function shareItem(
  name: string,
  ids: string[],
  seen: string,
  ready?: Ready,
): Promise<void> {
  const mine = await enrolledKey()
  const found = await item(checkName(name))
  const keys = await wrapFor(name, () => itemKey(name, found, mine), ids, found.keys)

  await putItem(name, found.ciphertext, keys, seen, ready)
}

export async function deleteItem(name: string): Promise<void> {
  await call('DELETE', `/vault/items/${checkName(name)}`, undefined, { retry: false })
}
