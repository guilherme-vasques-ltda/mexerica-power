/** Whether an AI the person connected can write suggestions for them. */
export type ReplyAi = 'ready' | 'unsupported' | 'missing'
export type ReplySwitch = { version: 1; enabled: boolean; ai?: ReplyAi }
export type ReplySuggestions = { version: 1; messageId: string; suggestions: string[] }

export type ReplySuggestionsWindowApi = {
  /** Null on a server that has no suggestions: the switch does not appear. */
  mexericaReplySwitch(teamId: string): Promise<ReplySwitch | null>
  mexericaSetReplySwitch(enabled: boolean): Promise<ReplySwitch>
  mexericaReplySuggestions(channelId: string, messageId: string): Promise<ReplySuggestions>
}
