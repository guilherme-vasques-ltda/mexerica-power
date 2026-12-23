// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { constants as fsConstants } from 'node:fs'
import { lstat, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Where one pairing attempt keeps its session values on this computer: one file per key, named
 * from the account and generation alone. A name the bridge would never have written is refused,
 * links are never followed, and a clear leaves nothing behind. This replaces the server vault:
 * on the bot's computer the session is sealed by the host's own key before it touches disk.
 */
export type SessionStore = {
  read(account: string, generation: number, keys: string[]): Promise<Record<string, string | null>>
  write(account: string, generation: number, values: Record<string, string | null>): Promise<void>
  clear(account: string, generation: number): Promise<void>
  /** The keys an attempt keeps, in no order. */
  list(account: string, generation: number): Promise<string[]>
  /** The attempts of an account that have a folder here, in no order. */
  attempts(account: string): Promise<number[]>
}

const ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/

class BadPath extends Error {}

/** The directory of one attempt, after checking every level from `root` down is a real folder. */
async function attemptDir(root: string, account: string, generation: number): Promise<string> {
  if (!ACCOUNT.test(account) || !Number.isSafeInteger(generation) || generation < 0) {
    throw new BadPath()
  }
  const dir = path.join(root, `${account}#${generation}`)

  for (const level of [root, dir]) {
    try {
      const found = await lstat(level)

      if (found.isSymbolicLink() || !found.isDirectory()) throw new BadPath()
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw error
      // Another call may have made it meanwhile: what is there now is checked all the same.
      await mkdir(level, { mode: 0o700, recursive: level === root }).catch(
        (made: NodeJS.ErrnoException) => {
          if (made.code !== 'EEXIST') throw made
        },
      )
      const made = await lstat(level)

      if (made.isSymbolicLink() || !made.isDirectory()) throw new BadPath()
    }
  }

  return dir
}

/** The file of one session key, or null when the name carries something no key may carry. */
function keyFile(dir: string, key: string): string | null {
  if (!/^[^\u0000-\u001f]{1,512}$/.test(key) || key.includes('/') || key.includes('\\')) return null
  const file = Buffer.from(key, 'utf8').toString('base64url')

  return file ? path.join(dir, file) : null
}

export function fileSessionStore(root: string): SessionStore {
  return {
    async read(account, generation, keys) {
      const dir = await attemptDir(root, account, generation)
      const values: Record<string, string | null> = {}

      for (const key of keys) {
        const file = keyFile(dir, key)

        if (!file) {
          values[key] = null
          continue
        }
        try {
          values[key] = await readFile(file, 'utf8')
        } catch (error) {
          // A name too long for the disk was never written.
          if (['ENOENT', 'ENAMETOOLONG'].includes(String((error as { code?: unknown })?.code)))
            values[key] = null
          else throw error
        }
      }

      return values
    },
    async write(account, generation, values) {
      const dir = await attemptDir(root, account, generation)

      for (const [key, value] of Object.entries(values)) {
        const file = keyFile(dir, key)

        if (!file) throw new BadPath()
        if (value === null) {
          await unlink(file).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
          })
          continue
        }
        const temp = `${file}.${String(process.pid)}.tmp`

        await writeFile(temp, value, { mode: 0o600, flag: 'wx' })
        await rename(temp, file)
      }
    },
    async clear(account, generation) {
      const dir = await attemptDir(root, account, generation)

      let failed: unknown

      for (const name of await readdir(dir)) {
        await unlink(path.join(dir, name)).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') failed ??= error
        })
      }
      if (failed) throw failed
    },
    async list(account, generation) {
      const names = await readdir(await attemptDir(root, account, generation))

      // A name with a dot is a write that has not finished.
      return names
        .filter((name) => !name.includes('.'))
        .map((name) => Buffer.from(name, 'base64url').toString('utf8'))
    },
    async attempts(account) {
      const names = await readdir(root).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error

        return []
      })

      return names
        .filter((name) => name.startsWith(`${account}#`))
        .map((name) => Number(name.slice(account.length + 1)))
        .filter((generation) => Number.isSafeInteger(generation) && generation >= 0)
    },
  }
}

export { fsConstants }
