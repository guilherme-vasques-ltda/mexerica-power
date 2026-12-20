import { randomUUID } from 'node:crypto'
import { constants, lstatSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'

import { PDFDocument } from 'pdf-lib'

import {
  attachmentError,
  responsesAttachmentLimits,
  wavMediaInfo,
} from '../main/mexerica/engine/responses-attachment-bytes.ts'
import { validateAttachmentSelections } from '../main/mexerica/engine/responses-attachments.ts'

import type { BigIntStats } from 'node:fs'
import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type {
  AttachmentScope,
  AttachmentSource,
  Selection,
} from '../main/mexerica/engine/responses-attachments.ts'

const maxPicks = 32
const expiresMs = 5 * 60_000

type FileKind = { kind: 'pdf'; pageCount: number } | { kind: 'audio'; durationMs: number }
type Inspection = FileKind & { id: string; version: string; name: string; size: number }
type Pick = { until: number; inspected?: Inspection; stat: BigIntStats; signal: AbortSignal }
type LocalFile = { file: string; pick: Pick; inspected: Inspection }

const stat = (file: string) => lstatSync(file, { bigint: true })
const sameFile = (a: BigIntStats, b: BigIntStats) =>
  b.isFile() &&
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.ctimeNs === b.ctimeNs &&
  a.mtimeNs === b.mtimeNs

async function verifiedBytes(file: string, expected: BigIntStats, signal: AbortSignal) {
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
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(bytes, offset, size - offset, offset)

      if (!bytesRead) throw attachmentError('unavailable')
      offset += bytesRead
    }
    if (!sameFile(expected, await handle.stat({ bigint: true })) || !sameFile(expected, stat(file)))
      throw attachmentError('unavailable')

    return bytes
  } catch (error) {
    bytes?.fill(0)
    throw error
  } finally {
    await handle.close()
  }
}

async function fileKind(file: string, bytes: Buffer): Promise<FileKind> {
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

  return info.kind === 'audio' && range.kind === 'audio' && info.durationMs === range.durationMs
}

function clipAudio(bytes: Buffer, startMs: number, endMs: number) {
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

export class ResponsesAttachmentFiles {
  private picks = new WeakMap<object, Map<string, Pick>>()
  private turns = new Map<string, { until: number; signal: AbortSignal; files: LocalFile[] }>()

  allow(window: object, files: readonly string[], signal: AbortSignal) {
    const candidates = new Map<string, Pick>()
    const until = Date.now() + expiresMs

    for (const file of files.slice(0, maxPicks)) {
      if (
        typeof file !== 'string' ||
        file.length > 4096 ||
        !path.isAbsolute(file) ||
        !['.pdf', '.wav'].includes(path.extname(file).toLowerCase())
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

  async inspect(window: object, file: string, signal: AbortSignal) {
    const pick = this.picks.get(window)?.get(file)

    if (
      !pick ||
      pick.signal !== signal ||
      signal.aborted ||
      pick.until <= Date.now() ||
      !sameFile(pick.stat, stat(file))
    )
      throw attachmentError('unavailable')
    if (pick.stat.size <= 0n) throw attachmentError('invalid_media')
    if (pick.stat.size > BigInt(responsesAttachmentLimits.bytes)) throw attachmentError('limit')
    if (pick.inspected) return pick.inspected
    const bytes = await verifiedBytes(file, pick.stat, signal)

    try {
      const kind = await fileKind(file, bytes)

      signal.throwIfAborted()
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

  allowTurn(window: object, request: StageAttachmentRequest, signal: AbortSignal) {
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
        !candidate ||
        candidate.pick.signal !== signal ||
        signal.aborted ||
        candidate.pick.until <= Date.now() ||
        !sameFile(candidate.pick.stat, stat(candidate.file))
      )
        throw attachmentError('unavailable')
      if (!permittedRange(candidate.inspected, range)) throw attachmentError('unsupported')

      return candidate
    })

    for (const [key, entry] of this.turns)
      if (entry.until <= Date.now() || entry.signal.aborted) this.turns.delete(key)
    if (this.turns.size >= maxPicks) throw attachmentError('limit')
    const key = JSON.stringify([request.teamId, request.conversationId, request.turnId])

    this.turns.set(key, { until: Date.now() + expiresMs, signal, files })
    const entry = this.turns.get(key)
    const revoke = () => {
      if (this.turns.get(key) === entry) this.turns.delete(key)
      signal.removeEventListener('abort', revoke)
      clearTimeout(timer)
    }
    const timer = setTimeout(revoke, expiresMs).unref()

    signal.addEventListener('abort', revoke, { once: true })

    return revoke
  }

  async resolve(
    scope: AttachmentScope,
    selection: Selection,
    signal: AbortSignal,
  ): Promise<AttachmentSource | null> {
    const { range, id, version } = selection
    const key = JSON.stringify([scope.team, scope.conversation, scope.turn])
    const turn = this.turns.get(key)
    const asset = turn?.files.find(
      ({ inspected }) => inspected.id === id && inspected.version === version,
    )

    if (!turn || !asset || !permittedRange(asset.inspected, range)) return null
    const { file, pick } = asset
    const check = () => {
      signal.throwIfAborted()
      turn.signal.throwIfAborted()
      if (turn.until <= Date.now() || !sameFile(pick.stat, stat(file)))
        throw attachmentError('unavailable')
    }

    check()
    const original = await verifiedBytes(file, pick.stat, signal)
    const data = range.kind === 'audio' ? clipAudio(original, range.startMs, range.endMs) : original

    if (data !== original) original.fill(0)

    return {
      version,
      range,
      size: data.length,
      check,
      release: () => {
        data.fill(0)
      },
      open: () =>
        new ReadableStream({
          start(stream) {
            stream.enqueue(data)
            stream.close()
          },
        }),
    }
  }
}
