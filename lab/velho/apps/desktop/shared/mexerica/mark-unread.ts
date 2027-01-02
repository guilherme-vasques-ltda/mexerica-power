/** "Mark as unread from here" (MEP-1774), as the server answers with every read state. */
export type UnreadMarkFields = {
  /** Goes up at every mark: only then may `readSeq` be lower than what this device knew. */
  readMarkVersion?: number
  /** The reply the conversation reopens at, while it is still unread from there. */
  unreadFromMessageId?: string
}

export type MarkedReadState = {
  activitySeq: number
  readSeq: number
  unread: boolean
} & UnreadMarkFields

/** `canMarkUnread` announces the action: an older server, or a Bot's own work, sends none. */
export type CanMarkUnread = { canMarkUnread?: true }

export type MarkUnreadWindowApi = {
  mexericaMarkUnread(
    sessionId: string,
    messageId: string | undefined,
    teamId: string | undefined,
  ): Promise<MarkedReadState>
}

export type ConversationReadWindowApi = {
  agentMarkConversationRead(
    sessionId: string,
    seq: number,
    teamId?: string,
    /** The newest mark this device knows: a read never clears a later one. */
    markVersion?: number,
  ): Promise<MarkedReadState>
}
