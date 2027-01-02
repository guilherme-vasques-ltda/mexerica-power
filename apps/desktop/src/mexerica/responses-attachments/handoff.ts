import { asksForVideo, videoPath } from '../../../shared/mexerica/video-attachments.ts'

import { record } from './contract.ts'
import { parseCoverage, parseVideoCoverage } from './coverage.ts'

import type { Coverage, SendMeta } from './contract.ts'

/**
 * Memory-only handoff between the confirmation and the send it approved. Nothing here is saved:
 * the receipt goes once, to the turn with the same conversation and files, then it is gone.
 */
type ChannelVideo = { instanceId: string; model: string; botId: string }
type Armed = {
  conversationId: string
  paths: string
  meta: SendMeta
  names: Names
  channel?: ChannelVideo
}
type Names = Readonly<Record<string, string>>
export type ShownCoverage = {
  coverage: Coverage[]
  names: Names
  video?: ReturnType<typeof parseVideoCoverage>
}

export const COVERAGE_FRAME = 'data-responses-attachment-coverage'

let armed: Armed | null = null
const sentNames = new Map<string, Names>()
const shown = new Map<string, ShownCoverage>()
const listeners = new Set<() => void>()
const pathsKey = (paths: readonly string[]) =>
  [...paths].sort((a, b) => a.localeCompare(b)).join('\n')
const emit = () => listeners.forEach((listener) => listener())

export function armResponsesAttachments(
  conversationId: string,
  paths: readonly string[],
  meta: SendMeta,
  names: Names,
  channel?: ChannelVideo,
) {
  armed = { conversationId, paths: pathsKey(paths), meta, names, channel }
}

export function disarmResponsesAttachments() {
  armed = null
}

/** The `agentStart` field for this turn, taken once; any other turn gets nothing. */
export function takeResponsesAttachments(
  conversationId: string | undefined,
  paths: readonly string[],
): { responsesAttachments?: SendMeta } {
  const taken = armed

  if (
    !taken ||
    taken.channel ||
    taken.conversationId !== conversationId ||
    taken.paths !== pathsKey(paths)
  )
    return {}
  armed = null
  sentNames.set(taken.conversationId, taken.names)
  if (shown.delete(taken.conversationId)) emit()

  return { responsesAttachments: taken.meta }
}

export function takeChannelVideo(conversationId: string, paths: readonly string[]) {
  const taken = armed

  if (!taken?.channel || taken.conversationId !== conversationId || taken.paths !== pathsKey(paths))
    return null
  armed = null

  return { ...taken.channel, receipt: taken.meta }
}

/** A turn with a receipt sends only its text: no upload, attachment scope or draft replay. */
export function receiptTurn(
  conversationId: string | undefined,
  filePaths: string[],
  provider?: string | null,
) {
  const fields = takeResponsesAttachments(conversationId, filePaths)
  const receipt = Boolean(fields.responsesAttachments)

  if (!receipt && !asksForVideo(provider) && filePaths.some(videoPath))
    return { fields, receipt, sentPaths: [], blocked: true, videoMessageId: undefined }

  return {
    fields,
    receipt,
    sentPaths: receipt ? [] : filePaths,
    ...(receipt &&
      filePaths.some(videoPath) && { videoMessageId: fields.responsesAttachments?.turnId }),
  }
}

/** Keeps the coverage frame out of the transcript and shows it for the conversation only. */
export function noteResponsesCoverage(conversationId: string | undefined, frame: unknown) {
  const body = record(frame)

  if (body?.type !== COVERAGE_FRAME) return false
  const data = record(body.data)
  const coverage = data?.version === 1 ? parseCoverage(data.coverage) : []
  const video = data?.version === 1 ? parseVideoCoverage(data.coverage) : []

  if (conversationId && (coverage.length || video.length)) {
    shown.set(conversationId, {
      coverage,
      names: sentNames.get(conversationId) ?? {},
      ...(video.length && { video }),
    })
    emit()
  }

  return true
}

export function dismissResponsesCoverage(conversationId: string) {
  if (shown.delete(conversationId)) emit()
}

export function subscribeResponsesCoverage(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const responsesCoverageOf = (conversationId: string | undefined) =>
  (conversationId && shown.get(conversationId)) || null
