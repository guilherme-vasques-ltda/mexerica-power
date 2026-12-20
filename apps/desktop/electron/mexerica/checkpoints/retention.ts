// How copies go (MEP-1305): a round's after 7 days, a folder's whole vault 7 days after it was
// last used, and a copy nothing names once it is older than an hour, so a copy `begin` just wrote
// is never taken before its round is written. Each folder is swept in its own queue.
import { readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'

import { hashPattern } from '../../project-workspaces/paths.ts'

import { erase, vaultBytes } from './engine.ts'
import { LIMITS } from './limits.ts'
import { readJson, readTurns } from './read.ts'

import type { FolderIndex } from './types.ts'

const OWNER = /^[a-f0-9]{32}$/u

const dirs = async (dir: string) =>
  (await readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

/** Every folder vault of every account under `base`. */
export async function listVaults(base: string) {
  const vaults: { owner: string; vault: string }[] = []

  for (const owner of (await dirs(base)).filter((name) => OWNER.test(name)))
    for (const name of (await dirs(path.join(base, owner))).filter((item) => OWNER.test(item)))
      vaults.push({ owner, vault: path.join(base, owner, name) })

  return vaults
}

type Sweep = { base: string; vault: string; now: number; limits?: typeof LIMITS }

/** One folder's sweep. Returns the bytes its copies take afterwards. */
export async function sweepVault({ base, vault, now, limits = LIMITS }: Sweep) {
  const root = await readJson<{ usedAt?: unknown }>(path.join(vault, 'root.json'))
  const usedAt = typeof root?.usedAt === 'number' ? root.usedAt : undefined
  const made = (await stat(vault).catch(() => {}))?.mtimeMs ?? 0
  const stale =
    usedAt === undefined ? now - made > limits.blobGraceMs : now - usedAt > limits.retentionMs

  if (stale) {
    await erase(base, vault)

    return 0
  }
  const used = new Set<string>()

  for (const { file, record } of await readTurns(vault)) {
    if (now - record.endedAt > limits.retentionMs) {
      await rm(file, { force: true })
      continue
    }
    for (const item of record.files) {
      if (item.before) used.add(item.before)
      if (item.after) used.add(item.after)
    }
    for (const item of record.restored) if (item.current) used.add(item.current)
  }
  const index = (await readJson<FolderIndex>(path.join(vault, 'index.json'))) ?? {}

  for (const entry of Object.values(index)) if (entry.hash) used.add(entry.hash)
  const blobs = path.join(vault, 'blobs')

  for (const prefix of await readdir(blobs).catch(() => [] as string[])) {
    for (const name of await readdir(path.join(blobs, prefix)).catch(() => [] as string[])) {
      if (!hashPattern.test(name) || used.has(name)) continue
      const file = path.join(blobs, prefix, name)
      const info = await stat(file).catch(() => {})

      if (info && now - info.mtimeMs > limits.blobGraceMs) await rm(file, { force: true })
    }
  }
  await rm(path.join(vault, 'tmp'), { recursive: true, force: true })

  return vaultBytes(vault)
}

/** The oldest round of all, to drop first when the copies take more than the limit. */
export async function oldestTurn(base: string) {
  let oldest: { vault: string; file: string; endedAt: number } | undefined

  for (const { vault } of await listVaults(base))
    for (const { file, record } of await readTurns(vault))
      if (!oldest || record.endedAt < oldest.endedAt)
        oldest = { vault, file, endedAt: record.endedAt }

  return oldest
}

/** Every account's copies but the one signed in now, e.g. a session that ended with the app closed. */
export async function eraseOtherOwners(base: string, keep: string | null) {
  for (const owner of await dirs(base))
    if (OWNER.test(owner) && owner !== keep) await erase(base, path.join(base, owner))
}
