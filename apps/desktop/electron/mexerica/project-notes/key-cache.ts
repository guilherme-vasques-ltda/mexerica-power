// A copy of the person's notes keyrings kept on this device (MEP-501), where it keeps its own vault
// key: in the system keychain, or a file only this user reads in a development build. If another
// client overwrites or removes a keyring in the Vault, this device writes it back instead of losing
// the only key to the private notes. One entry per person holds every team's copy, so removing
// this device from the vault removes them all.
import fs from 'node:fs/promises'
import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'

import { signedIn } from '../../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'

type Kept = {
  current: string
  keys: Record<string, string>
  retired?: Record<string, string>
  readers?: string[]
  /**
   * Keys set aside when the person accepted a start over made elsewhere: they only open old notes
   * here, so a start over the person accepted by mistake loses nothing on this device.
   */
  archived?: Record<string, string>
}
type AllKept = Record<string, Kept>

const keychain = keychainFor(credentialServices.vault)

async function place() {
  const { api, userId } = await signedIn()

  return {
    item: `${userId}@${api}#project-notes`,
    file: path.join(path.dirname(DESKTOP_CONFIG_PATH), `project-notes-keys-${userId}.yaml`),
  }
}

async function readAll(): Promise<AllKept> {
  const { item, file } = await place()

  if (!secureStorageEnabled()) return (await readYaml<AllKept>(file)) ?? {}
  const stored = await keychain.get(item).catch(() => null)

  return stored ? (JSON.parse(stored) as AllKept) : {}
}

async function writeAll(all: AllKept) {
  const { item, file } = await place()

  if (secureStorageEnabled()) await keychain.set(item, JSON.stringify(all))
  else await writeYaml(file, all)
}

let writing: Promise<unknown> = Promise.resolve()
const serial = <T>(work: () => Promise<T>): Promise<T> => {
  const done = writing.then(work)

  writing = done.catch(() => null)

  return done
}

export async function keptKeyring(teamId: string): Promise<Kept | null> {
  return (await readAll())[teamId] ?? null
}

/**
 * Keeps every key it was ever given, so a later copy never drops a key a note still needs, and
 * every reader since the last rotation, whose departure still has to turn the key. `replace`
 * starts the team over; `archive` follows a start over made elsewhere and sets the keys it had
 * aside instead of dropping them.
 */
export function keepKeyring(
  teamId: string,
  ring: Kept,
  mode: 'merge' | 'replace' | 'archive' = 'merge',
): Promise<void> {
  return serial(async () => {
    const all = await readAll()
    const previous = all[teamId]
    const before = mode === 'merge' ? previous : undefined
    const archived = {
      ...previous?.archived,
      ...(mode === 'archive' ? previous?.keys : {}),
    }

    for (const id of Object.keys(ring.keys)) delete archived[id]
    // A rotation (a new current key) settles who reads; until then a reader only joins.
    const carried = before?.current === ring.current ? (before.readers ?? []) : []
    const readers = [...new Set([...carried, ...(ring.readers ?? [])])]
    const keys = { ...before?.keys, ...ring.keys }
    // Retired checks only accumulate, so a write-back still answers for every key ever seen.
    const retired = { ...before?.retired, ...ring.retired }

    // A retired key opens no note any more: the copy keeps its check and lets the key go.
    for (const id of Object.keys(retired)) if (id !== ring.current) delete keys[id]
    const kept: Kept = {
      current: ring.current,
      keys,
      ...(Object.keys(retired).length ? { retired } : {}),
      ...(readers.length ? { readers } : {}),
      ...(mode !== 'replace' && Object.keys(archived).length ? { archived } : {}),
    }

    if (JSON.stringify(before) !== JSON.stringify(kept)) await writeAll({ ...all, [teamId]: kept })
  })
}

/** Removed with this device's vault key: a device out of the vault keeps no notes key. */
export async function forgetKeptKeyrings(): Promise<void> {
  const { item, file } = await place()

  await serial(async () => {
    if (secureStorageEnabled()) await keychain.delete(item).catch(() => null)
    await fs.rm(file, { force: true })
  })
}

/** Keys this device set aside, which still open the old notes they sealed. */
export async function archivedKeys(teamId: string): Promise<Record<string, string>> {
  return (await keptKeyring(teamId).catch(() => null))?.archived ?? {}
}
