import { isVideoMime, validVideoRange } from '../../../shared/mexerica/video-attachments.ts'

import type {
  ChannelVideoPost,
  VideoRange,
  VideoMime,
} from '../../../shared/mexerica/video-attachments.ts'

/**
 * Renderer side of selected PDF and WAV analysis (MEP-1447). The host owns the bytes, the
 * consent grant and the request; the window only shows what will be sent and asks the person.
 * A missing method, an old host or a strange answer means "not offered": the old flow stays.
 */
export type PdfRange = { kind: 'pdf'; firstPage: number; lastPage: number; pageCount: number }
export type AudioRange = { kind: 'audio'; startMs: number; endMs: number; durationMs: number }
export type AttachmentRange = PdfRange | AudioRange
export type Selection = { id: string; version: string; range: AttachmentRange | VideoRange }

export type Limits = { count: number; bytes: number; audioMs: number; pages?: number }
export type Destination = {
  provider: 'anthropic' | 'google'
  model: string
  payer: 'connected-account'
}
export type Capability =
  | { version: 1; limits: Limits }
  | { version: 2; limits: Limits & { pages: number }; destination: Destination }
export type ProofStatus = 'ok' | 'cancelled' | 'route' | 'unsupported'
export type DocumentScope = { teamId: string; chatId: string }
export type LocalVideoScope = { team: string; conversation: string; owner: string }

export type InspectIssue = 'unsupported' | 'invalid_media' | 'limit' | 'unavailable'
export type InspectedAttachment = {
  id: string
  version: string
  name: string
  size: number
} & (
  | { kind: 'pdf'; pageCount: number }
  | { kind: 'audio'; durationMs: number }
  | { kind: 'video'; mime: VideoMime; durationMs: number }
)
export type Inspected = { ok: true; file: InspectedAttachment } | { ok: false; issue: InspectIssue }

export type PrepareRequest = {
  instanceId: string
  teamId: string
  conversationId: string
  turnId: string
  model: string
  prompt: string
  selections: Selection[]
  capabilityVersion?: 2
  videoVersion?: 1
  channelBot?: string
}
export type PrepareIssue = 'consent_required' | InspectIssue

/** The only thing a send carries: never bytes, file details or a "consented" flag. */
export const SEND_META_KEY = 'mexerica/responsesAttachments'
export type SendMeta = { version: 1; receipt: string; turnId: string }

export type Evidence =
  | { kind: 'pdf'; page: number; excerpt: string }
  | { kind: 'audio'; startMs: number; endMs: number; excerpt: string }
export type Coverage = {
  id: string
  submitted: AttachmentRange
  status: 'partial' | 'unknown'
  evidence: Evidence[]
}

export type ResponsesAttachmentsWindowApi = {
  mexericaListLocalVideos?: (scope: LocalVideoScope) => Promise<unknown>
  mexericaLocalVideoAction?: (
    scope: LocalVideoScope,
    id: string,
    action: 'save' | 'remove',
  ) => Promise<unknown>
  mexericaResponsesAttachmentsCapability?: (
    instanceId: string,
    model: string,
    scope?: DocumentScope,
  ) => Promise<unknown>
  mexericaProveOriginalPdf?: (
    input: DocumentScope & { instanceId: string; model: string },
  ) => Promise<unknown>
  mexericaVideoAttachmentCapability?: (
    instanceId: string,
    model: string,
    scope: DocumentScope,
    botId?: string,
  ) => Promise<unknown>
  mexericaPostChannelVideo?: (
    post: ChannelVideoPost,
  ) => Promise<{ ok: true } | { ok: false; issue: PrepareIssue }>
  mexericaInspectResponsesAttachments?: (paths: string[]) => Promise<unknown>
  mexericaPrepareResponsesAttachments?: (request: PrepareRequest) => Promise<unknown>
}

export const HARD_LIMITS: Limits = Object.freeze({
  count: 4,
  bytes: 25_000_000,
  audioMs: 20 * 60_000,
})

export const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

export const whole = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

