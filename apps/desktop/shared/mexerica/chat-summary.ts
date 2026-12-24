export type ChatSummaryKind = 'asked' | 'happened' | 'pending'
export type ChatSummarySource = { messageId: string; index: number }
export type ChatSummaryItem = {
  kind: ChatSummaryKind
  text: string
  /** The messages that say it, never empty. */
  sources: ChatSummarySource[]
}
export type ChatSummary = {
  version: 1
  sessionId: string
  items: ChatSummaryItem[]
  /** Older messages were not read. */
  partial: boolean
}
export type ChatSummarySources = { version: 1; sessionId: string; messageIds: string[] }

export type ChatSummaryWindowApi = {
  /** False on a server that has no summaries: the button does not appear. */
  mexericaChatSummaryAvailable(): Promise<boolean>
  mexericaChatSummary(teamId: string, sessionId: string, locale: string): Promise<ChatSummary>
  /** Which of these messages the person can still read. */
  mexericaChatSummarySources(
    teamId: string,
    sessionId: string,
    messageIds: string[],
  ): Promise<ChatSummarySources>
}
