// Workflows (MEP-1814): the one thing a turn held after a plugin read may still do for its workflow.
import { ObjectId } from 'mongodb'

import { STAGE_REPORT_TOOL } from './policy'
import { stepRoom } from './step-bot'
import { workflowRuns } from './store'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

// In-process only: this mark cannot come from a Bot's JSON tool arguments.
export const WITHHELD_SUMMARY = Symbol('withheld workflow summary')

/**
 * What a held turn may report: how the stage its own conversation is on now ended, and no text of
 * its own. What was read belongs to the Bot's owner, while a run is read by everyone who sees the
 * project, so the summary is left out. Only an automatic turn, as the one a stage wakes. The next
 * stage runs in the same conversation, still held. Null refuses, as for every other tool.
 */
export async function stageEndAfterRead(
  ctx: Pick<PreviewToolContext, 'teamId' | 'sessionId' | 'turnOrigin'>,
  name: string,
  { runId, effectKey, outcome }: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  if (name !== STAGE_REPORT_TOOL || ctx.turnOrigin !== 'trigger') return null
  if (typeof runId !== 'string' || typeof effectKey !== 'string' || !ObjectId.isValid(runId))
    return null
  const run = await workflowRuns()
    .findOne({
      _id: new ObjectId(runId),
      teamId: ctx.teamId,
      status: 'running',
      pendingEffectKey: effectKey,
    })
    .catch(() => null)

  if (!run || stepRoom(run).sessionId !== ctx.sessionId) return null

  return run.definitionSnapshot.stages[run.stageIndex]?.kind === 'agent_step'
    ? { runId, effectKey, outcome, summary: '', [WITHHELD_SUMMARY]: true }
    : null
}
