import { AppError } from '@/lib/errors'

import { issuedUploadUrl } from './mamute'

import type { SignedUpload } from './mamute'
import type { TranscriptionMedia } from './settings'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'

export const MEDIA_UPLOAD_FEATURE = 'media.upload'
/** The bridge orders media choices by revision; without it, media is never turned on. */
export const MEDIA_REVISION_FEATURE = 'media.revision'
/** The most the bridge downloads for one media. */
export const BRIDGE_MAX_BYTES = 100 * 1024 * 1024

/** The largest file sent: the operator's limit, never above what the bridge accepts. */
export const fileByteLimit = (settings: { maxFileBytes: number }) =>
  Math.min(settings.maxFileBytes, BRIDGE_MAX_BYTES)

/** The bridge's own deadline is 5 minutes from download to the end of the PUT. */
const UPLOAD_TIMEOUT_MS = 6 * 60_000

type Bridge = Pick<BridgeClient, 'request' | 'features'>

/**
 * Whether this bridge can hand media to the provider and keeps the newest choice when servers
 * answer out of order; an older one is never asked for media.
 */
export function bridgeUploadsMedia(bridge: Pick<BridgeClient, 'features'>): boolean {
  return bridge.features.has(MEDIA_UPLOAD_FEATURE) && bridge.features.has(MEDIA_REVISION_FEATURE)
}

/**
 * Tells the bridge which media of one pairing attempt it may keep, at the choice's revision; none
 * turns keeping off. The bridge ignores a revision older than one it already applied, so answers
 * from several servers cannot land out of order. Returns the revision the bridge now holds; a
 * bridge that keeps no media holds nothing to order.
 */
export async function allowBridgeMedia(
  bridge: Bridge,
  account: string,
  generation: number,
  types: readonly TranscriptionMedia[],
  rev: number,
): Promise<number> {
  if (!bridgeUploadsMedia(bridge)) return rev
  const answer = (await bridge.request('account.media', {
    account,
    generation,
    types: [...types],
    rev,
  })) as { rev?: unknown } | null
  const applied = answer?.rev

  if (typeof applied !== 'number' || !Number.isSafeInteger(applied) || applied < rev) {
    throw new AppError(409, 'transcription_bridge_outdated', 'The bridge did not confirm the media')
  }

  return applied
}

/**
 * Has the bridge send one received media to the provider. The link only comes from an upload the
 * provider's authenticated answer created, checked again here against the operator's hosts.
 */
export async function uploadThroughBridge(
  bridge: Bridge,
  media: {
    account: string
    generation: number
    chat: string
    id: string
    maxBytes: number
  },
  upload: SignedUpload,
  hosts: readonly string[],
): Promise<number> {
  if (!bridgeUploadsMedia(bridge)) {
    throw new AppError(
      409,
      'transcription_bridge_outdated',
      'The WhatsApp bridge cannot send media',
    )
  }
  const uploadUrl = issuedUploadUrl(upload, hosts)
  const answer = (await bridge.request(
    'media.upload',
    {
      account: media.account,
      generation: media.generation,
      chat: media.chat,
      id: media.id,
      uploadUrl: uploadUrl.toString(),
      maxBytes: media.maxBytes,
    },
    UPLOAD_TIMEOUT_MS,
  )) as { bytes?: unknown } | null

  const bytes = answer?.bytes

  if (
    typeof bytes !== 'number' ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > media.maxBytes
  ) {
    throw new AppError(502, 'transcription_upload_failed', 'The media did not reach the provider')
  }

  return bytes
}
