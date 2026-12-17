// MEP-796: files a held send carries. The transfer store keeps an upload for a day and the
// bucket rule deletes it soon after; a send that may wait 24 hours, then come back as a draft
// for 30 days, holds a retention on each group, and its objects are copied onto themselves
// now and then so the bucket rule never takes them first. Only the sender's own finished
// uploads qualify: nothing local to a Desktop, unfinished or already delivered is accepted.
import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { unwrapUploadPart } from './rules'

import type { RetainedAttachment } from './store'
import type { ClientSession } from 'mongodb'

/** How often a retained object is copied onto itself; well inside a one-day bucket rule. */
export const ATTACHMENT_REFRESH_MS = 12 * 60 * 60_000
/** What a released group keeps, so a download already under way still finishes. */
const RELEASE_GRACE_MS = 60 * 60_000

const unavailable = () =>
  new AppError(
    409,
    'computer_wait_attachment_unavailable',
    'An attached file is not ready to wait for the computer. Attach it again.',
  )

type UploadPart = {
  type: 'transfer-upload'
  groupId: string
  archive?: true
  archiveEntryCount?: number
  files: unknown[]
}

/** The upload parts of a message, normalized; anything else that is not text is refused. */
export function uploadParts(parts: readonly unknown[]): UploadPart[] {
  return parts.flatMap((raw) => {
    const part = unwrapUploadPart(raw)

    if (!part) return []
    if (typeof part.groupId !== 'string' || !ObjectId.isValid(part.groupId)) throw unavailable()
    if (part.status !== undefined && part.status !== 'ready') throw unavailable()
    const archiveEntryCount =
      typeof part.archiveEntryCount === 'number' &&
      Number.isInteger(part.archiveEntryCount) &&
      part.archiveEntryCount > 0
        ? part.archiveEntryCount
        : undefined

    return [
      {
        type: 'transfer-upload' as const,
        groupId: part.groupId,
        ...(part.archive === true ? { archive: true as const } : {}),
        ...(archiveEntryCount !== undefined ? { archiveEntryCount } : {}),
        files: [],
      },
    ]
  })
}

/** Stamps retained file entries onto normalized upload parts for stored chat replay. */
export function readyUploadParts(
  uploads: readonly UploadPart[],
  attachments: readonly RetainedAttachment[],
) {
  return uploads.map((upload, index) => ({
    ...upload,
    status: 'ready' as const,
    files: (attachments[index]?.files ?? []).map((file) => ({ ...file, status: 'ready' as const })),
  }))
}

/** The retention key one held send puts on a group. */
export const retentionKey = (teamId: string, sessionId: string, messageId: string) =>
  `computer-wait:${teamId}:${sessionId}:${messageId}`

/**
 * Checks each group belongs to the sender in this team (and this conversation, when bound to
 * one), that every file finished uploading and is still there, then keeps it until `until`.
 * Returns the files, as stored, so the send and its draft show what it carries.
 */
export async function retainAttachments(
  scope: { teamId: string; sessionId: string; actorUserId: string; messageId: string },
  parts: readonly UploadPart[],
  until: Date,
  session?: ClientSession,
): Promise<RetainedAttachment[]> {
  const retained: RetainedAttachment[] = []
  const key = retentionKey(scope.teamId, scope.sessionId, scope.messageId)
  const now = new Date()

  for (const part of parts) {
    const _id = new ObjectId(part.groupId)
    const group = await fileTransferGroups().findOne(
      { _id, teamId: new ObjectId(scope.teamId) },
      { session },
    )

    if (
      !group ||
      group.direction !== 'upload' ||
      group.userId !== scope.actorUserId ||
      (group.sessionId && group.sessionId !== scope.sessionId) ||
      group.expiresAt <= now ||
      group.deliveredAt
    )
      throw unavailable()
    const items = await fileTransferItems().find({ groupId: _id }, { session }).toArray()

    if (
      items.length === 0 ||
      items.some((item) => item.status !== 'ready' || item.deliveredAt || item.expiresAt <= now)
    )
      throw unavailable()
    // A first message's files upload before its conversation exists: the hold binds them to it,
    // as the turn that runs it reads them through the conversation. Bound elsewhere meanwhile: gone.
    const bound = await fileTransferGroups().updateOne(
      {
        _id,
        expiresAt: { $gt: now },
        deliveredAt: { $exists: false },
        $or: [{ sessionId: scope.sessionId }, { sessionId: { $exists: false } }],
      },
      {
        $set: { sessionId: scope.sessionId },
        $max: { expiresAt: until },
        $addToSet: { retainedBy: key },
      },
      { session },
    )

    if (bound.matchedCount === 0) throw unavailable()
    await fileTransferItems().updateMany(
      { groupId: _id },
      { $max: { expiresAt: until } },
      { session },
    )
    retained.push({
      groupId: part.groupId,
      files: items.map((item) => ({
        fileName: item.fileName,
        size: item.actualSize ?? item.declaredSize ?? null,
      })),
    })
  }

  return retained
}

