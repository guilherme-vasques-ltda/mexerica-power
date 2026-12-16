// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { inflateRawSync } from 'node:zlib'

import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'

import type { DocLimits } from './types'

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LFH_SIG = 0x04034b50
const RATIO_MIN_UNCOMPRESSED = 64 * 1024

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)

  for (let i = 0; i < 256; i++) {
    let c = i

    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }

  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff

  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)

  return (crc ^ 0xffffffff) >>> 0
}

function zipError(message: string): never {
  throw new DocExtractError('error', message)
}

function isSafeZipPath(name: string): boolean {
  if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0')) return false

  return !name.split('/').some((part) => part === '..')
}

function findEocdOffset(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65_557)

  for (let at = buf.length - 22; at >= minOffset; at--) {
    if (buf.readUInt32LE(at) === EOCD_SIG && at + 22 + buf.readUInt16LE(at + 20) === buf.length) {
      return at
    }
  }

  zipError('Invalid ZIP end-of-central-directory record')
}

type ZipEntry = {
  name: string
  flags: number
  method: number
  crc: number
  size: number
  compressed: number
  offset: number
}

function decodeEntryName(raw: Uint8Array, flags: number): string {
  const utf8 = (flags & 0x0800) !== 0

  try {
    return new TextDecoder('utf-8', { fatal: utf8 }).decode(raw)
  } catch {
    zipError('Invalid UTF-8 ZIP entry name')
  }
}

function parseCentralDirectory(buf: Buffer, limits: DocLimits, deadlineAt?: number): ZipEntry[] {
  const end = findEocdOffset(buf)
  const disk = buf.readUInt16LE(end + 4)
  const cdDisk = buf.readUInt16LE(end + 6)
  const diskCount = buf.readUInt16LE(end + 8)
  const count = buf.readUInt16LE(end + 10)
  const cdSize = buf.readUInt32LE(end + 12)
  const cdOffset = buf.readUInt32LE(end + 16)

  if (disk !== 0 || cdDisk !== 0 || diskCount !== count) zipError('Multi-volume ZIP unsupported')
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    zipError('Zip64 archives are unsupported')
  }
  if (count === 0 || count > limits.zipMaxEntries || cdOffset + cdSize !== end) {
    zipError('Invalid ZIP directory or entry limit exceeded')
  }

  const entries: ZipEntry[] = []
  const seen = new Set<string>()
  let at = cdOffset

  for (let i = 0; i < count; i++) {
    if (i % 256 === 0) checkDeadline(deadlineAt)
    if (at + 46 > end || buf.readUInt32LE(at) !== CD_SIG) zipError('Invalid ZIP central directory')
    const flags = buf.readUInt16LE(at + 8)
    const method = buf.readUInt16LE(at + 10)
    const crc = buf.readUInt32LE(at + 16)
    const compressed = buf.readUInt32LE(at + 20)
    const size = buf.readUInt32LE(at + 24)
    const nameLen = buf.readUInt16LE(at + 28)
    const extraLen = buf.readUInt16LE(at + 30)
    const commentLen = buf.readUInt16LE(at + 32)
    const entryDisk = buf.readUInt16LE(at + 34)
    const unixType = (buf.readUInt32LE(at + 38) >>> 16) & 0xf000
    const offset = buf.readUInt32LE(at + 42)
    const next = at + 46 + nameLen + extraLen + commentLen

    if (next > end || entryDisk !== 0) zipError('Invalid ZIP entry bounds')
    const name = decodeEntryName(buf.subarray(at + 46, at + 46 + nameLen), flags)
    const stripped = name.replace(/\/$/u, '')
    const normalized = stripped.normalize('NFC').toLowerCase()

    if (!isSafeZipPath(stripped) || seen.has(normalized)) zipError('Unsafe or duplicate ZIP path')
    seen.add(normalized)
    if ((flags & 0x0001) !== 0 || (method !== 0 && method !== 8)) {
      zipError('Encrypted or unsupported ZIP entry')
    }
    if (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000) {
      zipError('ZIP special files are disallowed')
    }
    if (offset >= cdOffset || size > limits.zipMaxEntryBytes) {
      zipError('ZIP entry size or offset invalid')
    }
    if (method === 8 && compressed === 0 && size > 0) zipError('Invalid compressed ZIP entry')
    if (size > RATIO_MIN_UNCOMPRESSED && size > Math.max(1, compressed) * limits.zipMaxRatio) {
      zipError('ZIP expansion ratio limit exceeded')
    }
    if (!name.endsWith('/')) {
      entries.push({ name, flags, method, crc, size, compressed, offset })
    } else if (size !== 0) {
      zipError('ZIP directory entry contains data')
    }
    at = next
  }

  if (at !== end) zipError('Truncated ZIP central directory')

  return entries
}

export type ZipArchive = {
  entryNames: readonly string[]
  hasEntry: (name: string) => boolean
  readEntry: (name: string) => Uint8Array | null
  readEntryText: (name: string) => string | null
}

export function inspectZipEntryNames(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
): string[] | null {
  try {
    const buf = Buffer.isBuffer(bytes)
      ? bytes
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)

    return parseCentralDirectory(buf, limits).map((entry) => entry.name)
  } catch {
    return null
  }
}

export function openZipArchive(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ZipArchive {
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parsed = parseCentralDirectory(buf, limits, deadlineAt)
  const byName = new Map<string, ZipEntry>()

  for (const entry of parsed) byName.set(entry.name, entry)

  let totalDecompressed = 0

  const readEntry = (name: string): Uint8Array | null => {
    checkDeadline(deadlineAt)
    const entry = byName.get(name)

    if (!entry) return null
    if (totalDecompressed + entry.size > limits.zipMaxTotalBytes) {
      zipError('ZIP cumulative decompressed byte limit exceeded')
    }
    const at = entry.offset

    if (at + 30 > buf.length || buf.readUInt32LE(at) !== LFH_SIG) {
      zipError('Invalid ZIP local file header')
    }
    const localMethod = buf.readUInt16LE(at + 8)
    const nameLen = buf.readUInt16LE(at + 26)
    const extraLen = buf.readUInt16LE(at + 28)
    const dataStart = at + 30 + nameLen + extraLen

    if (localMethod !== entry.method || dataStart + entry.compressed > buf.length) {
      zipError('Corrupt ZIP local file entry')
    }
    const compressed = buf.subarray(dataStart, dataStart + entry.compressed)
    let output: Uint8Array

    if (entry.method === 0) {
      output = compressed
    } else {
      const maxOutputLength = Math.min(limits.zipMaxEntryBytes, Math.max(1, entry.size))

      try {
        output = inflateRawSync(compressed, { maxOutputLength })
      } catch {
        zipError('ZIP decompression exceeded size limit or failed')
      }
    }

    if (output.length !== entry.size || crc32(output) !== entry.crc) {
      zipError('ZIP entry integrity check failed')
    }
    totalDecompressed += output.length

    return output
  }

  const decoder = new TextDecoder('utf-8', { fatal: false })

  return {
    entryNames: parsed.map((entry) => entry.name),
    hasEntry: (name) => byName.has(name),
    readEntry,
    readEntryText: (name) => {
      const data = readEntry(name)

      return data ? decoder.decode(data) : null
    },
  }
}
