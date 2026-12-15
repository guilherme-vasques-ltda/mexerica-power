import { closeSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { requireValue } from './contract.ts'

export function privateRoot(root: string) {
  const stat = lstatSync(root)

  return (
    stat.isDirectory() &&
    stat.uid === process.getuid?.() &&
    (stat.mode & 0o777) === 0o700 &&
    realpathSync(root) === resolve(root)
  )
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
  requireValue(
    stat.isFile() &&
      stat.nlink === 1 &&
      stat.uid === process.getuid?.() &&
      (stat.mode & 0o777) === 0o600,
  )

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
  const { dev, ino, ctimeNs } = lstatSync(path, { bigint: true })

  return { main, dev, ino, ctimeNs }
}

export function disposalPlan(path: string, dataset: string, count: number, authorize: () => void) {
  const fingerprint = identity(path)
  const expires = Date.now() + 60000
  let used = false

  return Object.freeze({
    dataset,
    count,
    bytes: fingerprint.main,
    confirm(confirmed: boolean) {
      requireValue(!used && Object.is(confirmed, true) && Date.now() < expires)
      used = true
      authorize()
      requireValue(isDeepStrictEqual(identity(path), fingerprint))
      unlinkSync(path)
    },
  })
}
