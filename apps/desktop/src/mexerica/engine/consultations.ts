export type Scope = { teamId: string; userId: string }
export type Turn = { sessionId: string; turnId: string }
export type Consultation = Turn & {
  status: 'running' | 'completed' | 'stopped' | 'failed'
  startedAt: string
  finishedAt?: string
  reserved: number
  confirmed: number
  result?: string
}
export type Consultations = { items: Consultation[]; eligible: Turn[] }
export type Change = Turn & ({ kind: 'start'; excerpt: string; consent: true } | { kind: 'stop' })

export const turnKey = ({ sessionId, turnId }: Turn) => JSON.stringify([sessionId, turnId])
export const bytes = (text: string) => new TextEncoder().encode(text).length
export const excerptLimit = 2048
