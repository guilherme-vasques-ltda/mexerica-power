export type SpecialistAction = 'continue' | 'consult'
export type SpecialistChoice = {
  id: string
  botId: string
} & ({ action: 'dismiss' } | { action: SpecialistAction; reviewed: string })

export type SpecialistOperation =
  | { kind: 'specialistView'; sessionId: string; locale: string }
  | { kind: 'specialistAnswer'; sessionId: string; locale: string; choice: SpecialistChoice }

export type SpecialistReason = 'sales' | 'scheduling' | 'billing'

export type SpecialistSuggestion = {
  id: string
  botId: string
  name: string
  reason: SpecialistReason
  excerpt: string
  consultationAvailable: boolean
}

export type SpecialistView = {
  suggestion?: SpecialistSuggestion
  origin?: { sessionId: string; name: string }
  destinationId?: string
}
