// MEP-1783: the items of an automation, for its owner: what the latest run did, the list, and
// "Handle again". Mounted with the other routes of one Trigger.
import { agentConversations } from '@/lib/agent/db/shared'
import { assertTriggerAccess } from '@/lib/agent/trigger-access'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { parseTriggerId } from '@/lib/agent/trigger-service/shared'
import { AppError } from '@/lib/errors'
import { isHiddenSession, withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import { jobFailed } from './item'
import { runCounts, triggerItems } from './store'

import type { TriggerAccessLevel, TriggerActorContext } from '@/lib/agent/trigger-access'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, Hono } from 'hono'

const LISTED = 100

/**
 * What the automation itself asks of its reader, and more: the items name the owner's private work,
 * so nobody else sees them, not even who reads the automation.
 */
export async function ownTrigger(
  triggerId: string,
  actor: TriggerActorContext,
  level: TriggerAccessLevel,
): Promise<string> {
  const trigger = await agentTriggers().findOne({ _id: parseTriggerId(triggerId) })

  if (
    !trigger ||
    trigger.userId !== actor.userId ||
    (trigger.targetSessionId && isHiddenSession(trigger.targetSessionId))
  )
    throw new AppError(404, 'not_found', 'Trigger not found')
  await assertTriggerAccess(trigger, actor, level)

  return trigger._id.toHexString()
}

export async function listItems(triggerId: string) {
  const rows = await triggerItems()
    .find({ triggerId })
    .sort({ seenAt: -1, key: 1 })
    .limit(LISTED)
    .toArray()
  const jobs = await agentConversations()
    .find(
      {
        sessionId: { $in: rows.flatMap(({ jobId }) => jobId ?? []) },
        ...withoutHiddenSessions(),
      },
      { projection: { sessionId: 1, title: 1, taskReport: 1 } },
    )
    .toArray()
  const jobOf = new Map(jobs.map((job) => [job.sessionId, job]))
  const [latest] = await triggerItems()
    .find({ triggerId })
    .sort({ 'run.at': -1 })
    .limit(1)
    .toArray()

  return {
    total: await triggerItems().countDocuments({ triggerId }),
    ...(latest
      ? { lastRun: { at: latest.run.at, ...(await runCounts(triggerId, latest.run.id)) } }
      : {}),
    items: rows.map((row) => {
      const job = row.jobId ? jobOf.get(row.jobId) : undefined

      return {
        id: row._id,
        key: row.key,
        status: row.redo
          ? ('again' as const)
          : row.state === 'waiting'
            ? ('waiting' as const)
            : jobFailed(row, job?.taskReport?.status)
              ? ('failed' as const)
              : ('handled' as const),
        ...(row.handledAt ? { handledAt: row.handledAt } : {}),
        ...(job ? { job: { sessionId: job.sessionId, title: job.title } } : {}),
      }
    }),
  }
}

/** The next run that finds the item opens a new job for it. False takes the request back. */
export async function askAgain(triggerId: string, itemId: string, again: boolean): Promise<void> {
  const { matchedCount } = await triggerItems().updateOne(
    { _id: itemId, triggerId, state: { $in: ['opened', 'failed'] } },
    again ? { $set: { redo: true } } : { $unset: { redo: '' } },
  )

  if (!matchedCount)
    throw new AppError(409, 'item_not_handled', 'This item is not one that was already handled')
}

type Env = { Variables: AuthVariables }

/** How the routes of one Trigger tell who is asking and read a body. */
type Shared = {
  triggerActor: (c: Context<Env>, teamCandidate: unknown) => Promise<TriggerActorContext>
  jsonObjectBody: (c: Context<Env>) => Promise<Record<string, unknown>>
}

export function registerTriggerItemJobRoutes(
  routes: Hono<Env>,
  { triggerActor, jsonObjectBody }: Shared,
) {
  routes.get('/:triggerId/items', async (c) => {
    const actor = await triggerActor(c, c.req.query('teamId'))

    return c.json(await listItems(await ownTrigger(c.req.param('triggerId'), actor, 'read')))
  })

  routes.patch('/:triggerId/items/:itemId', async (c) => {
    const body = await jsonObjectBody(c)
    const actor = await triggerActor(c, body.teamId ?? c.req.query('teamId'))

    if (isAgentCaller(actor))
      throw new AppError(
        403,
        'item_needs_owner',
        'Only the owner can ask for an item to be handled again, in the app.',
      )
    if (typeof body.again !== 'boolean')
      throw new AppError(400, 'invalid_request', 'again must be true or false')
    const triggerId = await ownTrigger(c.req.param('triggerId'), actor, 'manage')

    await askAgain(triggerId, c.req.param('itemId'), body.again)

    return c.json(await listItems(triggerId))
  })
}
