// How a queued WhatsApp media reaches the transcription provider: from the bridge, or, when the
// bot storage keeps the media, from the saved file. The bridge hands each media out only once, so
// with the storage on it is the storage that takes it and the transcription reads the file.
import { AppError } from '@/lib/errors'

import { fileByteLimit, uploadThroughBridge } from './bridge-media'
import { issuedUploadUrl } from './mamute'

import type { BridgeMediaRef } from './bridge-media'
import type { TranscriptionJob } from './jobs'
import type { SignedUpload } from './mamute'
import type { MediaFile } from './media-source'
import type { WorkerDeps } from './worker-deps'
import type { Upstream } from '@/mexerica/voice/keys'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type { TranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'

/** Below the worker's lease, like the bridge's own deadline. */
const STORED_UPLOAD_MS = 5 * 60_000
/** How often the owner's choice and the file's link are asked again while the PUT runs. */
const CHECK_EVERY_MS = 2_000
/** A check that does not answer in this time counts as a no. */
const CHECK_MS = 5_000

/** The sent size, or null when `stillWanted` said no and nothing left. */
export type MediaSender = (
  upload: SignedUpload,
  stillWanted: () => Promise<boolean>,
) => Promise<number | null>

/**
 * Where the transcription reads a media the bot storage keeps; null when it keeps none. `still`
 * says whether the message still points to that same saved file.
 */
export type StoredMediaSource =
  | { kind: 'wait' }
  | { kind: 'not_saved' }
  | { kind: 'file'; file: MediaFile; still: () => Promise<boolean> }

/** Streams an opened file to the provider's signed link; nothing is written on this server. */
export async function putMediaFile(
  upstream: Upstream,
  upload: SignedUpload,
  hosts: readonly string[],
  file: { size: number; body: ReadableStream<Uint8Array> },
  signal: AbortSignal,
): Promise<void> {
  let put: Response

  try {
    put = await upstream(issuedUploadUrl(upload, hosts).toString(), {
      method: 'PUT',
      body: file.body,
      headers: { 'Content-Length': String(file.size) },
      redirect: 'error',
      duplex: 'half',
      signal,
    })
  } catch (error) {
    await file.body.cancel().catch(() => null)
    throw error
  }
  await put.body?.cancel().catch(() => null)
  if (!put.ok) throw new AppError(502, 'transcription_provider_unreachable', 'Upload failed')
}

export const bridgeSender =
  (
    bridge: Pick<BridgeClient, 'request' | 'features'>,
    media: BridgeMediaRef,
    hosts: readonly string[],
  ): MediaSender =>
  (upload, stillWanted) =>
    uploadThroughBridge(bridge, media, upload, hosts, stillWanted)

type Verdict = 'yes' | 'unwanted' | 'removed' | 'unknown'

/** Closed by default: a check that throws or does not answer in CHECK_MS is a no. */
async function verdictOf(
  stillWanted: () => Promise<boolean>,
  still: () => Promise<boolean>,
): Promise<Verdict> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Verdict>((resolve) => {
    timer = setTimeout(() => {
      resolve('unknown')
    }, CHECK_MS)
  })
  const asked = (async (): Promise<Verdict> => {
    if (!(await stillWanted())) return 'unwanted'

    return (await still()) ? 'yes' : 'removed'
  })().catch((): Verdict => 'unknown')

  try {
    return await Promise.race([asked, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Null when the owner took it back; a throw for a removed link or a check that gave no answer. */
function unsent(verdict: Exclude<Verdict, 'yes'>): null {
  if (verdict === 'unwanted') return null
  if (verdict === 'removed') {
    throw new AppError(409, 'transcription_media_not_saved', 'The saved media was removed')
  }
  throw new AppError(503, 'transcription_check_failed', 'The send could not be checked')
}

/**
 * Sends the saved file through `deliver`. It is opened first, and only then, right before the
 * send, the owner's choice and the message's link to the file are checked again; while the send
 * runs they are asked every CHECK_EVERY_MS, and any answer but yes aborts it and closes the file.
 * Null when the owner took it back.
 */
export async function sendStored<T>(
  source: Extract<StoredMediaSource, { kind: 'file' }>,
  stillWanted: () => Promise<boolean>,
  deliver: (body: ReadableStream<Uint8Array>, signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  const reader = (await source.file.open()).getReader()
  const close = () => reader.cancel().catch(() => null)
  const before = await verdictOf(stillWanted, source.still)

  if (before !== 'yes') {
    await close()

    return unsent(before)
  }
  const stop = new AbortController()
  const now = { during: 'yes' as Verdict }
  let done = false
  let asking = false
  const watch = setInterval(() => {
    if (asking || done) return
    asking = true
    void verdictOf(stillWanted, source.still).then((verdict) => {
      asking = false
      if (verdict === 'yes' || done) return
      now.during = verdict
      stop.abort()
      void close()
    })
  }, CHECK_EVERY_MS)
  const body = new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader.read()

      if (chunk.done) controller.close()
      else controller.enqueue(chunk.value)
    },
    cancel: async () => {
      await close()
    },
  })
  let result: T | undefined

  try {
    result = await deliver(
      body,
      AbortSignal.any([stop.signal, AbortSignal.timeout(STORED_UPLOAD_MS)]),
    )
  } catch (error) {
    await close()
    if (now.during === 'yes') throw error
  } finally {
    done = true
    clearInterval(watch)
  }

  return now.during === 'yes' ? (result as T) : unsent(now.during)
}

/** Sends the saved file to the provider's signed link, under `sendStored`'s checks. */
export const storedSender =
  (
    source: Extract<StoredMediaSource, { kind: 'file' }>,
    hosts: readonly string[],
    upstream: Upstream = fetch,
  ): MediaSender =>
  (upload, stillWanted) =>
    sendStored(source, stillWanted, async (body, signal) => {
      await putMediaFile(upstream, upload, hosts, { size: source.file.size, body }, signal)

      return source.file.size
    })

/**
 * How this job's media goes out: from the saved file when the bot storage keeps it, else from the
 * bridge, also when the storage could not save it. `wait` while the storage is still saving it,
 * `not_saved` when it could not and there is no bridge, and null when neither can send it now.
 */
export async function senderFor(
  deps: {
    settings: () => { uploadHosts: readonly string[]; maxFileBytes: number }
    stored?: (target: TranscriptTarget, since: Date) => Promise<StoredMediaSource | null>
    bridge: WorkerDeps['bridge']
    upstream?: Upstream
  },
  job: Pick<TranscriptionJob, 'botId' | 'generation' | 'createdAt'>,
  opened: { chat: string; waId: string },
  target: TranscriptTarget,
): Promise<MediaSender | 'wait' | 'not_saved' | null> {
  const settings = deps.settings()
  const source = await deps.stored?.(target, job.createdAt)

  if (source?.kind === 'file') return storedSender(source, settings.uploadHosts, deps.upstream)
  if (source?.kind === 'wait') return 'wait'
  // Not saved: the bridge may still hold the media; if the storage took it, the bridge says gone.
  const bridge = await deps.bridge(job.botId)
  const media = {
    account: job.botId,
    generation: job.generation,
    chat: opened.chat,
    id: opened.waId,
    maxBytes: fileByteLimit(settings),
  }

  if (bridge) return bridgeSender(bridge, media, settings.uploadHosts)

  return source ? 'not_saved' : null
}
