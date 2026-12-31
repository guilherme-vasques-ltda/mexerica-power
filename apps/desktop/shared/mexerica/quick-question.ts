// What Desktop and the server agree on for a quick question: one answer from the person's own AI,
// with no Agent, and web research only when they turn it on. The server keeps nothing.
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

export type QuickQuestionWindowApi = {
  /** Null on a server without quick questions. */
  mexericaQuickQuestionOffer(teamId: string): Promise<unknown>
  mexericaAskQuickQuestion(request: QuickQuestionRequest): Promise<unknown>
  mexericaCancelQuickQuestion(id: string): Promise<void>
}
