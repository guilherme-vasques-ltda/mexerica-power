// Each vault_get has a folder of its own, named by a number the server made, so the server can take
// it back when the turn that asked ends, and two turns never share a file (MEP-3002).
import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { rememberVaultValue } from '../../../runtime/image/mexerica/vault-mask.mjs'

import {
  VAULT_DIR_PREFIX,
  VAULT_FILE_TTL_MS,
  dropExpiredVaultFiles,
  keepVaultEntry,
  removeVaultEntry,
  vaultEntryKept,
  vaultMasksFile,
  vaultTempDir,
} from './vault-masks.ts'

/** It becomes a folder's name, so nothing else passes. */
const OPENING = /^[0-9a-f]{32}$/
const MAX_ASKED = 100
const MAX_REMEMBERED = 10_000

const closed = new Set<string>()
const folderOf = (opening: string) => path.join(vaultTempDir(), opening)

export function vaultOpening(value: unknown): string {
  if (typeof value !== 'string' || !OPENING.test(value)) throw new Error('Invalid Vault opening')

  return value
}

export function vaultOpenings(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_ASKED) throw new Error('Invalid Vault opening')

  return value.map(vaultOpening)
}

/** Writes the value for one opening; refused once the server took that opening back. */
export function writeOpening(
  opening: string,
  { owner, item }: { owner: string; item: string },
  value: string,
): string {
  if (closed.has(opening)) throw new Error('The request that asked for this item is over')
  const folder = folderOf(opening)
  const file = path.join(folder, `${owner}.${item}`)

  rememberVaultValue(vaultMasksFile(), item, value)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(file, value, { mode: 0o600 })
  keepVaultEntry(folder)

  return file
}

/** Once this returns, none of them is on this computer, nor will be. Throws while one remains. */
export function closeOpenings(openings: string[]): void {
  for (const opening of openings) {
    closed.add(opening)
    removeVaultEntry(folderOf(opening))
    // Opened by an app that was killed, or by another one still on this computer.
    for (const dir of otherVaultDirs())
      rmSync(path.join(dir, opening), { recursive: true, force: true })
  }
  for (const oldest of closed) {
    if (closed.size <= MAX_REMEMBERED) break
    closed.delete(oldest)
  }
}

/** Gives those still here their time again, and says which they are. */
export function renewOpenings(openings: string[]): string[] {
  dropExpiredVaultFiles()

  return openings.filter((opening) => {
    const folder = folderOf(opening)

    if (!vaultEntryKept(folder) || !existsSync(folder)) return false
    keepVaultEntry(folder)

    return true
  })
}

/** This user's directories of opened values that this process did not make. */
function otherVaultDirs(): string[] {
  const root = os.tmpdir()
  const own = vaultTempDir()
  const uid = process.getuid?.()

  return readdirSync(root)
    .filter((name) => name.startsWith(VAULT_DIR_PREFIX))
    .map((name) => path.join(root, name))
    .filter((dir) => {
      const found = dir === own ? undefined : lstatSync(dir, { throwIfNoEntry: false })

      return found?.isDirectory() === true && (uid === undefined || found.uid === uid)
    })
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** What an app that was killed left behind. Another app still running keeps what is in time. */
export function removeLeftVaultFiles(): void {
  for (const dir of otherVaultDirs())
    try {
      const pid = /^(\d+)-/.exec(path.basename(dir).slice(VAULT_DIR_PREFIX.length))?.[1]

      if (pid && !running(Number(pid))) {
        rmSync(dir, { recursive: true, force: true })
        continue
      }
      for (const name of readdirSync(dir)) {
        // The prints that mask values stay with whoever still reads them.
        if (name === path.basename(vaultMasksFile()) || name.startsWith('.masks-')) continue
        const entry = path.join(dir, name)
        const found = lstatSync(entry, { throwIfNoEntry: false })

        if (found && found.mtimeMs + VAULT_FILE_TTL_MS <= Date.now())
          rmSync(entry, { recursive: true, force: true })
      }
    } catch (error) {
      console.warn('[vault] could not remove what an earlier app left', error)
    }
}
