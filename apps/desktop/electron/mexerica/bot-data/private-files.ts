import { createHash } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'

import { requireValue } from './contract.ts'

// Windows has neither owner ids nor modes; there the folder sits in the person's profile, which
// only their account can open, like the Bot files kept beside it.
const WINDOWS = process.platform === 'win32'

function owned(stat: { uid: number; mode: number }, mode: number) {
  return WINDOWS || (stat.uid === process.getuid?.() && (stat.mode & 0o777) === mode)
}

export function privateRoot(root: string) {
  const stat = lstatSync(root)

  return stat.isDirectory() && owned(stat, 0o700) && realpathSync(root) === resolve(root)
}

export function createPrivateRoot(root: string) {
  mkdirSync(root, { mode: 0o700 })
  requireValue(privateRoot(root))
}

export function createFile(path: string) {
  if (!lstatSync(path, { throwIfNoEntry: false })) closeSync(openSync(path, 'wx', 0o600))
  requireValue(bytes(path) === 0)
}

function bytes(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })

  if (!stat) return 0
  requireValue(stat.isFile() && stat.nlink === 1 && owned(stat, 0o600))

  return stat.size
}

export function sizes(path: string) {
  return {
    main: bytes(path),
    auxiliary: bytes(`${path}-wal`) + bytes(`${path}-shm`) + bytes(`${path}-journal`),
  }
}

function identity(path: string) {
  const { main } = sizes(path)

  requireValue(
    main > 0 &&
      ['-wal', '-shm', '-journal'].every(
        (ext) => !lstatSync(path + ext, { throwIfNoEntry: false }),
      ),
  )
  const { dev, ino } = lstatSync(path, { bigint: true })

  return { main, dev, ino }
}

export function disposalPlan(
  path: string,
  snapshot: (db: DatabaseSync) => { dataset: string; count: number; version: number },
  authorize: () => void,
) {
  const fingerprint = identity(path)

  function capture(db: DatabaseSync) {
    requireValue(db.prepare('PRAGMA journal_mode').get()?.journal_mode === 'delete')
    const state = snapshot(db)
    const schema = db.prepare('SELECT schema FROM state').get()?.schema
    const facts = db
      .prepare('SELECT key,date,value,updated,revision FROM facts ORDER BY key,date LIMIT 1001')
      .all()

    requireValue(
      typeof schema === 'string' &&
        state.count <= 1000 &&
        facts.length === state.count &&
        Number.isSafeInteger(state.version),
    )
    const hash = createHash('sha256')
      .update(JSON.stringify([schema, facts]))
      .digest('hex')

    return { state, hash }
  }
  const reader = new DatabaseSync(path, { readOnly: true })
  const preview = (() => {
    try {
      reader.exec('BEGIN')
      const state = capture(reader)

      requireValue(isDeepStrictEqual(identity(path), fingerprint))

      return state
    } finally {
      reader.close()
    }
  })()
  const expires = Date.now() + 60000
  let used = false

  function dispose() {
    authorize()
    requireValue(isDeepStrictEqual(identity(path), fingerprint))
    const db = new DatabaseSync(path)

    try {
      db.exec('BEGIN EXCLUSIVE')
      requireValue(isDeepStrictEqual(capture(db), preview))
      authorize()
      requireValue(Date.now() < expires && isDeepStrictEqual(identity(path), fingerprint))
      if (!WINDOWS) unlinkSync(path)
    } finally {
      db.close()
    }
    // Windows refuses to remove a file that is still open.
    if (WINDOWS) unlinkSync(path)
  }

  return Object.freeze({
    ...preview.state,
    bytes: fingerprint.main,
    confirm(confirmed: boolean) {
      requireValue(Object.is(confirmed, true))
      try {
        requireValue(!used && Date.now() < expires)
        used = true
        dispose()
      } catch {
        throw new Error('DISPOSAL_REVIEW_REQUIRED')
      }
    },
  })
}
