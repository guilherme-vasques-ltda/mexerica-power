export type TopicReason = 'sales' | 'scheduling' | 'billing'

export type TopicChoice = { id: string; botId: string } & (
  | { action: 'dismiss' }
  | { action: 'continue' }
  | { action: 'consult'; reviewed: string }
)

export type TopicOperation =
  | { kind: 'specialistView'; sessionId: string; locale: string }
  | { kind: 'specialistAnswer'; sessionId: string; locale: string; choice: TopicChoice }

export type TopicSuggestion = {
  id: string
  botId: string
  name: string
  reason: TopicReason
  excerpt: string
  consultationAvailable: boolean
}

/** `answered`: the person already chose for this request, so nothing else is offered for it. */
export type TopicView = { suggestion?: TopicSuggestion; answered?: true }
