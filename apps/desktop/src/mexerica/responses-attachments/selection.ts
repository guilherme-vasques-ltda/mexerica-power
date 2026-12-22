import { whole } from './contract.ts'

import type { VideoRange } from '../../../shared/mexerica/video-attachments.ts'
import type { AttachmentRange, InspectedAttachment, Limits, Selection } from './contract.ts'

export type Picked = {
  path: string
  file: InspectedAttachment
  range: AttachmentRange | VideoRange
}
export type RangeIssue = 'pages' | 'page_limit' | 'time' | 'clip'
export type TotalIssue = 'count' | 'bytes'

const CANDIDATE = /\.(pdf|wav)$/i

/** Only PDF and WAV files are offered; the host still checks the real format. */
export const isCandidatePath = (path: string) => CANDIDATE.test(path)

/** A whole PDF, or the first part of a recording up to the clip limit. */
export function defaultRange(file: InspectedAttachment, limits: Limits): Picked['range'] {
  if (file.kind === 'pdf')
    return { kind: 'pdf', firstPage: 1, lastPage: file.pageCount, pageCount: file.pageCount }
  if (file.kind === 'video')
    return { kind: 'video', mime: file.mime, size: file.size, durationMs: file.durationMs }

  return {
    kind: 'audio',
    startMs: 0,
    endMs: Math.min(file.durationMs, limits.audioMs),
    durationMs: file.durationMs,
  }
}

/** A PDF always goes whole (pages 1 to the last); times are milliseconds in the original, end exclusive. */
export function rangeIssue(range: AttachmentRange, limits: Limits): RangeIssue | null {
  if (range.kind === 'pdf') {
    const { firstPage, lastPage, pageCount } = range

    if (!whole(pageCount) || pageCount < 1 || firstPage !== 1 || lastPage !== pageCount)
      return 'pages'

    return limits.pages !== undefined && pageCount > limits.pages ? 'page_limit' : null
  }
  const { startMs, endMs, durationMs } = range

  if (!whole(startMs) || !whole(endMs) || startMs >= endMs || endMs > durationMs) return 'time'

  return endMs - startMs > limits.audioMs ? 'clip' : null
}

/** What leaves the computer: a PDF is counted whole, a recording by the part chosen. */
export function sentBytes({ file, range }: Picked) {
  if (range.kind !== 'audio' || file.kind !== 'audio') return file.size
  const share = (range.endMs - range.startMs) / Math.max(range.durationMs, 1)

  return Math.ceil(file.size * Math.min(Math.max(share, 0), 1))
}

export function totalIssue(picked: readonly Picked[], limits: Limits): TotalIssue | null {
  if (picked.length > limits.count) return 'count'
  const bytes = picked.reduce((sum, item) => sum + sentBytes(item), 0)

  return bytes > limits.bytes ? 'bytes' : null
}

export function isPartial(range: AttachmentRange) {
  return range.kind === 'pdf'
    ? range.firstPage !== 1 || range.lastPage !== range.pageCount
    : range.startMs !== 0 || range.endMs !== range.durationMs
}

export const toSelections = (picked: readonly Picked[]): Selection[] =>
  picked.map(({ file, range }) => ({ id: file.id, version: file.version, range: { ...range } }))

/** "12:30" or "1:02:03" to milliseconds; anything else is null. */
export function parseClock(value: string): number | null {
  const parts = value.trim().split(':')

  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null
  const [h, m, s] = parts.length === 3 ? parts.map(Number) : [0, ...parts.map(Number)]

  if (s > 59 || (parts.length === 3 && m > 59)) return null

  return ((h * 60 + m) * 60 + s) * 1000
}

/** Milliseconds to "m:ss" or "h:mm:ss", rounding the end of a clip up to the second. */
export function formatClock(ms: number, roundUp = false) {
  const total = roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')

  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${s}` : `${String(m)}:${s}`
}
