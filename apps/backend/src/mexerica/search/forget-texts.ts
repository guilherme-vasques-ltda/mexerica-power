// The text of an attached file leaves with the file, its message or its account (MEP-892).
import { mergeAttachmentTexts } from './attachment-text-contract'
import { attachmentTexts, messageSearchIndex } from './store'

import type { AttachmentTextDoc } from './types'
import type { Filter } from 'mongodb'

type Forgotten = Pick<AttachmentTextDoc, 'teamId' | 'sessionId' | 'groupId' | 'fileId'>

/** Takes the files' text out of the search index of their conversations. */
export async function stripIndex(files: readonly Forgotten[]) {
  for (const { teamId, sessionId, groupId, fileId } of files) {
    const docs = await messageSearchIndex()
      .find({ teamId, ...(sessionId ? { sessionId } : {}), 'attachments.groupId': groupId })
      .toArray()

    for (const doc of docs) {
      const kept = doc.attachments.map((entry) => {
        if (entry.groupId !== groupId || (entry.fileId && fileId && entry.fileId !== fileId))
          return entry
        const {
          extractedText: _text,
          extractedAt: _at,
          extractorVersion: _version,
          missingPages: _missing,
          ...rest
        } = entry

        return rest
      })
      const { attachments, attachmentNames, attachmentText } = mergeAttachmentTexts(kept, [])

      await messageSearchIndex().updateOne(
        { _id: doc._id },
        { $set: { attachments, attachmentNames, attachmentText } },
      )
    }
  }
}

/** A file the person deleted, or moved to their computer: its text goes and it is not read again. */
export async function forgetFileText(fileId: string): Promise<void> {
  const files = await attachmentTexts().find({ fileId }).toArray()

  if (!files.length) return
  await attachmentTexts().updateMany(
    { fileId },
    { $set: { state: 'removed', extractedText: '', updatedAt: new Date() } },
  )
  await stripIndex(files)
}

/** Every file text a deleted account owns or sent, in anyone's conversation. */
export async function eraseAccountTexts(userId: string): Promise<void> {
  const theirs: Filter<AttachmentTextDoc> = {
    $or: [{ ownerUserId: userId }, { uploadedBy: userId }],
  }
  const files = await attachmentTexts().find(theirs).toArray()

  await attachmentTexts().deleteMany(theirs)
  await stripIndex(files)
}

/** Takes messages out of the index, with the text of the files that only they sent. */
export async function deleteIndexedMessages(args: {
  sessionId: string
  teamId?: string
  messageIds?: readonly string[]
  /** Files the conversation still has: a message rewritten under another id keeps their text. */
  keptGroupIds?: readonly string[]
  /** The messages were only set aside and can come back. */
  keepTexts?: boolean
}): Promise<void> {
  const filter: Record<string, unknown> = {
    sessionId: args.sessionId,
    ...(args.teamId ? { teamId: args.teamId } : {}),
    ...(args.messageIds && args.messageIds.length > 0
      ? { messageId: { $in: [...args.messageIds] } }
      : {}),
  }

  const index = messageSearchIndex()
  const texts = attachmentTexts()
  const { sessionId } = args
  const kept = [...(args.keptGroupIds ?? [])]

  if (!args.messageIds?.length) {
    await index.deleteMany(filter)
    await texts.deleteMany({ sessionId, groupId: { $nin: kept } })

    return
  }
  const gone: string[] = await index.distinct('attachments.groupId', filter)

  await index.deleteMany(filter)
  if (!gone.length || args.keepTexts) return
  // A file still sent by another message of the conversation keeps its text.
  const still: string[] = await index.distinct('attachments.groupId', {
    sessionId,
    'attachments.groupId': { $in: gone },
  })

  await texts.deleteMany({
    sessionId,
    groupId: { $in: gone.filter((id) => !still.includes(id) && !kept.includes(id)) },
  })
}
