import { validVideoRange } from '../../../../shared/mexerica/video-attachments.ts'

import type { VideoRange } from '../../../../shared/mexerica/video-attachments.ts'

export type PdfRange = { kind: 'pdf'; firstPage: number; lastPage: number; pageCount: number }
export type AudioRange = { kind: 'audio'; startMs: number; endMs: number; durationMs: number }
export type AttachmentRange = PdfRange | AudioRange | VideoRange
export type Selection = {
  readonly id: string
  readonly version: string
  readonly range: AttachmentRange
}
export type AttachmentSource = {
  version: string
  range: AttachmentRange
  size: number
  name?: string
  check: () => void
  open: (signal: AbortSignal) => ReadableStream<Uint8Array>
  release?: () => void
}
export type MediaPart =
  | { type: 'input_file'; filename: string; file_data: string }
  | { type: 'input_audio'; audio_url: string }

export const responsesAttachmentLimits = Object.freeze({
  count: 4,
  bytes: 25_000_000,
  audioMs: 20 * 60_000,
})

type Issue = 'unsupported' | 'consent_required' | 'unavailable' | 'invalid_media' | 'limit'
export const attachmentError = (code: Issue) => Object.assign(new Error(code), { code })
export const nonnegative = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

export function validateRange(range: AttachmentRange) {
  if (range.kind === 'video') {
    if (!validVideoRange(range)) throw attachmentError('invalid_media')

    return
  }
  if (range.kind === 'pdf') {
    if (
      !nonnegative(range.firstPage) ||
      !nonnegative(range.lastPage) ||
      !nonnegative(range.pageCount) ||
      range.firstPage < 1 ||
      range.firstPage > range.lastPage ||
      range.lastPage > range.pageCount
    )
      throw attachmentError('invalid_media')

    return
  }
  if (range.kind !== 'audio') throw attachmentError('unsupported')
  if (
    !nonnegative(range.startMs) ||
    !nonnegative(range.endMs) ||
    !nonnegative(range.durationMs) ||
    range.startMs >= range.endMs ||
    range.endMs > range.durationMs
  )
    throw attachmentError('invalid_media')
  if (range.endMs - range.startMs > responsesAttachmentLimits.audioMs)
    throw attachmentError('limit')
}

export async function readBytes(source: AttachmentSource, signal: AbortSignal) {
  signal.throwIfAborted()
  const unavailable = () => {
    signal.throwIfAborted()
    throw attachmentError('unavailable')
  }
  let reader: ReadableStreamDefaultReader<Uint8Array>

  try {
    reader = source.open(signal).getReader()
  } catch {
    return unavailable()
  }
  const bytes = Buffer.alloc(source.size)
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  let offset = 0
  let complete = false

  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  try {
    for (;;) {
      const { value, done } = await reader.read().catch(unavailable)

      signal.throwIfAborted()
      if (done) break
      if (!(value instanceof Uint8Array) || value.length > bytes.length - offset)
        throw attachmentError('invalid_media')
      bytes.set(value, offset)
      offset += value.length
    }
    if (offset !== bytes.length) throw attachmentError('invalid_media')
    complete = true

    return bytes
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!complete) {
      cancel()
      bytes.fill(0)
    }
    reader.releaseLock()
  }
}

export function wavMediaInfo(bytes: Buffer) {
  if (
    bytes.length <= 44 ||
    bytes.toString('latin1', 0, 4) !== 'RIFF' ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    bytes.readUInt32LE(16) !== 16 ||
    bytes.readUInt16LE(20) !== 1 ||
    bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt16LE(32) !== 2 ||
    bytes.readUInt16LE(34) !== 16 ||
    bytes.toString('latin1', 36, 40) !== 'data'
  )
    throw attachmentError('invalid_media')

  const sampleRate = bytes.readUInt32LE(24)
  const pcmBytes = bytes.readUInt32LE(40)

  if (
    sampleRate < 8000 ||
    sampleRate > 48_000 ||
    bytes.readUInt32LE(28) !== sampleRate * 2 ||
    pcmBytes !== bytes.length - 44 ||
    pcmBytes % 2 !== 0
  )
    throw attachmentError('invalid_media')

  return { sampleRate, durationMs: Math.ceil((pcmBytes * 1000) / (sampleRate * 2)) }
}

export async function attachmentPart(
  source: AttachmentSource,
  range: AttachmentRange,
  index: number,
  signal: AbortSignal,
): Promise<MediaPart> {
  if (range.kind === 'video') throw attachmentError('unsupported')
  const bytes = await readBytes(source, signal)

  try {
    if (range.kind === 'audio') {
      if (wavMediaInfo(bytes).durationMs !== range.endMs - range.startMs)
        throw attachmentError('invalid_media')

      return { type: 'input_audio', audio_url: `data:audio/wav;base64,${bytes.toString('base64')}` }
    }

    if (bytes.toString('latin1', 0, 5) !== '%PDF-') throw attachmentError('invalid_media')

    return {
      type: 'input_file',
      filename: `attachment-${index}.pdf`,
      file_data: `data:application/pdf;base64,${bytes.toString('base64')}`,
    }
  } finally {
    bytes.fill(0)
  }
}
export function canonicalRange(range: Selection['range']): Selection['range'] {
  validateRange(range)
  if (range.kind === 'pdf') {
    const { firstPage, lastPage, pageCount } = range

    return { kind: 'pdf', firstPage, lastPage, pageCount }
  }
  if (range.kind === 'audio') {
    const { startMs, endMs, durationMs } = range

    return { kind: 'audio', startMs, endMs, durationMs }
  }
  const { mime, size, durationMs } = range

  return { kind: 'video', mime, size, durationMs }
}
