import { AppError } from '@/lib/errors'

import { signedUploadUrl } from './mamute'

import type { TranscriptionMedia } from './settings'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'

export const MEDIA_UPLOAD_FEATURE = 'media.upload'
/** The bridge's own deadline is 5 minutes from download to the end of the PUT. */
const UPLOAD_TIMEOUT_MS = 6 * 60_000

type Bridge = Pick<BridgeClient, 'request' | 'features'>

/** Whether this bridge can hand media to the provider; an older one never announces it. */
export function bridgeUploadsMedia(bridge: Pick<BridgeClient, 'features'>): boolean {
  return bridge.features.has(MEDIA_UPLOAD_FEATURE)
}

/** Tells the bridge which media of one pairing attempt it may keep; none turns keeping off. */
export async function allowBridgeMedia(
  bridge: Bridge,
  account: string,
  generation: number,
  types: readonly TranscriptionMedia[],
): Promise<void> {
  if (!bridgeUploadsMedia(bridge)) return
  await bridge.request('account.media', { account, generation, types: [...types] })
}

/**
 * Has the bridge send one received media to the provider. The link is checked again here, right
 * before it leaves, against the operator's hosts: only a link the provider signed goes out.
 */
export async function uploadThroughBridge(
  bridge: Bridge,
  upload: {
    account: string
    generation: number
    chat: string
    id: string
    uploadUrl: URL
    maxBytes: number
  },
  hosts: readonly string[],
): Promise<number> {
  if (!bridgeUploadsMedia(bridge)) {
    throw new AppError(
      409,
      'transcription_bridge_outdated',
      'The WhatsApp bridge cannot send media',
    )
  }
  const uploadUrl = signedUploadUrl(upload.uploadUrl.toString(), hosts)
  const answer = (await bridge.request(
    'media.upload',
    {
      account: upload.account,
      generation: upload.generation,
      chat: upload.chat,
      id: upload.id,
      uploadUrl: uploadUrl.toString(),
      maxBytes: upload.maxBytes,
    },
    UPLOAD_TIMEOUT_MS,
  )) as { bytes?: unknown } | null

  const bytes = answer?.bytes

  if (
    typeof bytes !== 'number' ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > upload.maxBytes
  ) {
    throw new AppError(502, 'transcription_upload_failed', 'The media did not reach the provider')
  }

  return bytes
}
