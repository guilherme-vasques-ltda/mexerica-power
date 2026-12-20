// Putting one round's files back (MEP-1305), run in the worker. Each file is checked to be what
// the round left, through the same descriptor that hashes it, and every folder above it the one
// the round saw; its content now is kept before anything is written. A file the round created is
// handed back to the main process, which moves it to the Trash after checking it again.
import { randomUUID } from 'node:crypto'
import { lstat, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import { uuidPattern } from '../../project-workspaces/paths.ts'

import { writePrivate } from './engine.ts'
import { LIMITS, RESTORE_PREFIX } from './limits.ts'
import { readTurns } from './read.ts'
import {
  chainHolds,
  makeParents,
  parentChain,
  readCurrent,
  reasonOf,
  sameFolder,
  source,
  stillSame,
  Stop,
  takeBack,
  validRel,
  writeNew,
} from './restore-fs.ts'
import { sameNode } from './same-file.ts'
import { blobPath, copyIn, hasBlob } from './store.ts'

import type { UndoItem, UndoReason } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { Chain } from './restore-fs.ts'
import type { Seen } from './same-file.ts'
import type { ChangedFile, CheckpointRecord, Folder } from './types.ts'

/** A file the round created, to go to the Trash once the main process checks it again. */
export type ToTrash = { rel: string; dev: number; ino: number; current: string }

export type TurnUndoInput = {
  folder: Folder
  checkpointId: string
  /** Only these files, when given; names the round does not list are ignored. */
  rels?: string[]
  /** Checks everything and changes nothing. */
  dryRun?: boolean
}

export type TurnUndoResult = {
  restored: UndoItem[]
  skipped: UndoItem[]
  trash: ToTrash[]
  /** A folder changed under the undo: nothing else of this batch goes on. */
  stopped: boolean
}

type Outcome =
  | { ok: true; current: string | null; trash?: ToTrash }
  | { reason: UndoReason; laterAt?: number }
  | { stop: true }

export const recordFile = (vault: string, checkpointId: string) => {
  if (!uuidPattern.test(checkpointId)) throw new Error('Invalid round')

  return path.join(vault, 'turns', `${checkpointId}.json`)
}

type Context = { folder: Folder; record: CheckpointRecord; later: Map<string, number> }

async function undoFile(ctx: Context, file: ChangedFile, dryRun: boolean): Promise<Outcome> {
  const { folder, record } = ctx

  if (!validRel(file.rel)) return { reason: 'link_or_special' }
  if (file.skip) return { reason: file.skip }
  const laterAt = ctx.later.get(file.rel)

  if (laterAt !== undefined) return { reason: 'changed_later_turn', laterAt }
  const abs = path.join(folder.root, ...file.rel.split('/'))
  const parent = path.dirname(abs)
  const chain = await parentChain(folder, record, file.rel, file.change === 'deleted')

  if (typeof chain === 'string') return { reason: chain }
  const now = await readCurrent(abs)

  if ('reason' in now) return now
  if (file.change === 'deleted') {
    if (!now.absent) return { reason: 'path_taken' }
  } else if (now.absent || now.hash !== file.after) return { reason: 'changed_outside' }
  const data = file.before ? await source(folder.vault, file.before) : null

  if (typeof data === 'string') return { reason: data }
  if (file.change !== 'created' && !data) return { reason: 'no_copy' }
  if (dryRun) return { ok: true, current: now.absent ? null : now.hash }
  if (!now.absent && !(await hasBlob(folder.vault, now.hash))) {
    const kept = await copyIn(folder.vault, abs, LIMITS.fileBytes, (opened) =>
      Promise.resolve(sameNode(now, opened)),
    )

    if (!('hash' in kept) || kept.hash !== now.hash) return { reason: 'changed_outside' }
  }
  const current = now.absent ? null : now.hash

  if (file.change === 'created') {
    if (now.absent || !(await chainHolds(folder, chain, parent))) return { stop: true }

    return {
      ok: true,
      current,
      trash: { rel: file.rel, dev: now.dev, ino: now.ino, current: now.hash },
    }
  }
  if (now.absent) {
    let made: Awaited<ReturnType<typeof writeNew>>

    try {
      await makeParents(chain)
      if (!(await chainHolds(folder, chain, parent))) return { stop: true }
      made = await writeNew(abs, data!, file.mode)
    } catch (error) {
      if (error instanceof Stop) return { stop: true }

      return { reason: reasonOf(error) }
    }

    return (await settled(ctx, chain, abs, made)) ? { ok: true, current } : { stop: true }
  }
  const tmp = path.join(parent, `${RESTORE_PREFIX}${randomUUID()}`)
  let made: Awaited<ReturnType<typeof writeNew>>

  try {
    made = await writeNew(tmp, data!, file.mode)
  } catch (error) {
    return { reason: reasonOf(error) }
  }
  try {
    if (!(await chainHolds(folder, chain, parent))) return { stop: true }
    if (!(await stillSame(abs, now))) return { reason: 'changed_outside' }
    await rename(tmp, abs)
  } catch (error) {
    return { reason: reasonOf(error) }
  } finally {
    await rm(tmp, { force: true })
  }

  return (await settled(ctx, chain, abs, made)) ? { ok: true, current } : { stop: true }
}

/** After a write, the folders above still hold and the file is the one written; if not, it is taken back. */
async function settled(ctx: Context, chain: Chain, abs: string, made: Seen) {
  if (!(await chainHolds(ctx.folder, chain, path.dirname(abs)))) {
    await takeBack(abs, made)

    return false
  }
  const there = await lstat(abs).catch(() => null)

  return Boolean(there && sameNode(there, made))
}

export async function readRecord(vault: string, checkpointId: string) {
  const record = JSON.parse(
    await readFile(recordFile(vault, checkpointId), 'utf8'),
  ) as CheckpointRecord

  if (record.v !== 1 || record.id !== checkpointId || !Array.isArray(record.files))
    throw new Error('Invalid round')

  return record
}

/** Marks files as put back in the round's record, with what each held before. */
export async function markRestored(
  vault: string,
  checkpointId: string,
  done: CheckpointRecord['restored'],
) {
  if (done.length === 0) return
  const record = await readRecord(vault, checkpointId)
  const names = new Set(done.map((item) => item.rel))

  record.restored = [...record.restored.filter((item) => !names.has(item.rel)), ...done]
  await writePrivate(recordFile(vault, checkpointId), JSON.stringify(record), true)
}

/** Changes from later rounds not put back yet, by file: those come back first. */
async function laterChanges(vault: string, record: CheckpointRecord) {
  const later = new Map<string, number>()

  for (const { record: other } of await readTurns(vault)) {
    if (other.id === record.id || other.endedAt <= record.endedAt) continue
    const back = new Set(other.restored.map((item) => item.rel))

    for (const file of other.files)
      if (!back.has(file.rel) && !later.has(file.rel)) later.set(file.rel, other.endedAt)
  }

  return later
}

const sizes = async (vault: string, file: ChangedFile) => {
  const size = async (hash: string | null) =>
    hash ? (await lstat(blobPath(vault, hash)).catch(() => null))?.size : undefined
  const [beforeSize, afterSize] = await Promise.all([size(file.before), size(file.after)])

  return {
    ...(beforeSize === undefined ? {} : { beforeSize }),
    ...(afterSize === undefined ? {} : { afterSize }),
  }
}

/** One round, its files in reverse order. Stops after the current file once `signal` aborts. */
export async function undoTurn(
  input: TurnUndoInput,
  signal?: AbortSignal,
  now: () => number = Date.now,
): Promise<TurnUndoResult> {
  const { folder, checkpointId, dryRun = false } = input
  const record = await readRecord(folder.vault, checkpointId)
  const back = new Set(record.restored.map((item) => item.rel))
  const wanted = input.rels ? new Set(input.rels) : undefined
  const files = record.files.filter(
    (file) => !back.has(file.rel) && (!wanted || wanted.has(file.rel)),
  )
  const result: TurnUndoResult = { restored: [], skipped: [], trash: [], stopped: false }
  const done: CheckpointRecord['restored'] = []
  const item = async (file: ChangedFile, extra: Partial<UndoItem> = {}): Promise<UndoItem> => ({
    checkpointId,
    rel: file.rel,
    change: file.change,
    ...(await sizes(folder.vault, file)),
    ...extra,
  })
  const folderOk = await sameFolder(folder)
  const ctx: Context = { folder, record, later: await laterChanges(folder.vault, record) }

  for (const file of [...files].reverse()) {
    if (!folderOk || result.stopped) {
      result.skipped.push(await item(file, { reason: 'folder_changed' }))
      continue
    }
    if (signal?.aborted) {
      result.skipped.push(await item(file, { reason: 'bot_resumed' }))
      continue
    }
    const outcome = await undoFile(ctx, file, dryRun).catch((error: unknown): Outcome => ({
      reason: reasonOf(error),
    }))

    if ('stop' in outcome) {
      result.stopped = true
      result.skipped.push(await item(file, { reason: 'folder_changed' }))
    } else if ('reason' in outcome)
      result.skipped.push(
        await item(file, {
          reason: outcome.reason,
          ...(outcome.laterAt ? { laterAt: outcome.laterAt } : {}),
        }),
      )
    else if (outcome.trash) {
      result.trash.push(outcome.trash)
      result.restored.push(await item(file))
    } else {
      result.restored.push(await item(file))
      done.push({ rel: file.rel, at: now(), current: outcome.current })
    }
  }
  if (!dryRun) await markRestored(folder.vault, checkpointId, done)
  if (!folderOk) result.stopped = true

  return result
}
