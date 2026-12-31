// The server's side of apps/desktop/shared/mexerica/quick-question.ts; contract.test.ts keeps them equal.
export type QuickQuestionReading = 'found' | 'partial' | 'consulted'

export type QuickQuestionSource = {
  /** The number the answer cites as `[n]`. */
  id: number
  title: string
  url: string
  domain: string
  date?: string
  reading: QuickQuestionReading
}

export type QuickQuestionConnection = {
  runtimeId: string
  label: string
  /** Empty when the connection answers with its own default model. */
  models: string[]
}

export type QuickQuestionOffer = {
  version: 1
  ai: 'ready' | 'unsupported' | 'missing'
  connections: QuickQuestionConnection[]
  research: {
    /** The one service in use, by name. */
    service: string | null
    ready: boolean
    problem?: string
    callsPerQuestion: number
    callsPerDay: number
  }
}

export type QuickQuestionRequest = {
  teamId: string
  id: string
  runtimeId: string
  model?: string
  question: string
  locale: string
  search: boolean
  previous?: { question: string; answer: string }
}

export type QuickQuestionAnswer = {
  version: 1
  id: string
  /** Plain text. Only `[n]` of a listed source means anything. */
  text: string
  service?: string
  research: 'off' | 'done' | 'partial'
  sources: QuickQuestionSource[]
}
