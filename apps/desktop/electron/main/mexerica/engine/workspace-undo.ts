import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  futimesSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import type { KeyStore } from '../compatible-connection.ts'
import type { Stats } from 'node:fs'

const directoryName = 'engine-undo-v1'
const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
const writeFlags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW
const retention = 7 * 24 * 60 * 60 * 1000
const maxBytes = 200 * 1024
const recordName = /^[0-9a-f]{64}-[0-9a-f]{64}(?:\.tmp)?$/u
const erased = new Set<string>()
const digest = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const fdPath = (fd: number) => `/proc/self/fd/${String(fd)}`
const unavailable = () => new Error('Workspace undo storage unavailable.')
const code = (error: unknown) => (error as NodeJS.ErrnoException).code

function statRecord(file: string) {
  try {
    const stat = lstatSync(file)

    if (!privateRecord(stat)) throw unavailable()

    return stat
  } catch (error) {
    if (code(error) === 'ENOENT') return null
    throw error
  }
}

function privateRecord(stat: Stats) {
  return (
    stat.isFile() &&
    stat.nlink === 1 &&
    stat.uid === process.getuid?.() &&
    (stat.mode & 0o7777) === 0o600
  )
}

function withDirectory<T>(appRoot: string, create: boolean, run: (fd: number) => T): T | null {
  let parent = openSync('/', directoryFlags)

  try {
    for (const part of appRoot.slice(1).split('/')) {
      const next = openSync(path.join(fdPath(parent), part), directoryFlags)

      closeSync(parent)
      parent = next
    }
    const rootStat = fstatSync(parent)

    if (rootStat.uid !== process.getuid?.() || (rootStat.mode & 0o022) !== 0) throw unavailable()

    const directory = path.join(fdPath(parent), directoryName)

    if (create) {
      try {
        mkdirSync(directory, { mode: 0o700 })
        fsyncSync(parent)
      } catch (error) {
        if (code(error) !== 'EEXIST') throw error
      }
    }
    let fd: number

    try {
      fd = openSync(directory, directoryFlags)
    } catch (error) {
      if (!create && code(error) === 'ENOENT') return null
      throw error
    }
    try {
      const stat = fstatSync(fd)

      if (stat.uid !== process.getuid() || (stat.mode & 0o7777) !== 0o700) throw unavailable()

      return run(fd)
    } finally {
      closeSync(fd)
    }
  } finally {
    closeSync(parent)
  }
}

function readRecord(file: string, expected: Stats) {
  const fd = openSync(file, readFlags)

  try {
    const stat = fstatSync(fd)

    if (
      !privateRecord(stat) ||
      stat.size > maxBytes ||
      stat.ino !== expected.ino ||
      stat.dev !== expected.dev
    )
      throw unavailable()

    const bytes = Buffer.alloc(stat.size + 1)
    let length = 0

    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null)

      if (count === 0) break
      length += count
    }
    if (length !== stat.size) throw unavailable()

    return bytes.toString('utf8', 0, length)
  } finally {
    closeSync(fd)
  }
}

export function workspaceUndoStore(
  appRoot: string,
  owner: string,
  team: string,
  chat: string,
): KeyStore & { eraseConversation(): Promise<void>; prune(): Promise<void> } {
  const root = path.resolve(appRoot)
  const prefix = `${digest(owner, team, chat)}-`
  const conversation = path.join(root, prefix)
  const fileFor = (fd: number, account: string) => path.join(fdPath(fd), prefix + digest(account))
  const local = <T>(run: () => T) =>
    new Promise<T>((resolve, reject) => {
      try {
        if (
          process.platform !== 'linux' ||
          !path.isAbsolute(appRoot) ||
          root === '/' ||
          !owner ||
          !team ||
          !chat
        )
          throw unavailable()

        resolve(run())
      } catch {
        reject(unavailable())
      }
    })
  const clean = (
    fd: number,
    {
      startsWith = '',
      before = Infinity,
    }: {
      startsWith?: string
      before?: number
    },
  ) => {
    for (const name of readdirSync(fdPath(fd))) {
      if (!recordName.test(name) || !name.startsWith(startsWith)) continue
      const file = path.join(fdPath(fd), name)
      const stat = statRecord(file)

      if (stat && (name.endsWith('.tmp') || stat.mtimeMs <= before)) unlinkSync(file)
    }
    fsyncSync(fd)
  }

  return {
    get: (account) =>
      local(() => {
        if (erased.has(conversation)) return null

        return withDirectory(root, false, (fd) => {
          const file = fileFor(fd, account)
          const stat = statRecord(file)

          if (!stat) return null
          if (Date.now() - stat.mtimeMs < retention) return readRecord(file, stat)
          unlinkSync(file)
          fsyncSync(fd)

          return null
        })
      }),
    set: (account, key) =>
      local(() => {
        if (erased.has(conversation) || Buffer.byteLength(key) > maxBytes) throw unavailable()
        withDirectory(root, true, (fd) => {
          const file = fileFor(fd, account)
          const prior = statRecord(file)
          const temp = path.join(fdPath(fd), `${prefix}${randomBytes(32).toString('hex')}.tmp`)
          const writer = openSync(temp, writeFlags, 0o600)

          try {
            try {
              if (!privateRecord(fstatSync(writer))) throw unavailable()
              writeFileSync(writer, key)
              if (prior) futimesSync(writer, prior.atime, prior.mtime)
              fsyncSync(writer)
            } finally {
              closeSync(writer)
            }
            renameSync(temp, file)
          } catch (error) {
            unlinkSync(temp)
            throw error
          }
          fsyncSync(fd)
        })
      }),
    delete: (account) =>
      local(() => {
        withDirectory(root, false, (fd) => {
          const file = fileFor(fd, account)

          if (statRecord(file)) {
            unlinkSync(file)
            fsyncSync(fd)
          }
        })
      }),
    eraseConversation: () =>
      local(() => {
        erased.add(conversation)
        withDirectory(root, false, (fd) => clean(fd, { startsWith: prefix }))
      }),
    prune: () =>
      local(() => {
        const cutoff = Date.now() - retention

        withDirectory(root, false, (fd) => clean(fd, { before: cutoff }))
      }),
  }
}
