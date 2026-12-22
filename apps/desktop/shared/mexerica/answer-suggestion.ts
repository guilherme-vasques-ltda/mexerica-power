/** The answer Berga suggests for an open question: one its owner already gave, and where. */
export type AnswerSuggestion = {
  requestId: string
  sessionId: string
  title?: string
  question: string
  choices?: string[]
  text?: string
  answeredAt: string
}
