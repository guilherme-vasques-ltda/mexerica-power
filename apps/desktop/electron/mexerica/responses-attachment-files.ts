/* eslint-disable max-lines -- Picked files share the inspection and consent guards. */
import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { PDFDocument } from 'pdf-lib'

import { VIDEO_LIMITS, videoPath } from '../../shared/mexerica/video-attachments.ts'
import {
  attachmentError,
  responsesAttachmentLimits,
  wavMediaInfo,
} from '../main/mexerica/engine/responses-attachment-bytes.ts'
import { validateAttachmentSelections } from '../main/mexerica/engine/responses-attachments.ts'

import { clipAudio, sameFile, verifiedBytes } from './responses-attachment-local-bytes.ts'
import { videoHeader } from './video-attachments/header.ts'

import type { VideoMime, VideoReview } from '../../shared/mexerica/video-attachments.ts'
import type {
  AuthorizeResponsesAttachment,
  StageAttachmentRequest,
} from '../main/mexerica/engine/responses-attachment-host.ts'
import type { AttachmentSource, Selection } from '../main/mexerica/engine/responses-attachments.ts'
import type { BigIntStats } from 'node:fs'

const maxPicks = 32
const expiresMs = 5 * 60_000

type FileKind =
  | { kind: 'pdf'; pageCount: number }
  | { kind: 'audio'; durationMs: number }
  | { kind: 'video'; durationMs: number; mime: VideoMime }
type Inspection = FileKind & { id: string; version: string; name: string; size: number }
type Pick = { until: number; inspected?: Inspection; stat: BigIntStats; signal: AbortSignal }
type LocalFile = { file: string; pick: Pick; inspected: Inspection }
type Guard = { signal: AbortSignal; check: () => void }
type ReviewFile = { name: string; range: Selection['range']; video?: VideoReview }
type InspectionResult = ({ ok: true } & Inspection) | { ok: false; issue: string }

const stat = (file: string) => lstatSync(file, { bigint: true })

async function fileKind(file: string, bytes: Buffer, signal: AbortSignal): Promise<FileKind> {
  if (videoPath(file)) {
    const mime = videoHeader(file, bytes)

    if (!mime) throw attachmentError('invalid_media')
    const { decodeSelectedVideo } = await import('./video-attachments/decode-window.ts')
    const { durationMs } = await decodeSelectedVideo({ mime, bytes }, 'omitted', signal)

    return { kind: 'video', mime, durationMs }
  }
  if (path.extname(file).toLowerCase() === '.wav')
    return { kind: 'audio', durationMs: wavMediaInfo(bytes).durationMs }
  try {
    const document = await PDFDocument.load(bytes, { updateMetadata: false })
    const pageCount = document.getPageCount()

    if (pageCount > 0) return { kind: 'pdf', pageCount }
  } catch {
    throw attachmentError('invalid_media')
  }
  throw attachmentError('invalid_media')
}

function permittedRange(info: Inspection, range: Selection['range']) {
  if (range.kind !== info.kind) return false
  if (info.kind === 'pdf' && range.kind === 'pdf')
    return (
      range.firstPage === 1 &&
      range.lastPage === info.pageCount &&
      range.pageCount === info.pageCount
    )
  if (info.kind === 'video' && range.kind === 'video')
    return (
      info.durationMs === range.durationMs && info.size === range.size && info.mime === range.mime
    )

  return info.kind === 'audio' && range.kind === 'audio' && info.durationMs === range.durationMs
}

async function approvedSource(
  { file, pick }: LocalFile,
  { range, version }: Selection,
  check: () => void,
): Promise<AttachmentSource> {
  check()
  const original = await verifiedBytes(file, pick.stat, check)
  let data = original

  try {
    check()
    if (range.kind === 'audio') data = clipAudio(original, range.startMs, range.endMs)
  } catch (error) {
    original.fill(0)
    throw error
  }
  if (data !== original) original.fill(0)

  return {
    version,
    range,
    size: data.length,
    check,
    release: () => data.fill(0),
    open: () =>
      new ReadableStream({
        start(stream) {
          check()
          stream.enqueue(data)
          stream.close()
        },
      }),
  }
}

export class ResponsesAttachmentFiles {
  private picks = new WeakMap<object, Map<string, Pick>>()

  allow(window: object, files: readonly string[], signal: AbortSignal) {
    const candidates = new Map<string, Pick>()
    const until = Date.now() + expiresMs

    for (const file of files.slice(0, maxPicks)) {
      if (
        typeof file !== 'string' ||
        file.length > 4096 ||
        !path.isAbsolute(file) ||
        (!['.pdf', '.wav'].includes(path.extname(file).toLowerCase()) && !videoPath(file))
      )
        continue
      try {
        const current = stat(file)

        if (current.isFile()) candidates.set(file, { until, stat: current, signal })
      } catch {
        continue
      }
    }
    const previous = this.picks.get(window)

    for (const [file, pick] of previous ?? []) {
      if (candidates.size >= maxPicks) break
      if (pick.signal === signal && pick.until > Date.now() && !candidates.has(file))
        candidates.set(file, pick)
    }
    this.picks.set(window, candidates)
  }

