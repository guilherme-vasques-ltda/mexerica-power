// The audio, video, photos and documents a bot's WhatsApp receives, kept in its own space (MEP-180 S7). The bridge
// sends the bytes to the file's own upload ticket, so they reach the space's place, disk, bucket
// or computer, without a copy on this server. The message records where its media went.
import {
  BRIDGE_MEDIA,
  bridgeUploadsMedia,
  fileByteLimit,
  sendBridgeMedia,
} from '@/mexerica/transcription/bridge-media'
import { inboxMessages } from '@/mexerica/whatsapp/inbox-docs'
import { findTranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'

import { botSpace, BotStorageError, createPendingFile, now } from './files'
import { objectUrl } from './http'
import { fileName } from './names'
import { discardUpload } from './quota'
import { storageFiles } from './store'
import { signStorageTicket } from './ticket'
import { deleteForever, trashFile } from './trash'

import type { BotStorageContext } from './files'
import type { StorageFile, StorageSpace } from './types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { BridgeClient, BridgeEvents } from '@/mexerica/whatsapp/bridge-client'
import type { TranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'
import type { StoredMediaField } from '@/mexerica/whatsapp/stored-media'
import type { ObjectId } from 'mongodb'

type Bridge = Pick<BridgeClient, 'request' | 'features'>
type Received = BridgeEvents['message.received']

export type WhatsappMediaDeps = {
  settings: () => MexericaBotStorageSettings
  context: (settings: MexericaBotStorageSettings) => BotStorageContext
  keys: () => SessionSealKeys
  /** The bridge while it is linked; null otherwise. */
  bridge: () => Bridge | null
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  /** Where the bridge PUTs a pending file: this server's ticket link. */
  address?: (fileId: string) => string
}

/** One more try after a failed one, then the media is not saved. */
const TRIES = 2
const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'audio/aac': '.aac',
  'audio/amr': '.amr',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/3gpp': '.3gp',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
}

const ticketUrl = (fileId: string) => objectUrl(signStorageTicket(fileId, 'put').ticket)

/**
 * A document keeps its own name when it is a valid file name. Anything else is named "image
 * YYYY-MM-DD HH-MM-SS.jpg": the kind and the message's time, nothing of the contact.
 */
function mediaName(kind: string, contentType: string, at: Date, name?: string) {
  const own = kind === 'document' ? fileName(name) : null

  if (own) return own
  const stamp = at.toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-')

  return `${kind} ${stamp}${EXTENSIONS[contentType] ?? ''}`
}

async function mark(messageId: ObjectId, stored: StoredMediaField, first = false) {
  const { matchedCount } = await inboxMessages().updateOne(
    { _id: messageId, ...(first ? { stored: { $exists: false } } : {}) },
    { $set: { stored } },
  )

  return matchedCount > 0
}

/** A no that another try would not change: no room, too large, or no such bot. */
const final = (error: unknown) =>
  error instanceof BotStorageError && (error.status < 500 || error.status === 507)

type Attempt = {
  deps: WhatsappMediaDeps
  ctx: BotStorageContext
  bridge: Bridge
  number: WhatsappNumber
  event: Received
  target: TranscriptTarget & { messageId: ObjectId }
  kind: string
  contentType: string
}

/** Whether the media is still wanted: the same pairing, its message, and the storage on. */
async function stillWanted({ deps, number, target }: Attempt) {
  const current = await deps.numbers.get(number.botId)

  return (
    deps.settings().enabled &&
    (current?.state === 'connected' || current?.state === 'reconnecting') &&
    current.generation === number.generation &&
    (await inboxMessages().countDocuments({ _id: target.messageId }, { limit: 1 })) > 0
  )
}

async function saveOnce(attempt: Attempt): Promise<StoredMediaField | 'retry'> {
  const { deps, ctx, number, event, target } = attempt
  const at = new Date(Math.min(event.timestamp * 1000, now(ctx).getTime()))
  let file: StorageFile | null = null
  let ready: StorageFile | null = null

  try {
    const sent = await sendBridgeMedia(
      attempt.bridge,
      {
        account: number.botId,
        generation: number.generation,
        chat: event.chat,
        id: event.id,
        maxBytes: fileByteLimit(ctx),
      },
      async (bytes) => {
        if (bytes === null || !(await stillWanted(attempt))) return null
        const space: StorageSpace = await botSpace(
          { teamId: number.teamId, sessionId: number.botId, userId: number.ownerId },
          now(ctx),
        )

        file = await createPendingFile(ctx, space, {
          folder: 'whatsapp',
          name: mediaName(attempt.kind, attempt.contentType, at, event.media?.name),
          size: bytes,
          contentType: attempt.contentType,
          origin: {
            kind: 'whatsapp',
            messageId: target.messageId.toHexString(),
            contactId: target.contactId.toHexString(),
            at: at.toISOString(),
          },
          createdBy: { botSessionId: number.botId },
        })

        return (deps.address ?? ticketUrl)(file._id)
      },
    )
    const pending = file as StorageFile | null

    if (sent === null || !pending) return { state: 'not_saved' }
    ready = await storageFiles().findOne({ _id: pending._id, state: 'ready' })

    return ready
      ? {
          state: 'saved',
          fileId: ready._id,
          name: ready.name,
          size: ready.size,
          contentType: ready.contentType,
        }
      : 'retry'
  } catch (error) {
    return final(error) ? { state: 'not_saved' } : 'retry'
  } finally {
    const pending = file as StorageFile | null

    // An upload that never arrived gives its room back now, not at the next sweep.
    if (pending && !ready) await discardUpload(pending, { state: 'pending' }).catch(() => false)
  }
}

/**
 * Saves a stored message's audio, video, photo or document in the bot's `whatsapp/` folder, when the storage is on
 * and the bridge can send media; an older bridge leaves the message as it was. Only the copy that
 * marks the message first saves it. A media that does not fit, or a place that is not there, ends
 * as not saved, and the message stays whatever happens.
 */
export function whatsappMediaStore(deps: WhatsappMediaDeps) {
  return async (number: WhatsappNumber, event: Received): Promise<void> => {
    const wanted = savable(deps, event)

    if (!wanted) return
    const target = await findTranscriptTarget(deps.keys(), number.botId, event.chat, event.id)
    const messageId = target?.messageId

    if (!target || !messageId) return
    const ctx = deps.context(wanted.settings)

    if (!(await mark(messageId, { state: 'saving', since: now(ctx) }, true))) return
    const stored = fits(wanted.media, ctx)
      ? await saveWithRetry({
          deps,
          ctx,
          bridge: wanted.bridge,
          number,
          event,
          kind: wanted.kind,
          contentType: contentTypeOf(wanted.media.mimetype),
          target: { ...target, messageId },
        })
      : NOT_SAVED

    await mark(messageId, stored)
  }
}

const NOT_SAVED: StoredMediaField = { state: 'not_saved' }

/** The storage on, a received audio or video, and a bridge that can send it; null otherwise. */
function savable(deps: WhatsappMediaDeps, event: Received) {
  const settings = deps.settings()
  const bridge = deps.bridge()
  const media = event.media
  const kind = BRIDGE_MEDIA.find((type) => type === media?.type)

  if (!settings.enabled || !media || !kind || event.fromMe) return null
  if (!bridge || !bridgeUploadsMedia(bridge)) return null

  return { settings, bridge, media, kind }
}

/** Whether the size the bridge announced is one this storage takes. */
const fits = (media: { bytes: number }, ctx: BotStorageContext) =>
  Number.isSafeInteger(media.bytes) && media.bytes <= fileByteLimit(ctx)

const contentTypeOf = (mimetype: string) => (mimetype.split(';')[0] ?? '').trim().toLowerCase()

/** One try and, when it may help, one more; then not saved. */
async function saveWithRetry(attempt: Attempt): Promise<StoredMediaField> {
  for (let tries = 0; tries < TRIES; tries++) {
    const outcome = await saveOnce(attempt)

    if (outcome !== 'retry') return outcome
  }

  return NOT_SAVED
}

const untrash = (file: StorageFile) =>
  storageFiles().updateOne(
    { _id: file._id, trashedAt: file.trashedAt, purgingAt: { $exists: false } },
    { $unset: { trashedAt: '', purgeAfter: '' } },
  )

const exists = async (fileId: string) =>
  (await storageFiles().countDocuments({ _id: fileId }, { limit: 1 })) > 0

/**
 * Deletes one file for good and says whether it is gone. Any failure, another deletion on its way
 * included, leaves it: a file this call put in the trash goes back where it was.
 */
async function deleteMedia(ctx: BotStorageContext, file: StorageFile) {
  let trashed: StorageFile | null = null

  try {
    trashed = await trashFile(ctx, file)
    await deleteForever(ctx, trashed)
  } catch {
    if (!file.trashedAt && trashed?.trashedAt) await untrash(trashed).catch(() => null)

    return false
  }

  return !(await exists(file._id))
}

/**
 * Deletes for good WhatsApp media of this bot's space, each where its bytes are, and marks their
 * messages removed only once the file is confirmed gone. An id of something else is answered as
 * removed and changes nothing; a file that could not be deleted now is failed, and its messages
 * still point to it.
 */
export async function removeWhatsappMedia(
  ctx: BotStorageContext,
  space: StorageSpace,
  fileIds: readonly string[],
) {
  const removed: string[] = []
  const failed: string[] = []
  let freedBytes = 0

  for (const fileId of new Set(fileIds)) {
    const file = await storageFiles().findOne({ _id: fileId })
    const ours = file?.spaceId === space._id && file.origin.kind === 'whatsapp'

    if (file && !ours) {
      removed.push(fileId)
      continue
    }
    if (file && !(await deleteMedia(ctx, file))) {
      failed.push(fileId)
      continue
    }
    if (file?.state === 'ready') freedBytes += file.size
    await inboxMessages().updateMany(
      { botId: space.ref, 'stored.fileId': fileId },
      { $set: { stored: { state: 'removed' } } },
    )
    removed.push(fileId)
  }

  return { removed, failed, freedBytes }
}
