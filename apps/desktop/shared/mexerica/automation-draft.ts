// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type AutomationSuggestion = {
  name?: string
  instructions?: string
  hour?: number
  minute?: number
  days?: number[]
}

export type AutomationDraftRequest = {
  teamId: string
  sessionId: string
  locale: string
  goal: string
  zone: string
  expression: string
}
