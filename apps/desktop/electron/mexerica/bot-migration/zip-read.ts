// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { crc32, inflateRawSync } from 'node:zlib'

import {
  checkManifest,
  checkPaths,
  checkSize,
  limits,
  MigrationZipLimitError,
} from './zip-rules.ts'

type Entry = {
  name: string
  rawName: Buffer
  offset: number
  flags: number
  method: number
  crc: number
  compressed: number
  size: number
}

function endRecord(bytes: Buffer) {
  const last = bytes.length - 22

  for (let at = last; at >= Math.max(0, last - 65535); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50 && at + bytes.readUInt16LE(at + 20) === last)
      return at
  }

  throw new Error('Invalid ZIP end record')
}

function checkEncoding(entry: Entry, attributes: number) {
  // Deflate level, data descriptor and UTF-8 are the only supported flags.
  if ((entry.flags & ~0x080e) !== 0 || (entry.method !== 0 && entry.method !== 8))
    throw new Error('Unsupported ZIP encoding or encryption')
  const type = (attributes >>> 16) & 0xf000

  if ((attributes & 0x408) !== 0 || (type !== 0 && type !== 0x8000 && type !== 0x4000))
    throw new Error('ZIP links and special files are unsupported')
  if (entry.name.endsWith('/')) {
    if (entry.size !== 0) throw new Error('ZIP directory contains data')
  } else if (type === 0x4000 || (attributes & 0x10) !== 0) {
    throw new Error('Invalid ZIP directory name')
  }
  if (entry.size > Math.max(1, entry.compressed) * limits.ratio)
    throw new MigrationZipLimitError('ZIP expansion ratio exceeded')
  if (entry.method === 0 && entry.size !== entry.compressed)
    throw new Error('Invalid stored ZIP size')
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function centralEntry(bytes: Buffer, at: number, end: number) {
  if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50)
    throw new Error('Invalid ZIP directory entry')
  if (bytes.readUInt16LE(at + 34) !== 0) throw new Error('Unsupported ZIP volume')
  const nameEnd = at + 46 + bytes.readUInt16LE(at + 28)
  const next = nameEnd + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)

  if (next > end) throw new Error('Truncated ZIP directory entry')
  const rawName = bytes.subarray(at + 46, nameEnd)

  if (rawName.length > 512 * 3 + 1) throw new MigrationZipLimitError('ZIP path too long')
  const entry = {
    name: utf8.decode(rawName),
    rawName,
    offset: bytes.readUInt32LE(at + 42),
    flags: bytes.readUInt16LE(at + 8),
    method: bytes.readUInt16LE(at + 10),
    crc: bytes.readUInt32LE(at + 16),
    compressed: bytes.readUInt32LE(at + 20),
    size: bytes.readUInt32LE(at + 24),
  }

  checkEncoding(entry, bytes.readUInt32LE(at + 38))

  return { entry, next }
}

function directory(bytes: Buffer) {
  const end = endRecord(bytes)
  const count = bytes.readUInt16LE(end + 10)
  const offset = bytes.readUInt32LE(end + 16)

  if (count > limits.entries) throw new MigrationZipLimitError('Too many ZIP entries')
  if (bytes.readUInt32LE(end + 4) !== 0 || bytes.readUInt16LE(end + 8) !== count)
    throw new Error('Unsupported multi-volume ZIP')
  if (!count || offset + bytes.readUInt32LE(end + 12) !== end)
    throw new Error('Invalid ZIP directory')

  const entries: Entry[] = []
  let at = offset
  let total = 0

  for (let i = 0; i < count; i++) {
    const { entry, next } = centralEntry(bytes, at, end)

    total += entry.size
    checkSize(entry.name, entry.size, total)
    entries.push(entry)
    at = next
  }
  if (at !== end) throw new Error('Invalid ZIP directory length')
  const names = entries.map((entry) => entry.name)

  checkPaths(names, true)
  checkManifest(names)

  return { offset, entries: entries.toSorted((a, b) => a.offset - b.offset) }
}

function matchesSizes(bytes: Buffer, at: number, entry: Entry, allowZero: boolean) {
  return [entry.crc, entry.compressed, entry.size].every((value, index) => {
    const actual = bytes.readUInt32LE(at + index * 4)

    return actual === value || (allowZero && actual === 0)
  })
}

// Streaming writers put the final sizes and CRC after the payload, with an optional signature.
function descriptor(bytes: Buffer, at: number, end: number, entry: Entry) {
  if (at + 12 <= end && matchesSizes(bytes, at, entry, false)) return
  if (
    at + 16 > end ||
    bytes.readUInt32LE(at) !== 0x08074b50 ||
    !matchesSizes(bytes, at + 4, entry, false)
  )
    throw new Error('Invalid ZIP data descriptor')
}

function payload(bytes: Buffer, entry: Entry, end: number) {
  const at = entry.offset

  if (at + 30 > end || bytes.readUInt32LE(at) !== 0x04034b50)
    throw new Error('Invalid ZIP local header')
  const nameEnd = at + 30 + bytes.readUInt16LE(at + 26)
  const start = nameEnd + bytes.readUInt16LE(at + 28)
  const stop = start + entry.compressed
  const streaming = (entry.flags & 8) !== 0

  if (stop > end) throw new Error('Truncated or overlapping ZIP data')
  if (
    !entry.rawName.equals(bytes.subarray(at + 30, nameEnd)) ||
    bytes.readUInt16LE(at + 6) !== entry.flags ||
    bytes.readUInt16LE(at + 8) !== entry.method ||
    !matchesSizes(bytes, at + 14, entry, streaming)
  )
    throw new Error('ZIP headers disagree')
  if (streaming) descriptor(bytes, stop, end, entry)

  return bytes.subarray(start, stop)
}

function inflate(data: Buffer, size: number) {
  // Node's types omit the info overload. Verify that deflate consumed the entire entry.
  const result = inflateRawSync(data, {
    maxOutputLength: Math.max(1, size),
    chunkSize: Math.max(64, Math.min(65536, size + 1)),
    info: true,
  }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }

  if (result.engine.bytesWritten !== data.length) throw new Error('Trailing ZIP deflate data')

  return result.buffer
}

export function readMigrationZip(input: Uint8Array): Map<string, Uint8Array> {
  if (input.byteLength > limits.uploadBytes) throw new MigrationZipLimitError('ZIP too large')
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  const { entries, offset } = directory(bytes)
  // Bound every local header, payload and descriptor by the next record before inflating.
  const payloads = entries.map((entry, i) => ({
    entry,
    data: payload(bytes, entry, entries[i + 1]?.offset ?? offset),
  }))
  const files = new Map<string, Uint8Array>()

  for (const { entry, data } of payloads) {
    const output = entry.method === 0 ? data : inflate(data, entry.size)

    if (output.length !== entry.size || crc32(output) !== entry.crc)
      throw new Error('ZIP integrity check failed')
    if (!entry.name.endsWith('/')) files.set(entry.name, output)
  }

  return files
}
