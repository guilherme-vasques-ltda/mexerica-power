export type PlanScope = { teamId: string; userId: string; sessionId: string }
export type PlanEdit =
  | { action: 'draft'; goal: string; steps: string[] }
  | { action: 'submit'; evidence: string }
  | { action: 'return'; reason?: string }
  | { action: 'approve' | 'pause' | 'resume' | 'accept' | 'cancel' }

export type PlanChange = PlanEdit & { revision: number }

const states = ['proposed', 'active', 'paused', 'completed', 'cancelled'] as const

export type TaskPlan = {
  status: (typeof states)[number]
  revision: number
  goal: string
  steps: {
    title: string
    accepted: boolean
    evidence?: string
    lastReturn?: { evidence: string; reason?: string }
  }[]
}

export type PlanView = {
  version: 1
  supportsReturnReason?: boolean
  owner: boolean
  canSubmit: boolean
  plan: TaskPlan | null
}

export type PlanArgs = [scope: PlanScope, change?: PlanChange]
export type PlanResponse = PlanView | 'unavailable' | 'retry' | null
export type PlanRequest = (...args: PlanArgs) => Promise<PlanResponse>

export function readPlan(value: unknown): PlanView | null {
  const view = value as PlanView | null

  if (
    view?.version !== 1 ||
    (view.supportsReturnReason !== undefined && typeof view.supportsReturnReason !== 'boolean') ||
    typeof view.owner !== 'boolean' ||
    typeof view.canSubmit !== 'boolean'
  )
    return null
  const p = view.plan as TaskPlan | null | undefined

  if (p === null) return view
  if (
    !p ||
    !states.includes(p.status) ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 1 ||
    typeof p.goal !== 'string' ||
    !Array.isArray(p.steps) ||
    !p.steps.length ||
    p.steps.length > 20 ||
    p.steps.some(
      (step: TaskPlan['steps'][number] | null) =>
        !step ||
        typeof step.title !== 'string' ||
        typeof step.accepted !== 'boolean' ||
        (step.evidence !== undefined && typeof step.evidence !== 'string') ||
        (step.lastReturn !== undefined &&
          (!step.lastReturn ||
            typeof step.lastReturn.evidence !== 'string' ||
            (step.lastReturn.reason !== undefined &&
              typeof step.lastReturn.reason !== 'string'))) ||
        (step.accepted && !step.evidence?.trim()),
    )
  )
    return null

  return view
}

/** Pasted steps are ordinary text. No message or tool request is assembled from them. */
export function draftSteps(text: string) {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
}
