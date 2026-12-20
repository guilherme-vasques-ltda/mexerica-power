// Workflows (MEP-1389): the conditional update shared by every run transition.
import type { RunState } from './machine'
import type { WorkflowRun } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'
import type { UpdateFilter } from 'mongodb'

export function transitionUpdate(
  state: RunState,
  now: Date,
  extra: { tokens?: number; lastOutput?: string; lastVerdict?: LoopVerdictRecord } = {},
): UpdateFilter<WorkflowRun> {
  const set: Record<string, unknown> = {
    status: state.status,
    stageIndex: state.stageIndex,
    attempt: state.attempt,
    stageStartedAt: state.stageStartedAt,
    idempotencyKey: state.idempotencyKey,
    completedEffects: state.completedEffects,
    history: state.history,
    updatedAt: now,
    ...(state.stageDeadlineAt === null ? {} : { stageDeadlineAt: state.stageDeadlineAt }),
    ...(state.reason === null ? {} : { reason: state.reason }),
    ...(state.endedAt === null ? {} : { endedAt: state.endedAt }),
    ...(state.expireAt === null ? {} : { expireAt: state.expireAt }),
    ...(state.pendingEffectKey === null ? {} : { pendingEffectKey: state.pendingEffectKey }),
    ...(state.notBefore === null ? {} : { notBefore: state.notBefore }),
    ...(extra.tokens === undefined ? {} : { tokens: extra.tokens }),
    ...(extra.lastOutput === undefined ? {} : { lastOutput: extra.lastOutput }),
    ...(extra.lastVerdict === undefined ? {} : { lastVerdict: extra.lastVerdict }),
  }
  const unset: Record<string, ''> = {}

  if (state.stageDeadlineAt === null) unset.stageDeadlineAt = ''
  if (state.reason === null) unset.reason = ''
  if (state.endedAt === null) unset.endedAt = ''
  if (state.expireAt === null) unset.expireAt = ''
  if (state.pendingEffectKey === null) unset.pendingEffectKey = ''
  if (state.notBefore === null) unset.notBefore = ''
  if (state.endedAt !== null) unset.openSlot = ''

  return { $set: set, $unset: unset, $inc: { version: 1 } }
}
