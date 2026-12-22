import {
  VIDEO_LIMITS,
  frameTimes,
  videoDurationMs,
} from '../../../shared/mexerica/video-attachments.ts'

import type { VideoMime, VideoMode } from '../../../shared/mexerica/video-attachments.ts'

const maxJpegBytes = 256_000
const prefix = 'data:image/jpeg;base64,'

export type VideoSource = { mime: VideoMime; bytes: Buffer }
type Decoder = {
  inspect: (source: VideoSource) => Promise<unknown>
  sample: (times: readonly number[]) => Promise<unknown>
}
export type VideoFrame = { atMs: number; bytes: Buffer }
export type DecodedVideo = { durationMs: number; frames: VideoFrame[] }

export const videoError = (code: 'limit' | 'invalid_media' | 'unavailable') =>
  Object.assign(new Error(code), { code })

function frameBytes(value: unknown): Buffer {
  if (
    typeof value !== 'string' ||
    !value.startsWith(prefix) ||
    value.length > prefix.length + Math.ceil(maxJpegBytes / 3) * 4
  )
    throw videoError('invalid_media')
  const bytes = Buffer.from(value.slice(prefix.length), 'base64')

  if (
    bytes.length < 4 ||
    bytes.length > maxJpegBytes ||
    bytes.readUInt16BE(0) !== 0xffd8 ||
    bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
  )
    throw videoError('invalid_media')

  return bytes
}

export async function decodeVideo(
  source: VideoSource,
  mode: VideoMode,
  decoder: Decoder,
  signal: AbortSignal,
): Promise<DecodedVideo> {
  signal.throwIfAborted()
  if (source.bytes.length > VIDEO_LIMITS.bytes) throw videoError('limit')
  if (source.bytes.length === 0) throw videoError('invalid_media')
  const seconds = await decoder.inspect(source)

  signal.throwIfAborted()
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) throw videoError('invalid_media')
  if (seconds > VIDEO_LIMITS.durationMs / 1000) throw videoError('limit')
  const durationMs = videoDurationMs(seconds)

  if (durationMs === null) throw videoError('invalid_media')
  if (mode !== 'frames') return { durationMs, frames: [] }
  const times = frameTimes(durationMs)
  const data = await decoder.sample(times)

  signal.throwIfAborted()
  if (!Array.isArray(data) || data.length !== times.length) throw videoError('invalid_media')
  const frames: VideoFrame[] = []

  try {
    for (const [index, atMs] of times.entries())
      frames.push({ atMs, bytes: frameBytes(data[index]) })

    return { durationMs, frames }
  } catch (error) {
    for (const { bytes } of frames) bytes.fill(0)
    throw error
  }
}
