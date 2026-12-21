// One round's files (MEP-1305), with no Electron in it: `begin` makes sure each file has a copy
// before the agent may write, and stops as soon as the prompt is let go; `end` scans again,
// keeps the new copies and writes what changed. The scan after a round is the next one's base.
import { randomUUID } from 'node:crypto'
import { open, readdir, readFile, rename, rm, stat, statfs } from 'node:fs/promises'
import path from 'node:path'

import { compare, statSame } from './diff.ts'
import { isSecretName, LIMITS } from './limits.ts'
import { rootNode, sameAsScanned, sameNode } from './same-file.ts'
import { copyIn, hasBlob, privateDir } from './store.ts'
import { walk } from './walk.ts'

import type { Guard } from './store.ts'
import type {
  CheckpointRecord,
  Folder,
  FolderIndex,
  IndexEntry,
  TurnFlag,
  TurnInfo,
} from './types.ts'

export type Budget = { totalUsed: number }
export type BeginResult = { index: FolderIndex; partial: boolean; incomplete: boolean; at: number }
export type EndInput = {
  begun: BeginResult
  turn: TurnInfo
  flags: TurnFlag[]
}

type Deps = { limits?: typeof LIMITS; now?: () => number; free?: (dir: string) => Promise<number> }

const diskFree = async (dir: string) => {
  const info = await statfs(dir)

  return info.bavail * info.bsize
}

