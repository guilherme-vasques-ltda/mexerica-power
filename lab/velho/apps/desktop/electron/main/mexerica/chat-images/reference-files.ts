import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename } from 'node:path'

import { CHAT_IMAGE_REFERENCE_LIMIT } from '../../../../shared/mexerica/chat-image-advanced.ts'
import { verifiedBytes } from '../../../mexerica/responses-attachment-local-bytes.ts'

import { cleanChatImage } from './provider-response.ts'

import type { BigIntStats } from 'node:fs'

export const MAX_REFERENCE_BYTES = 20 * 1024 * 1024
export const MAX_REFERENCE_TOTAL_BYTES = 32 * 1024 * 1024
export const MAX_REFERENCE_PREVIEW_BYTES = 1024 * 1024
const lifetime = 15 * 60_000
const allowed = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
])

type File = { path: string; stat: BigIntStats; mime: string }
type WindowFiles = { owner: string; until: number; files: Map<string, File> }

export function cleanImageReference(bytes: Buffer, mime?: string) {
  const reference = cleanChatImage(bytes, mime, MAX_REFERENCE_BYTES)

  if (!reference) return null
  const size = referenceDimensions(reference)

  return size &&
    size.width > 0 &&
    size.height > 0 &&
    size.width <= 12_000 &&
    size.height <= 12_000 &&
    size.width * size.height <= 32_000_000
    ? reference
    : null
}

export function referenceDimensions({
  bytes,
  mime,
}: NonNullable<ReturnType<typeof cleanChatImage>>) {
  if (mime === 'image/png') {
    for (let pos = 8; pos + 12 <= bytes.length; pos += bytes.readUInt32BE(pos) + 12)
      if (bytes.toString('ascii', pos + 4, pos + 8) === 'acTL') return null

    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  if (mime === 'image/jpeg') {
    for (let pos = 2; pos + 4 < bytes.length;) {
      while (bytes[pos] === 0xff) pos++
      const marker = bytes[pos++]

      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2)
        return { width: bytes.readUInt16BE(pos + 5), height: bytes.readUInt16BE(pos + 3) }
      if (marker === 0xda || marker === 0xd9) break
      pos += bytes.readUInt16BE(pos)
    }

    return null
  }
  switch (bytes.toString('ascii', 12, 16)) {
    case 'VP8X':
      return bytes[20] & 2
        ? null
        : {
            width: bytes.readUIntLE(24, 3) + 1,
            height: bytes.readUIntLE(27, 3) + 1,
          }
    case 'VP8 ':
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
    case 'VP8L':
      return {
        width: (bytes.readUInt32LE(21) & 0x3fff) + 1,
        height: ((bytes.readUInt32LE(21) >>> 14) & 0x3fff) + 1,
      }
    default:
      return null
  }
}

async function safeRead(file: File, signal: AbortSignal) {
  let bytes: Buffer | undefined

  try {
    bytes = await verifiedBytes(file.path, file.stat, () => signal.throwIfAborted())

    return cleanImageReference(bytes, file.mime)
  } catch {
    signal.throwIfAborted()

    return null
  } finally {
    bytes?.fill(0)
  }
}

export function createReferenceFiles(now: () => number) {
  const windows = new Map<number, WindowFiles>()

  function get(windowId: number, owner: string) {
    for (const [id, entry] of windows) if (entry.until <= now()) windows.delete(id)
    const entry = windows.get(windowId)

    return entry?.owner === owner ? entry : undefined
  }

  return {
    async add(windowId: number, owner: string, paths: readonly string[], signal: AbortSignal) {
      const existing = get(windowId, owner)

      if (
        paths.length > CHAT_IMAGE_REFERENCE_LIMIT - (existing?.files.size ?? 0) ||
        (windows.size >= 16 && !windows.has(windowId))
      )
        return null
      const checked = new Map<string, File>()
      const result = []
      let total = 0

      for (const path of paths) {
        signal.throwIfAborted()
        const mime = allowed.get(path.split('.').pop()?.toLowerCase() ?? '')
        const stat = await lstat(path, { bigint: true })

        if (!mime || !stat.isFile() || stat.size < 1n || stat.size > MAX_REFERENCE_BYTES)
          return null
        total += Number(stat.size)
        if (total > MAX_REFERENCE_TOTAL_BYTES) return null
        const file = { path, stat, mime }

        if (!(await safeRead(file, signal))) return null
        const id = randomUUID()
        const name = Array.from(basename(path))
          .filter((char) => {
            const code = char.charCodeAt(0)

            return (
              code >= 32 &&
              code !== 127 &&
              !(code >= 0x202a && code <= 0x202e) &&
              !(code >= 0x2066 && code <= 0x2069)
            )
          })
          .join('')
          .slice(0, 120)

        checked.set(id, file)
        result.push({ id, name })
      }
      signal.throwIfAborted()
      const current = get(windowId, owner)

      if (checked.size)
        windows.set(windowId, {
          owner,
          until: now() + lifetime,
          files: new Map([...(current?.files ?? []), ...checked]),
        })

      return result
    },
    async read(
      windowId: number,
      owner: string,
      id: string,
      signal: AbortSignal,
      maxBytes = MAX_REFERENCE_BYTES,
    ) {
      const file = get(windowId, owner)?.files.get(id)

      return file && file.stat.size <= maxBytes ? safeRead(file, signal) : null
    },
    release(windowId: number, owner: string, ids: readonly string[]) {
      const entry = get(windowId, owner)

      if (!entry) return
      for (const id of ids) entry.files.delete(id)
      if (!entry.files.size) windows.delete(windowId)
    },
    clear(windowId: number) {
      windows.delete(windowId)
    },
    clearOwner(owner: string) {
      for (const [windowId, entry] of windows) if (entry.owner === owner) windows.delete(windowId)
    },
    close() {
      windows.clear()
    },
  }
}
