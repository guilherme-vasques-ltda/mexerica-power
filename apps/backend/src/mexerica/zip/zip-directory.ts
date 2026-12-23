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
const LOCAL = 0x04034b50
const END = 0x06054b50

function endOffset(zip: Buffer): number {
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 65_557); at--)
    if (zip.readUInt32LE(at) === END) return at
  throw new Error('Not a ZIP')
}

function nameOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

const leaves = (name: string) =>
  /^[\\/]|^[a-z]:|\p{Cc}/iu.test(name) || name.split(/[\\/]/u).includes('..')

/** Every file a ZIP lists, unopened. The importers' reader refuses a whole ZIP for one odd entry. */
export function* zipEntries(zip: Buffer): Generator<ZipEntry> {
  const end = endOffset(zip)
  const count = zip.readUInt16LE(end + 10)
  let at = end - zip.readUInt32LE(end + 12)
  const before = at - zip.readUInt32LE(end + 16)

  for (let index = 0; index < count; index++) {
    if (zip.readUInt32LE(at) !== CENTRAL) throw new Error('Damaged ZIP')
    const flags = zip.readUInt16LE(at + 8)
    const method = zip.readUInt16LE(at + 10)
    const crc = zip.readUInt32LE(at + 16)
    const packed = zip.readUInt32LE(at + 20)
    const size = zip.readUInt32LE(at + 24)
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28)
    const name = nameOf(zip.subarray(at + 46, nameEnd))
    const link = ((zip.readUInt32LE(at + 38) >>> 16) & 0xf000) === 0xa000
    const local = before + zip.readUInt32LE(at + 42)

    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
    if (/[\\/]$/u.test(name)) continue
    yield {
      name,
      size,
      locked: (flags & 1) !== 0,
      unsafe: link || leaves(name),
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
    }
  }
}
