import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { assertTriggerAccess } from '@/lib/agent/trigger-access'
import { findManagedTrigger, parseTriggerId } from '@/lib/agent/trigger-service/shared'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { AppError } from '@/lib/errors'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { liveReadsPort } from '../reads/reader'
import { mayReadTrialTask, trialEligible } from './access'
import { MAX_TRIAL_RUNS, trialFinished, trialReport } from './model'

import type { Context } from 'hono'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const start = z.object({ taskId: z.guid(), consent: z.literal(true) }).strict()
const remove = z.object({ id: z.guid() }).strict()
const denied = () => new AppError(403, 'trigger_access_denied', 'Only the owner can use this trial')
const changed = () =>
  new AppError(409, 'trigger_changed', 'The automation or its trial changed. Reload and try again.')

const ownedTrigger = async (c: Context<{ Variables: TeamAuthVariables }>, triggerId: string) => {
  if (agentCallerOf(c as never).agentCaller) throw denied()
  const actor = { userId: c.get('userId'), teamId: c.get('teamId') }
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')

  if (trigger.userId !== actor.userId || !trigger._id || !trigger.teamId) throw denied()

  return trigger
}

export function createSavingsTrialRoutes() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.get('/:triggerId/trial', async (c) => {
    const trigger = await ownedTrigger(c, c.req.param('triggerId'))
    const trial = trigger.savingsTrial
    const now = new Date()
    const eligible = trialEligible(trigger, now) && (await mayReadTrialTask(trigger))

    if (!trial) return c.json({ eligible, trial: null })
    const visible = eligible && trial.revision === (trigger.configRevision ?? 0)
    const state =
      visible && !trial.paused ? (trialFinished(trial, now) ? 'finished' : 'running') : 'stopped'

    return c.json({
      eligible,
      trial: {
        id: trial.id,
        state,
        maxRuns: MAX_TRIAL_RUNS,
        startedAt: trial.startedAt.toISOString(),
        ...(visible && !trial.paused
          ? {
              taskId: trial.taskId,
              ...trialReport(trial),
              runs: trial.runs.map(({ at, check, outcome }) => ({
                at: at.toISOString(),
                check,
                outcome,
              })),
            }
          : {}),
      },
    })
  })

  app.post('/:triggerId/trial', async (c) => {
    const trigger = await ownedTrigger(c, c.req.param('triggerId'))
    const input = start.safeParse(await c.req.json().catch(() => null))

    if (!input.success)
      throw new AppError(400, 'invalid_request', 'Choose one task and grant consent for the trial')
    const now = new Date()

    if (!trialEligible(trigger, now) || !(await mayReadTrialTask(trigger)))
      throw new AppError(
        409,
        'trigger_changed',
        'Use a private scheduled automation that only reports news.',
      )
    const status = await liveReadsPort.taskStatus(
      { userId: trigger.userId, teamId: trigger.teamId! },
      input.data.taskId,
    )

    if (status !== 'open')
      throw new AppError(409, 'savings_trial_task_closed', 'Choose a task that is still open')
    const revision = trigger.configRevision ?? 0
    const result = await agentTriggers().updateOne(
      {
        _id: trigger._id,
        enabled: true,
        ...triggerConfigRevisionFilter(revision),
        savingsTrial: { $exists: false },
      },
      {
        $set: {
          savingsTrial: {
            id: randomUUID(),
            revision,
            taskId: input.data.taskId,
            startedAt: now,
            runs: [],
          },
        },
      },
    )

    if (!result.matchedCount) throw changed()

    return c.json({ started: true }, 201)
  })

  app.delete('/:triggerId/trial', async (c) => {
    const trigger = await ownedTrigger(c, c.req.param('triggerId'))
    const input = remove.safeParse(await c.req.json().catch(() => null))

    if (!input.success) throw new AppError(400, 'invalid_request', 'Choose the current trial')
    const result = await agentTriggers().updateOne(
      { _id: trigger._id, 'savingsTrial.id': input.data.id },
      { $unset: { savingsTrial: true } },
    )

    if (!result.matchedCount) throw changed()

    return c.json({ removed: true })
  })

  return app
}