export async function readVideoCapability(
  api: ResponsesAttachmentsWindowApi,
  instanceId: string,
  model: string,
  scope: DocumentScope,
  botId?: string,
) {
  const capability = api.mexericaVideoAttachmentCapability

  if (!capability || (botId && !api.mexericaPostChannelVideo)) return null
  const body = record(await capability(instanceId, model, scope, botId).catch(() => null))
  const transport = record(body?.transport)
  const via = body?.via

  if (
    body?.version !== 1 ||
    !transport ||
    !Array.isArray(body.inputs) ||
    (botId && via !== 'text') ||
    (via !== 'responses' && via !== 'gemini' && via !== 'text')
  )
    return null

  return { inputs: body.inputs as unknown[], transport, via }
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

export function windowApi(): ResponsesAttachmentsWindowApi | null {
  const api = (globalThis as { window?: { api?: unknown } }).window?.api

  return record(api)
}

/** Version 2 only for one whole PDF, sent to the provider, model and paying account named. */
function parseOriginalPdf(body: Record<string, unknown>, model?: string): Capability | null {
  const limits = record(body.limits)
  const destination = record(body.destination)
  const mimeTypes = body.mimeTypes

  if (!limits || !destination) return null
  if (!Array.isArray(mimeTypes) || mimeTypes.length !== 1 || mimeTypes[0] !== 'application/pdf')
    return null
  const { count, bytes, audioMs, pages } = limits
  const { provider, model: target, payer } = destination

  if (count !== 1 || audioMs !== 0 || !whole(bytes) || !whole(pages) || bytes < 1 || pages < 1)
    return null
  if (provider !== 'anthropic' && provider !== 'google') return null
  if (!text(target) || (model !== undefined && target !== model) || payer !== 'connected-account')
    return null

  return {
    version: 2,
    limits: { count: 1, bytes: Math.min(bytes, HARD_LIMITS.bytes), audioMs: 0, pages },
    destination: { provider, model: target, payer },
  }
}

/**
 * Version 1 (OpenAI) with limits no looser than the host seam, or version 2 (one whole PDF on
 * the selected Claude or Google connection, after its test). Anything else keeps the old flow.
 */
export function parseCapability(value: unknown, model?: string): Capability | null {
  const body = record(value)
  const limits = record(body?.limits)

  if (body?.version === 2) return parseOriginalPdf(body, model)
  if (body?.version !== 1 || !limits) return null
  const { count, bytes, audioMs } = limits

  if (!whole(count) || !whole(bytes) || !whole(audioMs)) return null
  if (count < 1 || bytes < 1 || audioMs < 1) return null

  return {
    version: 1,
    limits: {
      count: Math.min(count, HARD_LIMITS.count),
      bytes: Math.min(bytes, HARD_LIMITS.bytes),
      audioMs: Math.min(audioMs, HARD_LIMITS.audioMs),
    },
  }
}

const refused = (issue: InspectIssue): Inspected => ({ ok: false, issue })

const inspectIssue = (issue: unknown): Inspected =>
  refused(
    issue === 'unsupported' || issue === 'invalid_media' || issue === 'limit'
      ? issue
      : 'unavailable',
  )

function inspectedKind(body: Record<string, unknown>): Inspected {
  const { id, version, name, size } = body

  if (!text(id) || !text(version) || !text(name) || !whole(size)) return refused('unavailable')
  if (size === 0) return refused('invalid_media')
  const base = { id, version, name, size }

  if (body.kind === 'pdf' && whole(body.pageCount) && body.pageCount > 0)
    return { ok: true, file: { ...base, kind: 'pdf', pageCount: body.pageCount } }
  if (body.kind === 'audio' && whole(body.durationMs) && body.durationMs > 0)
    return { ok: true, file: { ...base, kind: 'audio', durationMs: body.durationMs } }
  if (body.kind === 'video' && isVideoMime(body.mime) && whole(body.durationMs)) {
    const file = { ...base, kind: 'video' as const, mime: body.mime, durationMs: body.durationMs }

    if (validVideoRange(file)) return { ok: true, file }
  }

  return refused('unsupported')
}

export function parseInspected(value: unknown): Inspected {
  const body = record(value)

  if (!body) return refused('unavailable')

  return body.ok === false ? inspectIssue(body.issue) : inspectedKind(body)
}

export function parseProof(value: unknown): ProofStatus {
  const status = record(value)?.status

  return status === 'ok' || status === 'cancelled' || status === 'route' ? status : 'unsupported'
}

export function parseReceipt(value: unknown): string | null {
  const receipt = record(value)?.receipt

  return text(receipt) && receipt.length <= 512 ? receipt : null
}

export function prepareIssue(err: unknown): PrepareIssue {
  const code = record(err)?.code

  return code === 'consent_required' ||
    code === 'unsupported' ||
    code === 'invalid_media' ||
    code === 'limit'
    ? code
    : 'unavailable'
}

export const sendMeta = (receipt: string, turnId: string): SendMeta => ({
  version: 1,
  receipt,
  turnId,
})
