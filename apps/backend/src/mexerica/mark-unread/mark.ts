// "Mark as unread from here" (MEP-1774). The mark sits beside the read marker of the person who
// made it, never of anyone else, and a version tells the devices which of the two is newer.
import type { ConversationReadState } from '@/lib/agent/db/read-state'

export type UnreadMark = {
  /** Goes up at every mark. A read that names an older one does not clear a newer mark. */
  version: number
  /** `activitySeq` when it was made: reading up to it is what ends the mark. */
  seq: number
  /** The reply it was made from; absent when the whole conversation was marked. */
  messageId?: string
}

export type UnreadMarkState = {
  /** Absent until the first mark. A client takes a lower `readSeq` only with a higher version. */
  readMarkVersion?: number
  /** Where the conversation reopens, while it is still unread from there. */
  unreadFromMessageId?: string
}

/** The owner's own field, or the one of another member of a channel. */
export function unreadMarkField(conversation: { userId?: unknown }, viewerId?: string): string {
  return viewerId === undefined || conversation.userId === viewerId
    ? 'mexericaUnreadMark'
    : `mexericaMemberUnreadMarks.${viewerId}`
}

/** Matches a conversation with no mark newer than the one the reader knew of. */
export const noNewerMark = (field: string, knownVersion: number) => ({
  [`${field}.version`]: { $not: { $gt: knownVersion } },
})

export function unreadMarkState(
  conversation: Readonly<Record<string, unknown>>,
  viewerId: string | undefined,
  readSeq: ConversationReadState['readSeq'],
): UnreadMarkState {
  const mark = (
    viewerId === undefined || conversation.userId === viewerId
      ? conversation.mexericaUnreadMark
      : (conversation.mexericaMemberUnreadMarks as Record<string, unknown> | undefined)?.[viewerId]
  ) as UnreadMark | undefined

  if (!mark) return {}

  return {
    readMarkVersion: mark.version,
    ...(mark.messageId && readSeq < mark.seq ? { unreadFromMessageId: mark.messageId } : {}),
  }
}
