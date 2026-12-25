// The small files kept in Desktop's data folder: read whole, replaced whole and atomically,
// readable by this user only.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** The text of a file, or none when it is not there; any other read error throws. */
export function readIfThere(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** Writes a sibling file this user alone can read, then renames it over the old one. */
export function replaceAtomically(file: string, value: unknown) {
  const temp = `${file}.${randomUUID()}.tmp`

  try {
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

/** The same, making the file's folder when it is missing. */
export function saveAtomically(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  replaceAtomically(file, value)
}
