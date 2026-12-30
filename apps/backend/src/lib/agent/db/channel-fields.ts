/** A channel holds people and Bot sessions; it runs no agent of its own. */
export type ChannelFields = {
  externalBotDirectLink?: string
  externalBotPrivateRoom?: true
  /** Absent is an ordinary agent conversation. */
  kind?: 'channel'
  /**
   * A Slack channel's or Telegram chat's hidden record (#3702): the Bots talk there, and no
   * person ever sees it in Nuphos, so no listing returns it.
   */
  external?: 'slack' | 'telegram'
  /** Started as a group chat: never a Bot's 1:1 chat, even with only one Bot in it. */
  group?: true
  /** Small, server-encoded WebP shared only through authorized conversation reads. */
  groupPhoto?: string
  agentSessionIds?: string[]
  /**
   * The Bots a teammate brought in while public (#5683): where their owner is not in the
   * chat, they answer only while public.
   */
  guestAgentIds?: string[]
  /**
   * When each such Bot was in the chat. Its owner may read what was posted then, and
   * nothing from before it came or after it left.
   */
  guestSpans?: GuestSpan[]
  /** An ordinary member selected as the group's lead; never an access grant. */
  leadAgentSessionId?: string
  /** Mexerica (MEP-324): bounded automatic handoffs since the last human post. */
  mexericaDiscussion?: import('@/mexerica/channel-discussion').ChannelDiscussion
  /** The index of the last channel message each agent has read, by session id. */
  agentReadIndex?: Record<string, number>
  /** The last person's post each agent was woken again to answer, and how many times, by session id. */
  agentReminders?: Record<string, { index: number; count: number }>
  /** Each other member's read marker, by user id, like the owner's `readSeq`. */
  memberReadSeq?: Record<string, number>
  /** Mexerica (MEP-1774): each other member's own unread mark, by user id. */
  mexericaMemberUnreadMarks?: Record<string, import('@/mexerica/mark-unread/mark').UnreadMark>
  /** On an agent: the channels it posted in this turn, woken once when the turn ends. */
  channelWakes?: string[]
  /**
   * People @mentioned here, or invited `by` someone, who have not posted since: their entry.
   * In a channel, a mention also goes once they read up to the latest activity
   * (`markConversationRead`).
   */
  mentions?: Record<string, { messageId: string; at: Date; by?: { id: string; name: string } }>
  /**
   * On a Task: the live call it is in, whose speech and chat arrive as its messages. Kept once
   * the call ends, with `endedAt`, so it still counts toward the team's meeting budget.
   */
  meeting?: { botId: string; botName: string; url: string; voiceMode?: boolean; endedAt?: Date }
}

export type GuestSpan = { agentSessionId: string; from: Date; to?: Date }
