import {
  frameTimes,
  isVideoMime,
  routeVideo,
  VIDEO_LIMITS,
  videoPath,
} from '../../../shared/mexerica/video-attachments.ts'

import {
  parseCapability,
  parseInspected,
  parseProof,
  parseReceipt,
  prepareIssue,
  readVideoCapability,
  record,
  sendMeta,
  whole,
  windowApi,
} from './contract.ts'
import { defaultRange, isCandidatePath, toSelections } from './selection.ts'

import type { VideoReview, VideoTransport } from '../../../shared/mexerica/video-attachments.ts'
import type {
  Capability,
  Destination,
  InspectIssue,
  Limits,
  PdfRange,
  PrepareIssue,
  ResponsesAttachmentsWindowApi,
  SendMeta,
} from './contract.ts'
import type { Picked } from './selection.ts'

/** Where the reply goes; the host checks every field again before it keeps a grant. */
export type ConsentContext = {
  instanceId: string
  teamId: string
  conversationId: string
  model: string
  modelLabel: string
  provider: string
  channelBot?: string
  /** A private Bot topic: its turns take no receipt, so nothing is offered, tested or inspected. */
  topic?: boolean
}
export type SkipIssue = InspectIssue | 'pdf_only'
export type Skipped = { path: string; name: string; issue: SkipIssue }
export type Offer = {
  limits: Limits
  picked: Picked[]
  skipped: Skipped[]
  destination?: Destination
  video?: { provider: 'OpenAI' | 'Google' | null; review?: VideoReview }
}
/** A connection test that did not pass: the draft stays and the next send goes as before. */
export type TestStopped = 'test_declined' | 'test_failed'

export class PrepareError extends Error {
  readonly issue: PrepareIssue

  constructor(issue: PrepareIssue) {
    super(issue)
    this.issue = issue
  }
}

const wholePdf = ({ firstPage, lastPage, pageCount }: PdfRange) =>
  firstPage === 1 && lastPage === pageCount

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

const proofs = new Set<string>()
const proofKey = ({ instanceId, teamId, conversationId, model }: ConsentContext) =>
  JSON.stringify([instanceId, teamId, conversationId, model])

/** Forgets the connection tests of this window, as a new page would. */
export function resetConnectionTests() {
  proofs.clear()
}

/**
 * The selected Claude or Google connection reads a PDF only after a test the person confirms in
 * the app's own window. A passed test is not asked again; a declined or failed one is not asked
 * again in this conversation, and that send keeps its draft.
 */
async function capabilityFor(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi,
): Promise<Capability | TestStopped | 'topic_unavailable' | null> {
  const capabilityOf = api.mexericaResponsesAttachmentsCapability
  const scope = { teamId: context.teamId, chatId: context.conversationId }
  const read = async () =>
    capabilityOf
      ? parseCapability(
          await capabilityOf(context.instanceId, context.model, scope).catch(() => null),
          context.model,
        )
      : null
  const found = await read()

  if (context.topic) return found && 'topic_unavailable'
  const key = proofKey(context)
  const prove = api.mexericaProveOriginalPdf

  if (found || !prove || proofs.has(key) || !paths.some((path) => /\.pdf$/i.test(path)))
    return found
  const status = parseProof(
    await prove({ instanceId: context.instanceId, model: context.model, ...scope }).catch(
      () => null,
    ),
  )

  if (status === 'route') return null
  if (status !== 'ok') {
    proofs.add(key)

    return status === 'cancelled' ? 'test_declined' : 'test_failed'
  }
  const proved = await read()

  return proved?.version === 2 ? proved : 'test_failed'
}

