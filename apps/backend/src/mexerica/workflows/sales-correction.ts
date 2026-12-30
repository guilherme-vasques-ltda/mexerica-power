import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { libraryStages } from './library'
import { getWorkflow, getWorkflowRun } from './management'
import { visibleReceipts } from './proof'
import { mayReviewCorrection } from './review-correction'
import { rehearseSales, salesInput } from './sales-input'
import { mayRunIn } from './step-bot'
import { workflows } from './store'

import type { WorkflowDefinition } from './policy'
import type { WorkflowRun } from './store'

const revision = z.number().int().positive()
const command = z.union([
  z
    .object({
      action: z.enum(['rehearse', 'apply']),
      revision,
      runId: z.string().regex(/^[a-f0-9]{24}$/u),
    })
    .strict(),
  z.object({ action: z.literal('restore'), revision }).strict(),
])

export const correctionBody = zv('json', command)

export function compatibleRecovery(run: WorkflowRun, stageKey: string) {
  const first = run.definitionSnapshot.stages[0]

  if (
    first?.kind !== 'agent_step' ||
    first.key !== stageKey ||
    run.stepBots?.length ||
    !libraryStages(run.definitionSnapshot.stages)
  )
    return false
  const clean = salesInput(run.input)

  return clean !== null && clean !== run.input
}

export function correctionView(definition: WorkflowDefinition, userId?: string) {
  const active = definition.salesCorrection

  if (active)
    return { correction: { state: 'applied', by: active.by, at: active.at.toISOString() } }

  return definition.createdBy === userId && config.mexericaWorkflowCorrections
    ? { correction: { state: 'available' } }
    : {}
}

function stale(): never {
  throw new AppError(409, 'conflict', 'Review the latest workflow and its completed step')
}

/** A single reversible input rule. No stage, permission, run, or input is rewritten. */
export async function correctSales(
  teamId: string,
  projectId: string,
  workflowId: string,
  userId: string,
  body: z.infer<typeof command>,
  now: Date,
) {
  const current = await getWorkflow(teamId, projectId, workflowId)

  if (current.createdBy !== userId)
    throw new AppError(403, 'forbidden', 'Only the workflow creator can review a correction')
  if (current.revision !== body.revision) stale()
  const scope = { _id: current._id, teamId, projectId, createdBy: userId, revision: body.revision }

  if (body.action === 'restore') {
    if (!current.salesCorrection) stale()
    const restored = await workflows().findOneAndUpdate(
      { ...scope, salesCorrection: { $exists: true } },
      { $unset: { salesCorrection: '' }, $set: { updatedAt: now }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    )

    if (!restored) stale()

    return { revision: restored.revision }
  }
  if (!config.mexericaWorkflowCorrections || current.salesCorrection) stale()
  const run = await getWorkflowRun(teamId, body.runId)
  const first = current.stages[0]

  if (
    !first ||
    run.projectId !== projectId ||
    !run.workflowId.equals(current._id) ||
    run.workflowRevision !== current.revision ||
    !compatibleRecovery(run, first.key) ||
    !visibleReceipts(run).some(
      (row) =>
        row.stageKey === first.key &&
        row.status === 'recorded' &&
        row.completion === undefined &&
        row.attempt !== undefined &&
        row.round !== undefined &&
        mayReviewCorrection(run, { userId, canDecide: true }, first.key, row.at),
    )
  )
    stale()
  const preview = rehearseSales()

  if (!(await mayRunIn(projectId, { teamId, userId, sessionId: current.sessionId })))
    throw new AppError(403, 'forbidden', 'Workflow access changed')
  if (body.action === 'rehearse') return preview

  const saved = await workflows().findOneAndUpdate(
    { ...scope, salesCorrection: { $exists: false } },
    {
      $set: { salesCorrection: { by: userId, at: now }, reviewedDraft: true, updatedAt: now },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) stale()

  return { revision: saved.revision }
}
