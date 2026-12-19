// The phone apps upload a message's files through the team mount, before the turn starts, so
// their transfer group belongs to no conversation yet (MEP-1285). The conversation that first
// reads the sender's own upload claims it; from then on every other conversation is refused,
// as MEP-392 r2 requires.
import { AppError } from '@/lib/errors'
import { ERROR_COPY, localizedErrorMessage, normalizeLanguage } from '@/mexerica/error-copy'
import { fileTransferGroups } from '@/models'

import type { FileTransferGroup } from '@/models'

export const TRANSFER_OTHER_CONVERSATION = 'transfer_other_conversation'

/** The refusal a person may see: a stable code and plain words in their language. */
export function transferInAnotherConversation(locale?: string | null): AppError {
  return new AppError(
    403,
    TRANSFER_OTHER_CONVERSATION,
    localizedErrorMessage(
      TRANSFER_OTHER_CONVERSATION,
      ERROR_COPY[TRANSFER_OTHER_CONVERSATION]!.en,
      normalizeLanguage(locale) ?? 'en',
    ),
  )
}

/**
 * Binds the sender's unclaimed upload to the reading conversation. True when the group now
 * belongs to it: claimed here, or by a concurrent read of the same conversation.
 */
export async function claimUploadForConversation(
  group: FileTransferGroup,
  scope: { userId: string; sessionId: string },
): Promise<boolean> {
  if (group.sessionId || group.direction !== 'upload' || group.userId !== scope.userId) return false
  const claimed = await fileTransferGroups().updateOne(
    { _id: group._id, sessionId: { $exists: false } },
    { $set: { sessionId: scope.sessionId } },
  )

  if (claimed.matchedCount === 1) return true
  const current = await fileTransferGroups().findOne({ _id: group._id })

  return current?.sessionId === scope.sessionId
}

/**
 * MEP-392 r2 rules: a conversation reads only its own groups, and outside one a group bound to a
 * conversation is its sender's. The sender's unclaimed upload is claimed by the reading conversation.
 */
export async function assertConversationReads(
  scope: { userId: string; sessionId?: string },
  group: FileTransferGroup,
): Promise<void> {
  if (
    scope.sessionId &&
    group.sessionId !== scope.sessionId &&
    !(await claimUploadForConversation(group, { userId: scope.userId, sessionId: scope.sessionId }))
  )
    throw transferInAnotherConversation()
  if (!scope.sessionId && group.sessionId && group.userId !== scope.userId)
    throw transferInAnotherConversation()
}

/** A turn's refusal in the person's language when the catalog has words for its code. */
export function inTurnLanguage(locale: string | null | undefined) {
  return (err: unknown): never => {
    if (err instanceof AppError && err.code === TRANSFER_OTHER_CONVERSATION)
      throw transferInAnotherConversation(locale)
    throw err
  }
}
