/** Whether an AI the person connected can write suggestions for them. */
export type ReplyAi = 'ready' | 'unsupported' | 'missing'
export type ReplyModel = { runtimeId: string; model: string; label: string }
export type ReplyPreferences = {
  selection: Pick<ReplyModel, 'runtimeId' | 'model'> | null
  prompt: string
  personalize: boolean
}
export type ReplySwitch = {
  version: 1
  enabled: boolean
  ai?: ReplyAi
  models?: ReplyModel[]
  preferences?: ReplyPreferences
  revision?: string
}
export type ReplySuggestions = { version: 1; messageId: string; suggestions: string[] }

export type ReplySuggestionsWindowApi = {
  /** Null on a server that has no suggestions: the switch does not appear. */
  mexericaReplySwitch(teamId: string): Promise<ReplySwitch | null>
  mexericaSetReplySwitch(enabled: boolean): Promise<ReplySwitch>
  mexericaSetReplyPreferences(teamId: string, preferences: ReplyPreferences): Promise<ReplySwitch>
  mexericaReplySuggestions(channelId: string, messageId: string): Promise<ReplySuggestions>
}