async function offerVideo(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi | null,
): Promise<Offer | 'video_unavailable' | 'cancelled'> {
  const inspect = api?.mexericaInspectResponsesAttachments

  if (!api || !inspect || !api.mexericaPrepareResponsesAttachments) return 'video_unavailable'
  const body = await readVideoCapability(
    api,
    context.instanceId,
    context.model,
    { teamId: context.teamId, chatId: context.conversationId },
    context.channelBot,
  )

  if (!body) return 'video_unavailable'
  const { transport, via } = body
  const raw = record(transport.video)
  const video: VideoTransport = { image: transport.image === true }

  if (raw && Array.isArray(raw.mimeTypes) && whole(raw.bytes))
    video.video = {
      mimeTypes: raw.mimeTypes.filter(isVideoMime),
      bytes: Math.min(raw.bytes, VIDEO_LIMITS.bytes),
    }
  const provider = via === 'responses' ? 'OpenAI' : via === 'gemini' ? 'Google' : null
  const limits = { count: via === 'responses' ? 4 : 1, bytes: 25_000_000, audioMs: 20 * 60_000 }
  const candidates = paths.filter(
    (path) => videoPath(path) || (via === 'responses' && isCandidatePath(path)),
  )
  const skipped: Skipped[] = paths.flatMap((path) =>
    candidates.includes(path) ? [] : [{ path, name: baseName(path), issue: 'unsupported' }],
  )
  const videos = paths.filter(videoPath)

  if (videos.length !== 1 || paths.length > limits.count || skipped.length) {
    return {
      limits,
      picked: [],
      skipped: paths.map((path) => ({ path, name: baseName(path), issue: 'unsupported' })),
      video: { provider },
    }
  }
  const result = await inspect(candidates).catch(() => null)

  if (!Array.isArray(result) || result.length !== candidates.length) return 'cancelled'
  const picked: Picked[] = []
  let review: VideoReview | undefined

  for (const [index, path] of candidates.entries()) {
    const parsed = parseInspected(result[index])

    if (!parsed.ok) {
      skipped.push({ path, name: baseName(path), issue: parsed.issue })
      continue
    }
    const range = defaultRange(parsed.file, limits)

    if (range.kind === 'video') {
      const mode = routeVideo(
        range,
        body.inputs.filter((input) => input === 'image' || input === 'video'),
        video,
      )

      review = {
        mode,
        durationMs: range.durationMs,
        atMs: mode === 'frames' ? frameTimes(range.durationMs) : [],
      }
    }
    picked.push({ path, file: parsed.file, range })
  }
  if (!review && skipped.length === 0) return 'video_unavailable'

  return { limits, picked, skipped, video: { provider, review } }
}

/**
 * What to ask before a send, or null when the host does not offer selected media.
 * Refusing local inspection cancels the whole send. Only the host reads files. Every other
 * file is listed as skipped, because a turn with a receipt carries no other attachment.
 */
export async function offerFor(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
): Promise<Offer | TestStopped | 'cancelled' | 'video_unavailable' | 'topic_unavailable' | null> {
  if (paths.some(videoPath)) return offerVideo(paths, context, api)
  const candidates = paths.filter(isCandidatePath)

  if (candidates.length === 0 || !api?.mexericaResponsesAttachmentsCapability) return null
  const capability = await capabilityFor(candidates, context, api)

  if (!capability || typeof capability === 'string') return capability
  const inspect = api.mexericaInspectResponsesAttachments

  if (!inspect || !api.mexericaPrepareResponsesAttachments) return 'cancelled'
  const result: unknown = await inspect(candidates).catch(() => null)

  if (!Array.isArray(result) || result.length !== candidates.length) return 'cancelled'
  const picked: Picked[] = []
  const skipped: Skipped[] = []
  const pdfOnly = capability.version === 2

  for (const path of paths)
    if (!isCandidatePath(path)) skipped.push({ path, name: baseName(path), issue: 'unsupported' })
  for (const [index, path] of candidates.entries()) {
    const inspected = parseInspected(result[index])

    if (!inspected.ok) skipped.push({ path, name: baseName(path), issue: inspected.issue })
    else if (pdfOnly && inspected.file.kind !== 'pdf')
      skipped.push({ path, name: inspected.file.name, issue: 'pdf_only' })
    else
      picked.push({
        path,
        file: inspected.file,
        range: defaultRange(inspected.file, capability.limits),
      })
  }

  return {
    limits: capability.limits,
    picked,
    skipped,
    ...(capability.version === 2 && { destination: capability.destination }),
  }
}

/** Turns the person's confirmation into a one-time local receipt for this send only. */
export async function prepareConsent(
  picked: readonly Picked[],
  context: ConsentContext,
  prompt: string,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
  newTurnId: () => string = () => crypto.randomUUID(),
  destination?: Destination,
): Promise<SendMeta> {
  const prepare = api?.mexericaPrepareResponsesAttachments

  if (!prepare) throw new PrepareError('unsupported')
  if (picked.some(({ range }) => range.kind === 'pdf' && !wholePdf(range)))
    throw new PrepareError('unsupported')
  if (destination && (destination.model !== context.model || picked.length !== 1))
    throw new PrepareError('unsupported')
  const turnId = newTurnId()
  const video = picked.some(({ range }) => range.kind === 'video')
  let answer: unknown

  try {
    answer = await prepare({
      instanceId: context.instanceId,
      teamId: context.teamId,
      conversationId: context.conversationId,
      turnId,
      model: context.model,
      prompt,
      selections: toSelections(picked),
      ...(destination && { capabilityVersion: 2 as const }),
      ...(video && { videoVersion: 1 as const }),
      ...(video && context.channelBot && { channelBot: context.channelBot }),
    })
  } catch (err) {
    throw new PrepareError(prepareIssue(err))
  }
  const receipt = parseReceipt(answer)

  if (!receipt) throw new PrepareError(prepareIssue({ code: record(answer)?.issue }))

  return sendMeta(receipt, turnId)
}
