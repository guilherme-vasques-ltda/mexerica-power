type OfferedAnswer = {
  requestId: string
  choices?: string[]
  text?: string
  answeredAt: string
}

export type RequestAnswerSuggestion = OfferedAnswer & {
  source: 'request'
  citation: string
}

export type AnswerSuggestion =
  | (OfferedAnswer & { sessionId: string; title?: string; question: string })
  | RequestAnswerSuggestion

export const requestPeriodConfirmation = (value: string) => value.startsWith('request-period:')
