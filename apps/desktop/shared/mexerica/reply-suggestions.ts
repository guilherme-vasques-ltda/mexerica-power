/** Whether an AI the person connected can write suggestions for them. */
export type ReplyAi = 'ready' | 'unsupported' | 'missing'
export type ReplyModel = { runtimeId: string; model: string; label: string }
type ReplySelection = Pick<ReplyModel, 'runtimeId' | 'model'>
export type ReplyPreferences = {
  selection: ReplySelection | null
  /** Omitted by servers that only support a single model. */
  decision?: { mode: 'off' | 'chat' } | ({ mode: 'model' } & ReplySelection)
  prompt: string
  personalize: boolean
}
export type ReplySwitch = {
  version: 1
  enabled: boolean
  ai?: ReplyAi
  models?: ReplyModel[]
  decisionModels?: ReplyModel[]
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
