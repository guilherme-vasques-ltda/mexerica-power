import { z } from 'zod'

import { AppError } from '@/lib/errors'

const revision = z.number().int().min(0)
const line = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^[^\n\r]+$/u)

export const changeSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('draft'),
    revision,
    goal: line,
    steps: z.array(line).min(1).max(20),
  }),
  z.strictObject({
    action: z.literal('submit'),
    revision,
    evidence: z.string().trim().min(1).max(1200),
  }),
  z.strictObject({
    action: z.literal('return'),
    revision,
    reason: line.optional(),
  }),
  z.strictObject({
    action: z.enum(['approve', 'pause', 'resume', 'accept', 'cancel']),
    revision,
  }),
])

type Stamp = { userId: string; at: Date }
type Evidence = Stamp & { text: string }
type Step = {
  title: string
  evidence?: Evidence
  lastReturn?: { evidence: Evidence; reason?: string }
  accepted?: Stamp
}

export type TaskPlan = {
  revision: number
  status: 'proposed' | 'active' | 'paused' | 'completed' | 'cancelled'
  goal: string
  steps: Step[]
  approved?: Stamp
}

export type Actor = { userId: string; owner: boolean; canSubmit: boolean }

export function conflict(): never {
  throw new AppError(409, 'task_plan_changed', 'Review the latest plan before continuing.')
}

function recordStep(plan: TaskPlan, change: z.infer<typeof changeSchema>, who: Stamp): TaskPlan {
  if (plan.status !== 'active') conflict()
  const steps = [...plan.steps]
  const index = steps.findIndex((step) => !step.accepted)
  const step = steps[index]

  if (!step) conflict()
  if (change.action === 'submit') {
    if (step.evidence) conflict()
    steps[index] = { ...step, evidence: { ...who, text: change.evidence } }
  } else {
    if (!step.evidence) conflict()
    if (change.action === 'return') {
      steps[index] = {
        title: step.title,
        lastReturn: {
          evidence: step.evidence,
          ...(change.reason && { reason: change.reason }),
        },
      }
    } else {
      steps[index] = { ...step, accepted: who }
    }
  }

  return { ...plan, steps, status: steps.every((s) => s.accepted) ? 'completed' : 'active' }
}

/** Only a person can change these records. Approval never starts a Bot or grants tool access. */
export function changePlan(
  previous: TaskPlan | undefined,
  actor: Actor,
  change: z.infer<typeof changeSchema>,
): TaskPlan {
  if (!actor.owner && !(change.action === 'submit' && actor.canSubmit))
    throw new AppError(403, 'task_plan_read_only', 'You cannot make this change to the plan.')
  if ((previous?.revision ?? 0) !== change.revision) conflict()
  const next = change.revision + 1

  if (change.action === 'draft') {
    if (previous && previous.status !== 'proposed') conflict()

    return {
      revision: next,
      status: 'proposed',
      goal: change.goal,
      steps: change.steps.map((title) => ({ title })),
    }
  }

  if (!previous || previous.status === 'cancelled' || previous.status === 'completed') conflict()
  const plan = { ...previous, revision: next }
  const who = { userId: actor.userId, at: new Date() }

  switch (change.action) {
    case 'cancel':
      return { ...plan, status: 'cancelled' }
    case 'approve':
      if (plan.status !== 'proposed') conflict()

      return { ...plan, status: 'active', approved: who }
    case 'pause':
      if (plan.status !== 'active') conflict()

      return { ...plan, status: 'paused' }
    case 'resume':
      if (plan.status !== 'paused') conflict()

      return { ...plan, status: 'active' }
    case 'accept':
    case 'return':
    case 'submit':
      return recordStep(plan, change, who)
  }
}

export function view(plan: TaskPlan | undefined, { owner, canSubmit }: Actor) {
  return {
    version: 1,
    supportsReturnReason: true,
    owner,
    canSubmit,
    plan: plan
      ? {
          revision: plan.revision,
          goal: plan.goal,
          status: plan.status,
          steps: plan.steps.map((step) => ({
            title: step.title,
            evidence: step.evidence?.text,
            lastReturn: step.lastReturn && {
              evidence: step.lastReturn.evidence.text,
              reason: step.lastReturn.reason,
            },
            accepted: Boolean(step.accepted),
          })),
        }
      : null,
  }
}