export async function writePrivate(file: string, data: string, sync = false) {
  await privateDir(path.dirname(file))
  const tmp = `${file}.${randomUUID()}.tmp`
  const handle = await open(tmp, 'wx', 0o600)

  try {
    await handle.writeFile(data)
    if (sync) await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(tmp, file)
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

/** Bytes the folder's copies take now. */
export async function vaultBytes(vault: string): Promise<number> {
  let total = 0
  const blobs = path.join(vault, 'blobs')

  for (const prefix of await readdir(blobs).catch(() => [] as string[])) {
    for (const name of await readdir(path.join(blobs, prefix)).catch(() => [] as string[])) {
      total += (await stat(path.join(blobs, prefix, name)).catch(() => ({ size: 0 }))).size
    }
  }

  return total
}

// A rewrite in the same clock tick as the last scan keeps its times (2 s on FAT), so it is read again.
const SETTLED_MS = 3_000

const loadIndex = async (vault: string) =>
  (await readJson<FolderIndex>(path.join(vault, 'index.json'))) ?? {}

/** The previous copy of a file whose size, times and inode did not move, once they are settled. */
async function known(vault: string, previous: IndexEntry | undefined, now: IndexEntry) {
  if (!previous?.hash || previous.kind !== 'file' || !statSame(previous, now)) return
  if (Date.now() - Math.max(now.mtimeMs, now.ctimeMs) < SETTLED_MS) return
  if (await hasBlob(vault, previous.hash)) return previous.hash
}

type Copier = {
  vault: string
  limits: typeof LIMITS
  free: (dir: string) => Promise<number>
  folderUsed: number
  totalUsed: number
}

async function keep(
  copier: Copier,
  abs: string,
  entry: IndexEntry,
  guard: Guard,
): Promise<IndexEntry> {
  const { limits } = copier

  if (isSecretName(path.basename(abs))) return { ...entry, skip: 'secret' }
  if (entry.nlink > 1) return { ...entry, skip: 'hardlink' }
  if (entry.size > limits.fileBytes) return { ...entry, skip: 'too_big' }
  if (
    copier.folderUsed + entry.size > limits.folderBytes ||
    copier.totalUsed + entry.size > limits.totalBytes ||
    (await copier.free(copier.vault)) < limits.freeBytes + entry.size
  )
    return { ...entry, skip: 'no_room' }
  try {
    const copied = await copyIn(copier.vault, abs, limits.fileBytes, guard)

    if ('skip' in copied) return { ...entry, skip: copied.skip }
    copier.folderUsed += copied.written
    copier.totalUsed += copied.written

    return { ...entry, hash: copied.hash }
  } catch {
    return { ...entry, skip: 'no_room' }
  }
}

async function scanAndKeep(
  folder: Folder,
  avoid: string[],
  budget: Budget,
  deps: Deps,
  signal?: AbortSignal,
) {
  const limits = deps.limits ?? LIMITS
  const rootSeen = await rootNode(folder.root)
  const scan = await walk(folder.root, avoid, limits)

  if (!sameNode(rootSeen, await rootNode(folder.root))) throw new Error('Folder moved')
  const previous = await loadIndex(folder.vault)
  const copier: Copier = {
    vault: folder.vault,
    limits,
    free: deps.free ?? diskFree,
    folderUsed: await vaultBytes(folder.vault),
    totalUsed: budget.totalUsed,
  }
  const index: FolderIndex = {}
  let incomplete = false

  for (const [rel, entry] of Object.entries(scan.entries)) {
    if (entry.kind !== 'file') {
      index[rel] = entry
      continue
    }
    const hash = await known(folder.vault, previous[rel], entry)

    if (hash) index[rel] = { ...entry, hash }
    else if (signal?.aborted) {
      incomplete = true
      index[rel] = entry
    } else
      index[rel] = await keep(
        copier,
        path.join(folder.root, ...rel.split('/')),
        entry,
        sameAsScanned(folder.root, rootSeen, scan.entries, rel),
      )
  }
  budget.totalUsed = copier.totalUsed

  return { index, partial: scan.partial, incomplete }
}

/** Copies stop once `signal` aborts: the prompt was let go and the agent may already write. */
export async function begin(
  folder: Folder,
  avoid: string[],
  budget: Budget,
  signal: AbortSignal,
  deps: Deps = {},
): Promise<BeginResult> {
  const at = (deps.now ?? Date.now)()

  await privateDir(folder.vault)
  await writePrivate(
    path.join(folder.vault, 'root.json'),
    JSON.stringify({ v: 1, root: folder.root, identity: folder.identity, usedAt: at }),
  )
  const { index, partial, incomplete } = await scanAndKeep(folder, avoid, budget, deps, signal)

  return { index, partial, incomplete: incomplete || signal.aborted, at }
}

export async function end(
  folder: Folder,
  avoid: string[],
  budget: Budget,
  input: EndInput,
  deps: Deps = {},
): Promise<CheckpointRecord | null> {
  const limits = deps.limits ?? LIMITS
  const { index, partial } = await scanAndKeep(folder, avoid, budget, deps)

  await writePrivate(path.join(folder.vault, 'index.json'), JSON.stringify(index))
  const changes = compare(input.begun.index, index)

  if (changes.length === 0) return null
  const overlapped = input.flags.includes('overlapped')
  const flags = new Set<TurnFlag>(input.flags)

  if (partial || input.begun.partial) flags.add('partial')
  if (input.begun.incomplete) flags.add('incomplete')
  if (changes.length > limits.filesPerTurn) flags.add('too_many')
  const unseen = input.begun.partial
  const files = changes.slice(0, limits.filesPerTurn).map((file) => {
    if (file.skip) return file
    if (overlapped) return { ...file, skip: 'overlapped' as const }

    return unseen && file.change === 'created' ? { ...file, skip: 'no_copy' as const } : file
  })
  const dirs: CheckpointRecord['dirs'] = {}

  for (const file of files) {
    const parts = file.rel.split('/').slice(0, -1)

    for (let depth = 1; depth <= parts.length; depth += 1) {
      const rel = parts.slice(0, depth).join('/')
      const entry = index[rel]

      if (entry?.kind === 'dir') dirs[rel] = { dev: entry.dev, ino: entry.ino }
    }
  }
  const record: CheckpointRecord = {
    v: 1,
    id: randomUUID(),
    ...input.turn,
    startedAt: input.begun.at,
    endedAt: (deps.now ?? Date.now)(),
    flags: [...flags],
    files,
    more: Math.max(changes.length - limits.filesPerTurn, 0),
    dirs,
    restored: [],
  }

  await writePrivate(
    path.join(folder.vault, 'turns', `${record.id}.json`),
    JSON.stringify(record),
    true,
  )

  return record
}

/** Removes a folder's vault, or an account's, never anything outside `base`. */
export async function erase(base: string, target: string) {
  const relative = path.relative(base, target)

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
    throw new Error('Outside the copies')
  await rm(target, { recursive: true, force: true })
}
