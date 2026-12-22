/** Messages set aside in a conversation (MEP-1551), as the server sends them to its owner. */
export type ConversationRewind = {
  id: string
  /** The reply they came after. It may itself be set aside; they can return once it does. */
  messageId: string
  at: string
  /** How many messages were set aside. */
  hidden: number
}

/** `canRewind` announces the action: an older server, or another person's chat, sends none. */
export type RewindFields = { canRewind?: true; rewinds?: ConversationRewind[] }

export type RewindWindowApi = {
  mexericaRewind(sessionId: string, messageId: string, teamId: string): Promise<unknown>
  mexericaUndoRewind(sessionId: string, rewindId: string, teamId: string): Promise<unknown>
}
