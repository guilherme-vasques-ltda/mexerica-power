// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const names = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml'].flatMap((name) => [
  name,
  `${name}.sig`,
])
const maxBundleSize = 5 * 1024 * 1024
const maxReceiptSize = 32 * 1024
const maxFeedSize = 1024 * 1024
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

async function transferPath(dir) {
  const path = resolve(dir)
  const info = await lstat(path)

  requireThat(
    (await realpath(path)) === path &&
      info.isDirectory() &&
      info.uid === process.getuid?.() &&
      (info.mode & 0o777) === 0o700,
    'feed transfer directory must be private and owned by this runner',
  )

  return join(path, 'desktop-feeds.json')
}

function encode(bytes, limit) {
  requireThat(
    Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit,
    'invalid feed transfer bytes',
  )

  return bytes.toString('base64')
}

function decode(text, limit) {
  requireThat(typeof text === 'string', 'invalid feed transfer encoding')
  const bytes = Buffer.from(text, 'base64')

  requireThat(encode(bytes, limit) === text, 'noncanonical feed transfer encoding')

  return bytes
}

export async function writeFeedTransfer(dir, receipt, pairs) {
  const path = await transferPath(dir)

  requireThat(pairs.size === names.length, 'feed transfer requires exactly three feed pairs')
  const data = names.map((name) =>
    encode(pairs.get(name), name.endsWith('.sig') ? 89 : maxFeedSize),
  )
  const envelope = Buffer.from(
    JSON.stringify({ schema: 1, receipt: encode(receipt, maxReceiptSize), data }),
  )

  requireThat(envelope.length <= maxBundleSize, 'feed transfer exceeds size limit')
  const file = await open(
    path,
    constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_CREAT | constants.O_EXCL,
    0o600,
  )

  try {
    await file.writeFile(envelope)
  } finally {
    await file.close()
  }

  return digest(envelope)
}

export async function receiveFeedTransfer(dir, expectedTransferDigest, expectedReceiptDigest) {
  const path = await transferPath(dir)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let envelope

  try {
    const info = await file.stat()

    requireThat(
      info.isFile() &&
        info.nlink === 1 &&
        info.uid === process.getuid?.() &&
        (info.mode & 0o777) === 0o600 &&
        info.size > 0 &&
        info.size <= maxBundleSize,
      'feed transfer file must be private, bounded and owned by this runner',
    )
    envelope = await file.readFile()
  } finally {
    await file.close()
  }

  requireThat(digest(envelope) === expectedTransferDigest, 'feed transfer digest mismatch')
  const { schema, receipt: encodedReceipt, data } = JSON.parse(envelope)

  requireThat(
    schema === 1 && Array.isArray(data) && data.length === names.length,
    'invalid feed transfer schema',
  )
  const receipt = decode(encodedReceipt, maxReceiptSize)

  requireThat(digest(receipt) === expectedReceiptDigest, 'feed transfer receipt mismatch')
  const pairs = new Map(
    names.map((name, index) => [
      name,
      decode(data[index], name.endsWith('.sig') ? 89 : maxFeedSize),
    ]),
  )

  await unlink(path)

  return { receipt, pairs }
}
