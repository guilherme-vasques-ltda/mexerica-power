// MEP-1783: the items of an automation, for its owner: what the latest run did, the list, and
// "Handle again". Mounted with the other routes of one Trigger.
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { parseTriggerId } from '@/lib/agent/trigger-service/shared'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'
import { jsonObjectBody, triggerActor } from '@/routes/agent-triggers/shared'

import { jobFailed } from './item'
import { runCounts, triggerItems } from './store'

import type { TriggerActorContext } from '@/lib/agent/trigger-access'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Hono } from 'hono'

const LISTED = 100

/** The items name the owner's private work: nobody else sees them, not even who reads the automation. */
async function ownTrigger(triggerId: string, actor: TriggerActorContext): Promise<string> {
  const trigger = await agentTriggers().findOne({ _id: parseTriggerId(triggerId) })

  if (
    !trigger ||
    trigger.userId !== actor.userId ||
    (actor.teamId !== undefined && trigger.teamId !== actor.teamId)
  )
    throw new AppError(404, 'not_found', 'Trigger not found')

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
      { sessionId: { $in: rows.flatMap(({ jobId }) => jobId ?? []) } },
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

export function registerTriggerItemJobRoutes(routes: Hono<{ Variables: AuthVariables }>) {
  routes.get('/:triggerId/items', async (c) => {
    const actor = await triggerActor(c, c.req.query('teamId'))

    return c.json(await listItems(await ownTrigger(c.req.param('triggerId'), actor)))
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
    const triggerId = await ownTrigger(c.req.param('triggerId'), actor)

    await askAgain(triggerId, c.req.param('itemId'), body.again)

    return c.json(await listItems(triggerId))
  })
}
