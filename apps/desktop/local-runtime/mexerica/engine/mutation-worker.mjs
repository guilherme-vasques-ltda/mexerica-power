import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readlinkSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'

const parentFd = 4
const parentPath = '/proc/self/fd/4'
const maxBytes = 32 * 1024
const statOptions = { bigint: true }
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function refuse() {
  throw new Error('WORKSPACE_MUTATION_REFUSED')
}

class UnknownOutcome extends Error {}

function entry(file) {
  return lstatSync(file, { ...statOptions, throwIfNoEntry: false })
}

function same(expected, actual) {
  return (
    expected === actual ||
    (expected &&
      actual &&
      expected.dev === actual.dev &&
      expected.ino === actual.ino &&
      expected.mode === actual.mode &&
      expected.nlink === actual.nlink &&
      expected.size === actual.size &&
      expected.ctimeNs === actual.ctimeNs &&
      expected.mtimeNs === actual.mtimeNs)
  )
}

function mountId(fd) {
  const info = readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8')

  return /^mnt_id:\s*(\d+)$/m.exec(info)?.[1] ?? refuse()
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

function inspect(file, parentMount) {
  const before = entry(file)

  if (!before) return { snapshot: undefined, value: null }
  if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(maxBytes)) return refuse()
  if ((before.mode & 0o7000n) !== 0n) return refuse()

  const pinned = openSync(file, 0x200000 | constants.O_NOFOLLOW)

  try {
    if (!same(before, fstatSync(pinned, statOptions)) || mountId(pinned) !== parentMount)
      return refuse()
    const fd = openSync(`/proc/self/fd/${pinned}`, constants.O_RDONLY | constants.O_NONBLOCK)

    try {
      if (!same(before, fstatSync(fd, statOptions))) return refuse()
      const text = decoder.decode(readBytes(fd, before))

      if (text.includes('\0')) return refuse()
      return { snapshot: before, value: { text, mode: Number(before.mode & 0o777n) } }
    } finally {
      closeSync(fd)
    }
  } finally {
    closeSync(pinned)
  }
}

function transact({ parent, name, temporary, change }) {
  if (!fstatSync(parentFd).isDirectory()) return refuse()
  const verifyParent = () => {
    if (readlinkSync(parentPath) !== parent) return refuse()
  }
  const file = `${parentPath}/${name}`
  const stage = `${parentPath}/${temporary}`

  verifyParent()
  const current = inspect(file, mountId(parentFd))
  const verify = () => {
    verifyParent()
    if (!same(current.snapshot, entry(file))) return refuse()
  }
  const confirm = (stat) => {
    verifyParent()
    if (!same(stat, entry(file))) return refuse()
  }

  if (!change) {
    verify()
    return current.value
  }
  const { before, after } = change

  if (before?.text !== current.value?.text || before?.mode !== current.value?.mode) return refuse()
  if (after?.text === before?.text && after?.mode === before?.mode) {
    verify()
    return null
  }
  if (!after) {
    verify()
    unlinkSync(file)
    try {
      confirm(undefined)
    } catch {
      throw new UnknownOutcome()
    }
    return null
  }

  verify()
  const approved = Buffer.from(after.text, 'utf8')
  const fd = openSync(
    stage,
    constants.O_RDWR |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW |
      constants.O_SYNC,
    after.mode,
  )
  let committed

  try {
    writeFileSync(fd, approved)
    const staged = fstatSync(fd, statOptions)

    if (
      staged.nlink !== 1n ||
      (staged.mode & 0o7777n) !== BigInt(after.mode) ||
      staged.size !== BigInt(approved.length) ||
      !readBytes(fd, staged).equals(approved) ||
      !same(staged, entry(stage))
    )
      return refuse()
    verify()
    if (before) renameSync(stage, file)
    else linkSync(stage, file)
    committed = staged
    return null
  } finally {
    try {
      try {
        const staged = fstatSync(fd, statOptions)
        if (same(staged, entry(stage))) unlinkSync(stage)
        if (committed) {
          const installed = fstatSync(fd, statOptions)
          if (
            installed.nlink !== 1n ||
            installed.mode !== committed.mode ||
            installed.size !== committed.size ||
            installed.mtimeNs !== committed.mtimeNs
          )
            throw new UnknownOutcome()
          confirm(installed)
        }
      } finally {
        closeSync(fd)
      }
    } catch (error) {
      if (committed) throw new UnknownOutcome()
      throw error
    }
  }
}

if (
  process.platform !== 'linux' ||
  !process.permission ||
  process.permission.has('fs.read', '/') ||
  process.permission.has('fs.write', '/') ||
  process.permission.has('child') ||
  !process.send
)
  refuse()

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
