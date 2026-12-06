import { AppError } from '@/lib/errors'

import { issuedUploadUrl } from './mamute'
import { TRANSCRIPTION_MEDIA } from './settings'

import type { SignedUpload } from './mamute'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'

/** The bridge orders media choices by revision; without it, media is never turned on. */
export const MEDIA_REVISION_FEATURE = 'media.revision'
/** The bridge downloads first and sends only on a second call, after the server checked again. */
export const MEDIA_STAGED_FEATURE = 'media.staged'
/** The bridge also takes photos and documents; an older one refuses a list that names them. */
export const MEDIA_FILES_FEATURE = 'media.files'
/** Every kind of media the bridge may keep: what is transcribed, then photos and documents. */
export const BRIDGE_MEDIA = [...TRANSCRIPTION_MEDIA, 'image', 'document'] as const
export type BridgeMediaType = (typeof BRIDGE_MEDIA)[number]
/** The most the bridge downloads for one media. */
export const BRIDGE_MAX_BYTES = 100 * 1024 * 1024

/** The largest file sent: the operator's limit, never above what the bridge accepts. */
export const fileByteLimit = (settings: { maxFileBytes: number }) =>
  Math.min(settings.maxFileBytes, BRIDGE_MAX_BYTES)

/** The bridge's own deadline is 5 minutes from download to the end of the PUT. */
const UPLOAD_TIMEOUT_MS = 6 * 60_000

type Bridge = Pick<BridgeClient, 'request' | 'features'>

/**
 * Whether this bridge keeps the newest choice when servers answer out of order and holds a
 * downloaded media until the server says to send it; an older one is never asked for media.
 */
export function bridgeUploadsMedia(bridge: Pick<BridgeClient, 'features'>): boolean {
  return bridge.features.has(MEDIA_REVISION_FEATURE) && bridge.features.has(MEDIA_STAGED_FEATURE)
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
  types: readonly BridgeMediaType[],
  rev: number,
): Promise<number> {
  if (!bridgeUploadsMedia(bridge)) return rev
  const files = bridge.features.has(MEDIA_FILES_FEATURE)
  const answer = (await bridge.request('account.media', {
    account,
    generation,
    types: types.filter((type) => files || TRANSCRIPTION_MEDIA.some((media) => media === type)),
    rev,
  })) as { rev?: unknown } | null
  const applied = answer?.rev

  if (typeof applied !== 'number' || !Number.isSafeInteger(applied) || applied < rev) {
    throw new AppError(409, 'transcription_bridge_outdated', 'The bridge did not confirm the media')
  }

  return applied
}

export type BridgeMediaRef = {
  account: string
  generation: number
  chat: string
  id: string
  maxBytes: number
}

const outdated = () =>
  new AppError(409, 'transcription_bridge_outdated', 'The WhatsApp bridge cannot send media')
const notSent = () =>
  new AppError(502, 'transcription_upload_failed', 'The media did not reach the provider')

const COUNT = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max
    ? value
    : null

/**
 * Has the bridge send one received media in two steps: it downloads and holds the media, then
 * `address` is asked with the size the bridge holds (null when it did not say) and gives the link
 * to PUT to, or null to drop it.
 * Null when the media was dropped: nothing left at the bridge. The bridge sends to https only.
 */
export async function sendBridgeMedia(
  bridge: Bridge,
  media: BridgeMediaRef,
  address: (bytes: number | null) => Promise<string | null>,
): Promise<number | null> {
  if (!bridgeUploadsMedia(bridge)) throw outdated()
  const attempt = { account: media.account, generation: media.generation }
  const fetched = (await bridge.request(
    'media.fetch',
    { ...attempt, chat: media.chat, id: media.id, maxBytes: media.maxBytes },
    UPLOAD_TIMEOUT_MS,
  )) as { token?: unknown; bytes?: unknown } | null
  const token = fetched?.token

  if (typeof token !== 'string' || !token) throw notSent()
  let uploadUrl: string | null = null

  try {
    uploadUrl = await address(COUNT(fetched?.bytes, media.maxBytes))
  } finally {
    if (uploadUrl === null)
      await bridge.request('media.drop', { ...attempt, token }).catch(() => undefined)
  }
  if (uploadUrl === null) return null
  const answer = (await bridge.request(
    'media.put',
    { ...attempt, token, uploadUrl },
    UPLOAD_TIMEOUT_MS,
  )) as { bytes?: unknown } | null
  const bytes = COUNT(answer?.bytes, media.maxBytes)

  if (bytes === null) throw notSent()

  return bytes
}

/**
 * Has the bridge send one received media to the provider. The link only comes from an upload the
 * provider's authenticated answer created, checked again here against the operator's hosts, and
 * goes out only once `stillWanted` checked again, after the download, that the owner wants it.
 * Null when the check said no: nothing left.
 */
export async function uploadThroughBridge(
  bridge: Bridge,
  media: BridgeMediaRef,
  upload: SignedUpload,
  hosts: readonly string[],
  stillWanted: () => Promise<boolean>,
): Promise<number | null> {
  if (!bridgeUploadsMedia(bridge)) throw outdated()
  const uploadUrl = issuedUploadUrl(upload, hosts).toString()

  return sendBridgeMedia(bridge, media, async () => ((await stillWanted()) ? uploadUrl : null))
}