/** Reject a hold whose retained upload lost any file before runtime preparation. */
export async function verifyRetainedAttachments(wait: {
  teamId: string
  sessionId: string
  messageId: string
  actorUserId: string
  attachments?: RetainedAttachment[]
}): Promise<void> {
  const key = retentionKey(wait.teamId, wait.sessionId, wait.messageId)
  const now = new Date()

  for (const attachment of wait.attachments ?? []) {
    const _id = new ObjectId(attachment.groupId)
    const bound = await fileTransferGroups().findOne(
      {
        _id,
        teamId: new ObjectId(wait.teamId),
        userId: wait.actorUserId,
        sessionId: wait.sessionId,
        retainedBy: key,
        expiresAt: { $gt: now },
      },
      { projection: { _id: 1 } },
    )
    const ready = await fileTransferItems().countDocuments({
      groupId: _id,
      status: 'ready',
      expiresAt: { $gt: now },
    })

    if (!bound || ready !== attachment.files.length) throw unavailable()
  }
}

/** Restarts each retained object's age in the bucket. A missing object fails the refresh. */
export async function refreshAttachments(
  teamId: string,
  attachments: readonly RetainedAttachment[],
): Promise<void> {
  const provider = getStorageProvider(teamId)

  if (!provider.refreshObject) return
  for (const attachment of attachments) {
    const items = await fileTransferItems()
      .find({ groupId: new ObjectId(attachment.groupId) })
      .toArray()

    for (const item of items)
      await provider.refreshObject({
        bucket: item.bucket,
        region: item.region,
        key: item.objectKey,
      })
  }
}

/**
 * The held send no longer needs its files (it ran, or its draft was discarded or purged):
 * a group nothing else retains goes back to a short life and the bucket rule.
 */
export async function releaseAttachments(
  wait: {
    teamId: string
    sessionId: string
    messageId: string
    attachments?: RetainedAttachment[]
  },
  now = new Date(),
): Promise<void> {
  const key = retentionKey(wait.teamId, wait.sessionId, wait.messageId)
  const soon = new Date(now.getTime() + RELEASE_GRACE_MS)

  for (const attachment of wait.attachments ?? []) {
    try {
      await withTransaction(async (session) => {
        const _id = new ObjectId(attachment.groupId)
        const group = await fileTransferGroups().findOneAndUpdate(
          { _id, retainedBy: key },
          { $pull: { retainedBy: key } },
          { returnDocument: 'after', session },
        )

        if (!group || (group.retainedBy?.length ?? 0) > 0) return
        await fileTransferGroups().updateOne(
          { _id, expiresAt: { $gt: soon } },
          { $set: { expiresAt: soon } },
          { session },
        )
        await fileTransferItems().updateMany(
          { groupId: _id, expiresAt: { $gt: soon } },
          { $set: { expiresAt: soon } },
          { session },
        )
      })
    } catch (error) {
      logError('agent.computer_wait.attachment_release_failed', error, {
        group_id: attachment.groupId,
      })
    }
  }
}
