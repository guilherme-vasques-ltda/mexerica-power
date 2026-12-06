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
import type { Upstream } from '@/mexerica/voice/keys'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type { TranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'

/** Below the worker's lease, like the bridge's own deadline. */
const STORED_UPLOAD_MS = 5 * 60_000

/** The sent size, or null when `stillWanted` said no and nothing left. */
export type MediaSender = (
  upload: SignedUpload,
  stillWanted: () => Promise<boolean>,
) => Promise<number | null>

/** Where the transcription reads a media the bot storage keeps; null when it keeps none. */
export type StoredMediaSource =
  { kind: 'wait' } | { kind: 'not_saved' } | { kind: 'file'; file: MediaFile }

/** Streams a file to the provider's signed link; nothing is written on this server. */
export async function putMediaFile(
  upstream: Upstream,
  upload: SignedUpload,
  hosts: readonly string[],
  file: MediaFile,
  timeoutMs: number,
): Promise<void> {
  const put = await upstream(issuedUploadUrl(upload, hosts).toString(), {
    method: 'PUT',
    body: await file.open(),
    headers: { 'Content-Length': String(file.size) },
    redirect: 'error',
    duplex: 'half',
    signal: AbortSignal.timeout(timeoutMs),
  })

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

export const storedSender =
  (file: MediaFile, hosts: readonly string[], upstream: Upstream = fetch): MediaSender =>
  async (upload, stillWanted) => {
    if (!(await stillWanted())) return null
    await putMediaFile(upstream, upload, hosts, file, STORED_UPLOAD_MS)

    return file.size
  }

/**
 * How this job's media goes out: from the saved file when the bot storage keeps it, else from the
 * bridge. `wait` while the storage is still saving it, `not_saved` when it could not, and null
 * when neither can send it now.
 */
export async function senderFor(
  deps: {
    settings: () => { uploadHosts: readonly string[]; maxFileBytes: number }
    stored?: (target: TranscriptTarget, since: Date) => Promise<StoredMediaSource | null>
    bridge: () => Pick<BridgeClient, 'request' | 'features'> | null
    upstream?: Upstream
  },
  job: Pick<TranscriptionJob, 'botId' | 'generation' | 'createdAt'>,
  opened: { chat: string; waId: string },
  target: TranscriptTarget,
): Promise<MediaSender | 'wait' | 'not_saved' | null> {
  const settings = deps.settings()
  const source = await deps.stored?.(target, job.createdAt)

  if (source?.kind === 'file') return storedSender(source.file, settings.uploadHosts, deps.upstream)
  if (source) return source.kind
  const bridge = deps.bridge()
  const media = {
    account: job.botId,
    generation: job.generation,
    chat: opened.chat,
    id: opened.waId,
    maxBytes: fileByteLimit(settings),
  }

  return bridge ? bridgeSender(bridge, media, settings.uploadHosts) : null
}
