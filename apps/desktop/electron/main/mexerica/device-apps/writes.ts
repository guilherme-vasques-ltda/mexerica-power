// The writes this computer already ran, by the idempotency key the server gives each one. The same
// key again gets the first answer, never a second write. A key is reserved in a file before its
// write runs, so after a restart it never runs again: a key reserved but not answered, or answered
// before the restart, answers `unconfirmed`. A file that is there but cannot be read or is not a
// record of keys runs no write and is never replaced; only a missing file is an empty record. The
// file holds only a hash of each key, its state and when it was set; the answers stay in memory.

import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { failure } from './protocol.ts'

import type { DeviceAppsResult, HelperRequest } from './protocol.ts'

const KEEP_MS = 24 * 60 * 60 * 1000
const MAX_KEYS = 1000
const UNCONFIRMED = 'whether this change was saved could not be confirmed; it was not run again'
const NOT_RESERVED =
  'this computer could not note the change before running it; nothing was changed'
const NOT_READ = 'this computer could not read its record of earlier changes; nothing was changed'

/** What the file keeps of one key, under its hash: whether it was answered, and when. */
export type WriteRecord = { at: number; state: 'reserved' | 'answered' }
export type WriteRecords = Record<string, WriteRecord>
export type WriteStore = { load: () => WriteRecords; save: (records: WriteRecords) => void }

type Entry = WriteRecord & { running?: boolean; result?: DeviceAppsResult }

export type WriteLedger = {
  run: (
    id: string,
    request: HelperRequest,
    execute: (request: HelperRequest) => Promise<DeviceAppsResult>,
  ) => Promise<DeviceAppsResult>
}

const isRecord = (value: unknown): value is WriteRecord => {
  const record = value as Partial<WriteRecord> | null

  return (
    typeof record?.at === 'number' && (record.state === 'reserved' || record.state === 'answered')
  )
}

const isRecords = (value: unknown): value is WriteRecords =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isRecord)

/** The text of a file, or none when it is not there; any other read error throws. */
function readIfThere(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * The records in one file, replaced whole and atomically on every save. A missing file is empty;
 * one that cannot be read or is not records throws.
 */
export function fileStore(file: string): WriteStore {
  return {
    load: () => {
      const text = readIfThere(file)

      if (text === undefined) return {}
      const parsed: unknown = JSON.parse(text)

      if (!isRecords(parsed)) throw new Error('not a record of writes')

      return parsed
    },
    save: (records) => {
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      const temp = `${file}.${randomUUID()}.tmp`

      try {
        writeFileSync(temp, JSON.stringify(records), { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
      } finally {
        rmSync(temp, { force: true })
      }
    },
  }
}

/** Records kept only while the process lives. */
export function memoryStore(): WriteStore {
  let kept: WriteRecords = {}

  return {
    load: () => kept,
    save: (records) => {
      kept = records
    },
  }
}

/** What a repeat of an answered key gets: the same answer, under its own call id. */
function replay(id: string, result: DeviceAppsResult): DeviceAppsResult {
  if (!result.ok) return { ...result, id }
  const data = typeof result.data === 'object' && result.data !== null ? result.data : {}

  return { ...result, id, data: { ...data, repeated: true } }
}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')

export function createWriteLedger(
  store: WriteStore = memoryStore(),
  now: () => number = Date.now,
): WriteLedger {
  let kept: Map<string, Entry> | undefined
  const entries = () => {
    kept ??= new Map<string, Entry>(Object.entries(store.load()))

    return kept
  }
  /** Writes every key's hash, state and time, nothing else; false when the file could not be. */
  const saved = () => {
    try {
      store.save(
        Object.fromEntries([...entries()].map(([hash, { at, state }]) => [hash, { at, state }])),
      )

      return true
    } catch {
      return false
    }
  }
  /** Drops what is past its day, then the oldest answered keys; a reserved key stays its day. */
  const prune = () => {
    for (const [hash, entry] of entries()) {
      const expired = now() - entry.at > KEEP_MS

      if (!entry.running && (expired || (entry.state === 'answered' && entries().size > MAX_KEYS)))
        entries().delete(hash)
    }
  }

  return {
    run: async (id, request, execute) => {
      const key = request.args.idempotencyKey

      if (typeof key !== 'string') return execute(request)
      const { idempotencyKey: _key, ...args } = request.args
      const hash = hashOf(key)
      let seen: Entry | undefined

      try {
        seen = entries().get(hash)
      } catch {
        return failure(id, 'failed', NOT_READ)
      }

      if (seen?.running) return failure(id, 'busy', 'this change is still running')
      if (seen?.result) return replay(id, seen.result)
      if (seen) return failure(id, 'unconfirmed', UNCONFIRMED)
      prune()
      entries().set(hash, { at: now(), state: 'reserved', running: true })
      if (!saved()) {
        entries().delete(hash)

        return failure(id, 'failed', NOT_RESERVED)
      }
      let result: DeviceAppsResult

      try {
        result = await execute({ ...request, args })
      } catch {
        result = failure(id, 'unconfirmed', UNCONFIRMED)
      }
      if (!result.ok && result.error.code === 'busy') entries().delete(hash)
      else if (!result.ok && result.error.code === 'unconfirmed')
        entries().set(hash, { at: now(), state: 'reserved' })
      else entries().set(hash, { at: now(), state: 'answered', result })
      saved()

      return result
    },
  }
}
