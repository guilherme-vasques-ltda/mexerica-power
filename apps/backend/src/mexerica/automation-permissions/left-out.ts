// Automation permissions (MEP-1790): the steps a run left out because nobody could allow them. Kept a
// month, with no command, address or file content: only a folder or a site its owner could allow.
import { db } from '@/lib/db'

import type { AutomationAction, PermissionKind } from './rule'
import type { PermissionScope } from './store'
import type { ObjectId } from 'mongodb'

/** With a `target` its owner may allow it; with none, it needs them each time. */
export type LeftOutStep = {
  kind?: PermissionKind
  target?: string
  unanswered?: true
  /** It was for another channel, which Full Access lets it use. */
  otherChannel?: 'post' | 'use'
  /** A command or a file, which Full Access lets it run or change. */
  ownWork?: 'command' | 'file'
}

export type LeftOutRun = PermissionScope & { _id: ObjectId; at: Date; steps: LeftOutStep[] }

const KEPT_DAYS = 30
const STEPS_KEPT = 10
const RUNS_SHOWN = 5

export const leftOutRuns = () => db().collection<LeftOutRun>('mexerica_automation_left_out')

export async function setupLeftOutIndexes(): Promise<void> {
  await leftOutRuns().createIndex({ triggerId: 1, at: -1 }, { name: 'automation_left_out_latest' })
  await leftOutRuns().createIndex({ teamId: 1 }, { name: 'automation_left_out_team' })
  await leftOutRuns().createIndex({ userId: 1 }, { name: 'automation_left_out_user' })
  await leftOutRuns().createIndex(
    { at: 1 },
    { name: 'automation_left_out_expiry', expireAfterSeconds: KEPT_DAYS * 86_400 },
  )
}

/** One more step of this run; the same step tried again is still one. */
export async function recordLeftOut(
  { triggerId, teamId, userId }: PermissionScope,
  run: { id: ObjectId; at: Date },
  step: LeftOutStep,
): Promise<void> {
  await leftOutRuns().updateOne(
    { _id: run.id },
    { $setOnInsert: { triggerId, teamId, userId, at: run.at, steps: [] } },
    { upsert: true },
  )
  await leftOutRuns().updateOne(
    { _id: run.id, [`steps.${String(STEPS_KEPT - 1)}`]: { $exists: false } },
    { $addToSet: { steps: step } },
  )
}

/** The latest runs that left something out, and which of it is allowed by now. */
export async function presentLeftOut(
  { triggerId, teamId, userId }: PermissionScope,
  allowed: AutomationAction[],
) {
  const runs = await leftOutRuns()
    .find({ triggerId, teamId, userId, 'steps.0': { $exists: true } })
    .sort({ at: -1 })
    .limit(RUNS_SHOWN)
    .toArray()

  return runs.map(({ _id, at, steps }) => ({
    id: _id.toHexString(),
    at: at.toISOString(),
    steps: steps.map((step) => ({
      ...step,
      allowed: allowed.some(({ kind, target }) => kind === step.kind && target === step.target),
    })),
  }))
}
