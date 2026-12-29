// The only code that removes what the Maintenance Bot found. It takes folders below the home that
// the app itself chose; nothing from a server, a Bot or the window reaches it as a path.
import { randomUUID } from 'node:crypto'
import { chmod, lstat, readdir, realpath, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import type { CleanupResult } from '../../../../shared/mexerica/disk-cleanup.ts'

/** Every path a program has open now; it throws when that is not known. */
export type OpenPaths = () => Promise<string[]>

const ASIDE = '.mexerica-removing-'
const ASIDE_NAME = /^\.mexerica-removing-[0-9a-f-]{36}$/u

type Aside = { from: string; to: string }

/** A folder of the person's, on the home's disk, reached without any link. */
async function isPlainFolder(home: string, target: string) {
  const [stat, base, real, realHome] = await Promise.all([
    lstat(target),
    lstat(home),
    realpath(target),
    realpath(home),
  ])

  return (
    stat.isDirectory() &&
    stat.dev === base.dev &&
    stat.uid === base.uid &&
    real === path.join(realHome, path.relative(home, target))
  )
}

const inUse = (open: string[], folders: string[]) =>
  open.some((each) =>
    folders.some((folder) => each === folder || each.startsWith(`${folder}${path.sep}`)),
  )

const exists = (target: string) =>
  lstat(target).then(
    () => true,
    () => false,
  )

/** Go keeps its modules read-only, which would stop the removal halfway. */
async function makeWritable(folder: string): Promise<void> {
  const { mode } = await lstat(folder)

  if ((mode & 0o700) !== 0o700) await chmod(folder, (mode & 0o777) | 0o700)
  for (const each of await readdir(folder, { withFileTypes: true }))
    if (each.isDirectory()) await makeWritable(path.join(folder, each.name))
}

const removeAll = (folder: string) =>
  makeWritable(folder)
    .then(() => rm(folder, { recursive: true }))
    .then(
      () => true,
      () => false,
    )

/** What an earlier removal had already set aside when the app closed in the middle of it. */
export async function finishEarlier(home: string, folders: string[]) {
  for (const parent of new Set(folders.map((each) => path.dirname(each))))
    for (const name of await readdir(parent).catch(() => []))
      if (
        ASIDE_NAME.test(name) &&
        (await isPlainFolder(home, path.join(parent, name)).catch(() => false))
      )
        await removeAll(path.join(parent, name))
}

/**
 * Each folder is first set aside under another name, so a tool that starts now makes a new one
 * instead of finding half of it. One a program opened meanwhile goes back to its place.
 */
export async function removeFolders(
  home: string,
  below: string[],
  openPaths: OpenPaths,
): Promise<CleanupResult> {
  const folders = below.map((each) => path.join(home, each))
  const real = await realpath(home)
  const names = (folder: string) => [folder, path.join(real, path.relative(home, folder))]
  const before = await openPaths()
  const aside: Aside[] = []
  let used = false
  let failed = false

  for (const from of folders) {
    if (inUse(before, names(from))) {
      used = true
      continue
    }
    const to = path.join(path.dirname(from), `${ASIDE}${randomUUID()}`)

    try {
      if (!(await isPlainFolder(home, from))) throw new Error('Not a plain folder')
      await rename(from, to)
      aside.push({ from, to })
    } catch {
      failed = true
    }
  }
  const after = aside.length > 0 ? await openPaths().catch(() => undefined) : []
  let removed = 0

  for (const { from, to } of aside) {
    if (!after || inUse(after, [...names(from), ...names(to)])) {
      used = true
      if (!(await exists(from))) await rename(to, from).catch(() => undefined)
      continue
    }
    if (await removeAll(to)) removed += 1
    else failed = true
  }
  if (removed === folders.length) return 'removed'
  if (removed > 0) return 'partly'

  return used && !failed ? 'open' : 'failed'
}