  private async inspectFile(window: object, file: string, pick: Pick, guard: Guard) {
    const check = () => {
      guard.check()
      if (
        this.picks.get(window)?.get(file) !== pick ||
        pick.until <= Date.now() ||
        !sameFile(pick.stat, stat(file))
      )
        throw attachmentError('unavailable')
    }

    check()
    if (pick.stat.size <= 0n) throw attachmentError('invalid_media')
    const limit = videoPath(file) ? VIDEO_LIMITS.bytes : responsesAttachmentLimits.bytes

    if (pick.stat.size > BigInt(limit)) throw attachmentError('limit')
    if (pick.inspected) return pick.inspected
    const bytes = await verifiedBytes(file, pick.stat, check)

    try {
      const kind = await fileKind(file, bytes, guard.signal)

      check()
      pick.inspected = {
        ...kind,
        id: randomUUID(),
        version: randomUUID(),
        name: path.basename(file),
        size: bytes.length,
      }

      return pick.inspected
    } finally {
      bytes.fill(0)
    }
  }

  async inspect(
    window: object,
    paths: readonly string[],
    account: AbortSignal,
    guard: Guard,
    confirm: (names: readonly string[], signal: AbortSignal) => Promise<boolean>,
    video = false,
  ): Promise<InspectionResult[] | null> {
    guard.check()
    if (!Array.isArray(paths) || paths.length > maxPicks) return null
    const picks = paths.map((file) => {
      const pick = this.picks.get(window)?.get(file)

      return pick?.signal === account && pick.until > Date.now() && (video || !videoPath(file))
        ? pick
        : null
    })
    const names = paths.flatMap((file, i) => (picks[i] ? [path.basename(file)] : []))

    if (names.length && !(await confirm(names, guard.signal))) return null
    guard.check()
    const result: InspectionResult[] = []

    for (const [i, file] of paths.entries()) {
      const pick = picks[i]

      if (!pick || this.picks.get(window)?.get(file) !== pick) {
        result.push({ ok: false, issue: 'unavailable' })
        continue
      }
      try {
        result.push({ ok: true, ...(await this.inspectFile(window, file, pick, guard)) })
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code

        result.push({ ok: false, issue: typeof code === 'string' ? code : 'unavailable' })
      }
    }
    guard.check()

    return result
  }

  allowTurn(
    window: object,
    request: StageAttachmentRequest,
    account: AbortSignal,
    guard: Guard,
    confirm: (
      prompt: string,
      files: readonly ReviewFile[],
      signal: AbortSignal,
      destination?: Parameters<AuthorizeResponsesAttachment>[0]['destination'],
      videoProvider?: Parameters<AuthorizeResponsesAttachment>[0]['videoProvider'],
    ) => Promise<boolean>,
  ): AuthorizeResponsesAttachment {
    guard.check()
    const { teamId, conversationId, turnId, prompt } = request
    const selections = validateAttachmentSelections(request.selections)
    const picks = this.picks.get(window) ?? new Map<string, Pick>()
    const candidates = [...picks].flatMap(([file, pick]): LocalFile[] =>
      pick.inspected ? [{ file, pick, inspected: pick.inspected }] : [],
    )
    const files = selections.map(({ id, version, range }) => {
      const candidate = candidates.find(
        ({ inspected }) => inspected.id === id && inspected.version === version,
      )

      if (
        candidate?.pick.signal !== account ||
        candidate.pick.until <= Date.now() ||
        !sameFile(candidate.pick.stat, stat(candidate.file))
      )
        throw attachmentError('unavailable')
      if (!permittedRange(candidate.inspected, range)) throw attachmentError('unsupported')

      return candidate
    })

    const reviewed = files.map(({ inspected }, i) => ({
      name: inspected.name,
      range: selections[i].range,
    }))
    let requested = false

    return async (current) => {
      if (
        requested ||
        current.prompt !== prompt ||
        !isDeepStrictEqual(current.selections, selections)
      )
        return null
      requested = true
      const signal = AbortSignal.any([guard.signal, current.signal])
      const check = () => {
        signal.throwIfAborted()
        current.check()
        guard.check()
        for (const { file, pick } of files)
          if (
            this.picks.get(window)?.get(file) !== pick ||
            pick.until <= Date.now() ||
            !sameFile(pick.stat, stat(file))
          )
            throw attachmentError('unavailable')
      }

      check()
      const review = reviewed.map((file, i) => ({
        ...file,
        ...(current.video?.[selections[i].id] && { video: current.video[selections[i].id] }),
      }))

      if (
        !(await confirm(current.prompt, review, signal, current.destination, current.videoProvider))
      )
        return null
      check()

      return async (scope, selection) => {
        if (scope.team !== teamId || scope.conversation !== conversationId || scope.turn !== turnId)
          return null
        const index = selections.findIndex((item) => isDeepStrictEqual(item, selection))

        if (index < 0) return null
        const source = await approvedSource(files[index], selection, check)

        return { ...source, name: files[index].inspected.name }
      }
    }
  }
}
