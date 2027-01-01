export type Choice = {
  decision: string
  reason?: string
  responsible?: string
  due?: string
  reconsider?: string
  execution?: string
  expected?: string
}
export type Condition = { kind: 'task'; sessionId: string } | { kind: 'date'; at: string }
type Target = { projectId: string; revision: number } | { sessionId: string }
export type Change =
  | { action: 'record'; choice: Choice; confirmed: true }
  | { action: 'clear'; confirmed: true }
  | {
      action: 'publish'
      projectId: string
      revision: number
      text: string
      noteVersion?: number
      confirmed: true
    }
  | { action: 'watch'; minutes: number; condition: Condition; until: string; confirmed: true }
  | { action: 'dismiss' }
  | {
      action: 'learn'
      target: Target
      observed: string
      factors?: string
      words: string
      meaning: string
      confirmed: true
    }
export type Journal = {
  version: number
  sequence: number
  history: (Choice & { version: number; recordedAt: string; recommendation?: string })[]
  tasks: { id: string; title: string; date: string; eligible: boolean }[]
  minutes: number | null
  projects: { id: string; name: string; revision: number }[]
  publication?: {
    projectId: string
    text: string
    version: number
    decisionAt: string
    managedByProject?: boolean
  } | null
  watch?: {
    condition?: Condition
    until: string
    minutes: number
    state: 'ready' | 'paused' | 'expired' | 'unavailable' | 'waiting'
  }
  memoryAllowed: boolean
  lesson?: { words: string; meaning: string; evidence?: string }
}

export type JournalAction =
  | { action: 'journal'; id: string }
  | { action: 'changeJournal'; id: string; version: number; sequence: number; change: Change }
