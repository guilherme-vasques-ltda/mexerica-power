export type GoalDraft = {
  title: string
  sessionId: string
  source: { kind: 'manual' } | { kind: 'overdue'; listId: string }
  target: number
  direction: 'at_most' | 'at_least'
  deadlineAt: string
  timeZone: string
  cadenceMinutes: 60 | 1440
}

export type GoalReading = { at: string; value: number | null; target: number; by?: string }
export type GoalRow = GoalDraft & {
  id: string
  status: 'active' | 'paused' | 'closed' | 'expired'
  remaining: number | null
  revision: number
  history: GoalReading[]
  lastGood: GoalReading | null
  nextCheckAt: string | null
  deadlineVerified?: boolean
  stagnant?: boolean
}
export type GoalCommand =
  | { action: 'check'; value?: number }
  | { action: 'change'; revision: number; status?: 'active' | 'paused' | 'closed'; target?: number }
  | { action: 'remove' }

export type GoalOperation =
  | { kind: 'goals' }
  | { kind: 'createGoal'; goal: GoalDraft }
  | { kind: 'commandGoal'; goalId: string; command: GoalCommand }

export function goalRequest(base: string, request: GoalOperation) {
  if (request.kind === 'goals') return { method: 'GET' as const, path: `${base}/goals` }
  const path = `${base}/goals`

  if (request.kind === 'createGoal') {
    if (!request.goal || JSON.stringify(request.goal).length > 2048) throw new Error('Invalid goal')

    return { method: 'POST' as const, path, body: request.goal }
  }
  if (
    typeof request.goalId !== 'string' ||
    !/^[a-f\d]{24}$/u.test(request.goalId) ||
    !request.command ||
    JSON.stringify(request.command).length > 256
  )
    throw new Error('Invalid goal command')

  return { method: 'POST' as const, path: `${path}/${request.goalId}`, body: request.command }
}
