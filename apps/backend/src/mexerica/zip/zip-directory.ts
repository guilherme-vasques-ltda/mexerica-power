import { crc32, inflateRawSync } from 'node:zlib'

export type ZipEntry = {
  name: string
  size: number
  locked: boolean
  /** Its name leaves the folder it would be extracted to, or it is a link. */
  unsafe: boolean
  /** The file's bytes; throws when they are damaged or more than the size it declares. */
  read: () => Uint8Array
}

const CENTRAL = 0x02014b50
const CENTRAL_SIGNATURE = 0x05054b50
const LOCAL = 0x04034b50
const END = 0x06054b50
const ZIP64_END = 0x06064b50
const ZIP64_LOCATOR = 0x07064b50
const MAX_U32 = 0xffffffff
const MAX_U16 = 0xffff

function endOffset(zip: Buffer): number {
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 65_557); at--)
    if (zip.readUInt32LE(at) === END && at + 22 + zip.readUInt16LE(at + 20) === zip.length)
      return at
  throw new Error('Not a ZIP')
}

function uint64(bytes: Buffer, at: number): number {
  const value = Number(bytes.readBigUInt64LE(at))

  if (!Number.isSafeInteger(value)) throw new Error('Value outside ZIP reader range')

  return value
}

function directory(zip: Buffer) {
  const end = endOffset(zip)
  const locator = end - 20

  if (locator >= 0 && zip.readUInt32LE(locator) === ZIP64_LOCATOR) {
    // A ZIP appended to another file can use offsets relative to the start of the ZIP.
    const offset = uint64(zip, locator + 8)
    const record = [offset, locator - 56].find(
      (at) =>
        at >= 0 &&
        at <= locator - 56 &&
        zip.readUInt32LE(at) === ZIP64_END &&
        uint64(zip, at + 4) === locator - at - 12,
    )

    if (
      record === undefined ||
      zip.readUInt32LE(locator + 4) !== 0 ||
      zip.readUInt32LE(locator + 16) !== 1 ||
      zip.readUInt32LE(record + 16) !== 0 ||
      zip.readUInt32LE(record + 20) !== 0 ||
      uint64(zip, record + 24) !== uint64(zip, record + 32)
    )
      throw new Error('Damaged or split ZIP')

    const size = uint64(zip, record + 40)
    const directoryOffset = uint64(zip, record + 48)

    if (offset - size !== directoryOffset) throw new Error('Damaged ZIP64 offsets')

    return { end: record, count: uint64(zip, record + 32), size, offset: directoryOffset }
  }

  const count = zip.readUInt16LE(end + 10)

  if (zip.readUInt32LE(end + 4) !== 0 || zip.readUInt16LE(end + 8) !== count)
    throw new Error('Damaged or split ZIP')

  return { end, count, size: zip.readUInt32LE(end + 12), offset: zip.readUInt32LE(end + 16) }
}

function nameOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

function extraField(extra: Buffer, id: number): Buffer | undefined {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2))
    if (extra.readUInt16LE(at) === id)
      return extra.subarray(at + 4, at + 4 + extra.readUInt16LE(at + 2))

  return undefined
}

function entryBounds(zip: Buffer, at: number, extra: Buffer) {
  const disk = zip.readUInt16LE(at + 34)
  let size = zip.readUInt32LE(at + 24)
  let packed = zip.readUInt32LE(at + 20)
  let offset = zip.readUInt32LE(at + 42)

  if ([size, packed, offset].includes(MAX_U32) || disk === MAX_U16) {
    const zip64 = extraField(extra, 1)

    if (!zip64) throw new Error('Missing ZIP64 entry data')
    let next = 0

    // ZIP64 stores only the replaced fields, in size, packed size, offset, disk order.
    const resolve = (value: number) => {
      if (value !== MAX_U32) return value
      const actual = uint64(zip64, next)

      next += 8

      return actual
    }

    size = resolve(size)
    packed = resolve(packed)
    offset = resolve(offset)
    if ((disk === MAX_U16 ? zip64.readUInt32LE(next) : disk) !== 0) throw new Error('Split ZIP')
  } else if (disk !== 0) throw new Error('Split ZIP')

  return { size, packed, offset }
}

const partsOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[\\/]/u)
    .filter((part) => part !== '' && part !== '.')

/** Inside a folder that is a link, or too deep to tell. */
function throughLink(name: string, links: ReadonlySet<string>): boolean {
  if (!links.size) return false
  const parts = partsOf(name)

  return parts.length > 64 || parts.some((_, i) => links.has(parts.slice(0, i + 1).join('/')))
}

const leaves = (name: string) =>
  /^[\\/]|^[a-z]:|\p{Cc}/iu.test(name) || name.split(/[\\/]/u).includes('..')

/** Every file a ZIP lists, unopened. The importers' reader refuses a whole ZIP for one odd entry. */
export function zipEntries(zip: Buffer): ZipEntry[] {
  const found: ZipEntry[] = []
  const links = new Set<string>()
  const { end, count, size: directorySize, offset } = directory(zip)
  let at = end - directorySize
  const before = at - offset

  if (before < 0 || count > Math.floor(directorySize / 46)) throw new Error('Damaged ZIP')

  for (let index = 0; index < count; index++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== CENTRAL) throw new Error('Damaged ZIP')
    const flags = zip.readUInt16LE(at + 8)
    const method = zip.readUInt16LE(at + 10)
    const crc = zip.readUInt32LE(at + 16)
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28)
    const extraEnd = nameEnd + zip.readUInt16LE(at + 30)
    const next = extraEnd + zip.readUInt16LE(at + 32)

    if (next > end) throw new Error('Damaged ZIP')
    const own = nameOf(zip.subarray(at + 46, nameEnd))
    const extra = zip.subarray(nameEnd, extraEnd)
    const unicode = extraField(extra, 0x7075)
    const name = unicode ? nameOf(unicode.subarray(5)) : own
    const link = ((zip.readUInt32LE(at + 38) >>> 16) & 0xf000) === 0xa000
    const { size, packed, offset: localOffset } = entryBounds(zip, at, extra)
    const local = before + localOffset

    at = next
    if (link) for (const each of [own, name]) links.add(partsOf(each).join('/'))
    else if (/[\\/]$/u.test(name)) continue
    found.push({
      name,
      size,
      locked: (flags & 1) !== 0,
      unsafe: link || leaves(name) || leaves(own),
      read: () => {
        if (zip.readUInt32LE(local) !== LOCAL) throw new Error('Damaged ZIP')
        const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
        const data = zip.subarray(start, start + packed)

        if (method !== 0 && method !== 8) throw new Error('Unknown compression')
        const bytes =
          method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(1, size) })

        if (bytes.length !== size || crc32(bytes) !== crc) throw new Error('Damaged file')

        return bytes
      },
    })
  }

  if (
    at !== end &&
    (at + 6 > end ||
      zip.readUInt32LE(at) !== CENTRAL_SIGNATURE ||
      at + 6 + zip.readUInt16LE(at + 4) !== end)
  )
    throw new Error('Damaged ZIP')

  return found.map((entry) => (throughLink(entry.name, links) ? { ...entry, unsafe: true } : entry))
}
