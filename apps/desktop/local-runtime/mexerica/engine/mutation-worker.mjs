import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readlinkSync,
  readSync,
  writeFileSync,
} from 'node:fs'

const parentFd = 4
const parentPath = '/proc/self/fd/4'
const addonFd = 5
const addonPath = '/proc/self/fd/5'
const maxBytes = 32 * 1024
const statOptions = { bigint: true }
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function refuse() {
  throw new Error('WORKSPACE_MUTATION_REFUSED')
}

class UnknownOutcome extends Error {}

function entry(name) {
  return lstatSync(`${parentPath}/${name}`, { ...statOptions, throwIfNoEntry: false })
}

function same(expected, actual, renamed = false) {
  return (
    expected === actual ||
    (expected &&
      actual &&
      expected.dev === actual.dev &&
      expected.ino === actual.ino &&
      expected.mode === actual.mode &&
      expected.nlink === actual.nlink &&
      expected.size === actual.size &&
      (renamed || expected.ctimeNs === actual.ctimeNs) &&
      expected.mtimeNs === actual.mtimeNs)
  )
}

function readBytes(fd, initial) {
  const bytes = Buffer.alloc(Number(initial.size) + 1)
  let length = 0

  while (length < bytes.length) {
    const count = readSync(fd, bytes, length, bytes.length - length, length)

    if (!count) break
    length += count
  }
  if (BigInt(length) !== initial.size || !same(initial, fstatSync(fd, statOptions))) return refuse()
  return bytes.subarray(0, length)
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function loadNative(hash) {
  const stat = fstatSync(addonFd, statOptions)

  if (
    !stat.isFile() ||
    stat.nlink !== 1n ||
    (stat.mode & 0o7222n) !== 0n ||
    stat.size > 32_768n ||
    digest(readBytes(addonFd, stat)) !== hash
  )
    return refuse()

  const module = { exports: {} }

  try {
    process.dlopen(module, addonPath)
  } finally {
    process.permission.drop('addons')
  }
  module.exports.seal()
  if (!same(stat, fstatSync(addonFd, statOptions))) return refuse()
  closeSync(addonFd)
  process.permission.drop('fs.read', addonPath)
  return module.exports
}

function inspect(name) {
  const listed = entry(name)

  if (!listed) return undefined
  if (!listed.isFile() || listed.nlink !== 1n || listed.size > BigInt(maxBytes)) return refuse()
  if ((listed.mode & 0o7000n) !== 0n) return refuse()

  const fd = native.pin(name, true)

  try {
    if (!same(listed, fstatSync(fd, statOptions))) return refuse()
    const bytes = readBytes(fd, listed)
    const text = decoder.decode(bytes)

    if (text.includes('\0') || !same(listed, entry(name))) return refuse()
    return {
      fd,
      stat: listed,
      hash: digest(bytes),
      value: { text, mode: Number(listed.mode & 0o777n) },
    }
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

function confirmed(name, pinned) {
  const fd = native.pin(name, false)

  try {
    const stat = fstatSync(fd, statOptions)

    if (
      !same(pinned.stat, stat, true) ||
      !same(stat, fstatSync(pinned.fd, statOptions)) ||
      digest(readBytes(pinned.fd, stat)) !== pinned.hash ||
      !same(stat, entry(name))
    )
      return refuse()
    return stat
  } finally {
    closeSync(fd)
  }
}

function move(from, to, exchange = false) {
  if (
    !process.permission.has('fs.write', `${parentPath}/${from}`) ||
    !process.permission.has('fs.write', `${parentPath}/${to}`)
  )
    return refuse()
  native.move(from, to, exchange)
}

function discard(name, pinned) {
  if (!process.permission.has('fs.write', `${parentPath}/${name}`)) return refuse()
  native.discard(name, pinned.fd, confirmed(name, pinned).ctimeNs)
}

function transact({ parent, change }) {
  if (!fstatSync(parentFd).isDirectory()) return refuse()
  const verifyParent = () => {
    if (readlinkSync(parentPath) !== parent) return refuse()
  }

  verifyParent()
  const current = inspect(name)
  const verify = () => {
    verifyParent()
    if (!same(current?.stat, entry(name))) return refuse()
    if (current && !same(current.stat, fstatSync(current.fd, statOptions))) return refuse()
  }

  try {
    if (!change) {
      verify()
      return current?.value ?? null
    }
    const { before, after } = change

    if (before?.text !== current?.value.text || before?.mode !== current?.value.mode)
      return refuse()
    if (after?.text === before?.text && after?.mode === before?.mode) {
      verify()
      return null
    }
    if (!after) {
      verify()
      move(name, temporary)
      try {
        verifyParent()
        if (entry(name)) throw new UnknownOutcome()
        discard(temporary, current)
      } catch {
        try {
          verifyParent()
          move(temporary, name)
        } catch {
          throw new UnknownOutcome()
        }
        return refuse()
      }
      return null
    }

    verify()
    const approved = Buffer.from(after.text, 'utf8')
    const fd = openSync(
      `${parentPath}/${temporary}`,
      constants.O_RDWR |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW |
        constants.O_SYNC,
      after.mode,
    )
    let staged
    let cleanup = true

    try {
      writeFileSync(fd, approved)
      staged = { fd, stat: fstatSync(fd, statOptions), hash: digest(approved) }
      if (
        staged.stat.nlink !== 1n ||
        (staged.stat.mode & 0o7777n) !== BigInt(after.mode) ||
        staged.stat.size !== BigInt(approved.length) ||
        !readBytes(fd, staged.stat).equals(approved) ||
        !same(staged.stat, entry(temporary))
      )
        return refuse()
      verify()
      move(temporary, name, !!current)
      cleanup = false
      try {
        verifyParent()
        confirmed(name, staged)
        if (current) discard(temporary, current)
      } catch {
        if (!current) throw new UnknownOutcome()
        try {
          verifyParent()
          const displaced = entry(temporary)

          if (!displaced) throw new UnknownOutcome()
          confirmed(name, staged)
          move(temporary, name, true)
          cleanup = true
          if (!same(displaced, entry(name), true)) throw new UnknownOutcome()
        } catch {
          throw new UnknownOutcome()
        }
        return refuse()
      }
      return null
    } finally {
      try {
        if (cleanup && staged && same(staged.stat, entry(temporary), true))
          discard(temporary, staged)
      } catch {
        throw new UnknownOutcome()
      } finally {
        closeSync(fd)
      }
    }
  } finally {
    if (current) closeSync(current.fd)
  }
}

const [, , nativeHash, name, temporary] = process.argv
const component = (value) => value && value !== '.' && value !== '..' && !/[/*\u0000]/u.test(value)

if (
  process.platform !== 'linux' ||
  process.arch !== 'x64' ||
  !process.permission ||
  process.permission.has('fs.read', '/') ||
  process.permission.has('fs.read', '/proc/self/fd') ||
  process.permission.has('fs.write', '/') ||
  process.permission.has('child') ||
  !process.execArgv.includes('--allow-addons') ||
  !process.execArgv.includes('--jitless') ||
  !process.send ||
  !/^[a-f0-9]{64}$/u.test(nativeHash) ||
  !component(name) ||
  !component(temporary) ||
  name === temporary ||
  !process.permission.has('fs.read', `${parentPath}/${name}`) ||
  !process.permission.has('fs.read', `${parentPath}/${temporary}`)
)
  refuse()

const native = loadNative(nativeHash)

process.umask(0)
process.once('message', (request) => {
  let response

  try {
    response = { ok: true, value: transact(request) }
  } catch (error) {
    response = error instanceof UnknownOutcome ? { unknown: true } : { ok: false }
  }
  process.send(response, () => process.disconnect())
})
process.send({ ready: true })
