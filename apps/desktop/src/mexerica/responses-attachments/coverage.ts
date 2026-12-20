import { VIDEO_LIMITS } from '../../../shared/mexerica/video-attachments.ts'

import { record, whole } from './contract.ts'
import { isPartial } from './selection.ts'

import type { VideoReview } from '../../../shared/mexerica/video-attachments.ts'
import type { AttachmentRange, Coverage, Evidence } from './contract.ts'

export function parseVideoCoverage(value: unknown): { id: string; review: VideoReview }[] {
  if (!Array.isArray(value)) return []

  return value.slice(0, 4).flatMap((item) => {
    const row = record(item)
    const video = record(row?.video)

    if (
      !video ||
      typeof row?.id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(row.id)
    )
      return []
    const { mode, durationMs, atMs } = video

    if (
      (mode !== 'native' && mode !== 'frames' && mode !== 'omitted') ||
      !whole(durationMs) ||
      durationMs === 0 ||
      durationMs > VIDEO_LIMITS.durationMs ||
      !Array.isArray(atMs) ||
      atMs.length > VIDEO_LIMITS.frames
    )
      return []
    if (
      mode === 'frames'
        ? row.status !== 'partial' ||
          atMs.length === 0 ||
          !atMs.every(
            (ms, index) => whole(ms) && ms < durationMs && (index === 0 || ms > atMs[index - 1]),
          )
        : atMs.length !== 0 || row.status !== (mode === 'native' ? 'unknown' : 'partial')
    )
      return []

    return [{ id: row.id, review: { mode, durationMs, atMs } }]
  })
}

function pdfRange({
  firstPage,
  lastPage,
  pageCount,
}: Record<string, unknown>): AttachmentRange | null {
  return whole(firstPage) &&
    whole(lastPage) &&
    whole(pageCount) &&
    firstPage >= 1 &&
    firstPage <= lastPage &&
    lastPage <= pageCount
    ? { kind: 'pdf', firstPage, lastPage, pageCount }
    : null
}

function audioRange({
  startMs,
  endMs,
  durationMs,
}: Record<string, unknown>): AttachmentRange | null {
  return whole(startMs) &&
    whole(endMs) &&
    whole(durationMs) &&
    startMs < endMs &&
    endMs <= durationMs
    ? { kind: 'audio', startMs, endMs, durationMs }
    : null
}

function range(value: unknown): AttachmentRange | null {
  const r = record(value)

  if (r?.kind === 'pdf') return pdfRange(r)

  return r?.kind === 'audio' ? audioRange(r) : null
}

/** Keeps only citations that fall inside what was really sent, in original page or time. */
function evidence(value: unknown, submitted: AttachmentRange): Evidence | null {
  const e = record(value)
  const excerpt = typeof e?.excerpt === 'string' ? e.excerpt.trim().slice(0, 300) : ''

  if (!e || !excerpt || e.kind !== submitted.kind) return null
  if (submitted.kind === 'pdf') {
    const page = e.page

    return whole(page) && page >= submitted.firstPage && page <= submitted.lastPage
      ? { kind: 'pdf', page, excerpt }
      : null
  }
  const { startMs, endMs } = e

  return whole(startMs) &&
    whole(endMs) &&
    startMs < endMs &&
    startMs >= submitted.startMs &&
    endMs <= submitted.endMs
    ? { kind: 'audio', startMs, endMs, excerpt }
    : null
}

/** The host's coverage for one reply; anything malformed is dropped, never shown as read. */
export function parseCoverage(value: unknown): Coverage[] {
  if (!Array.isArray(value)) return []

  return value.slice(0, 4).flatMap((item): Coverage[] => {
    const c = record(item)
    const submitted = range(c?.submitted)

    if (!c || typeof c.id !== 'string' || !c.id || !submitted) return []
    const list = Array.isArray(c.evidence) ? c.evidence.slice(0, 16) : []

    return [
      {
        id: c.id,
        submitted,
        status: c.status === 'partial' || isPartial(submitted) ? 'partial' : 'unknown',
        evidence: list.flatMap((e) => evidence(e, submitted) ?? []),
      },
    ]
  })
}
