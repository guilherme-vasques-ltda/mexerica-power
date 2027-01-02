import { constants, lstatSync } from 'node:fs'
import { open } from 'node:fs/promises'

import {
  attachmentError,
  wavMediaInfo,
} from '../main/mexerica/engine/responses-attachment-bytes.ts'

import type { BigIntStats } from 'node:fs'

export const sameFile = (a: BigIntStats, b: BigIntStats) =>
  b.isFile() &&
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.ctimeNs === b.ctimeNs &&
  a.mtimeNs === b.mtimeNs

export async function verifiedBytes(file: string, expected: BigIntStats, check: () => void) {
  check()
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  const handle = await open(file, flags)
  let bytes: Buffer | undefined

  try {
    const size = Number(expected.size)

    if (!sameFile(expected, await handle.stat({ bigint: true })))
      throw attachmentError('unavailable')
    bytes = Buffer.alloc(size)
    let offset = 0

    while (offset < size) {
      check()
      const { bytesRead } = await handle.read(bytes, offset, size - offset, offset)

      if (!bytesRead) throw attachmentError('unavailable')
      offset += bytesRead
    }
    if (
      !sameFile(expected, await handle.stat({ bigint: true })) ||
      !sameFile(expected, lstatSync(file, { bigint: true }))
    )
      throw attachmentError('unavailable')
    check()

    return bytes
  } catch (error) {
    bytes?.fill(0)
    throw error
  } finally {
    await handle.close()
  }
}

export function clipAudio(bytes: Buffer, startMs: number, endMs: number) {
  const { sampleRate, durationMs } = wavMediaInfo(bytes)

  if (startMs === 0 && endMs === durationMs) return bytes
  const start = Math.ceil((startMs * sampleRate) / 1000) * 2
  const end = Math.floor((endMs * sampleRate) / 1000) * 2
  const pcm = bytes.subarray(44 + start, 44 + end)
  const clip = Buffer.concat([bytes.subarray(0, 44), pcm])

  clip.writeUInt32LE(clip.length - 8, 4)
  clip.writeUInt32LE(pcm.length, 40)

  return clip
}
