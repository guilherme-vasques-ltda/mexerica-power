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
import { openQuote, quoteStates, quoteUnavailable } from './quote-read'
import { runCounts, triggerItems } from './store'

import type { ItemScope } from './quote-read'
import type { TriggerItem } from './item'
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
): Promise<ItemScope> {
  const trigger = await agentTriggers().findOne({ _id: parseTriggerId(triggerId) })

  if (
    !trigger ||
    trigger.userId !== actor.userId ||
    trigger.teamId !== actor.teamId ||
    (trigger.targetSessionId && isHiddenSession(trigger.targetSessionId))
  )
    throw new AppError(404, 'not_found', 'Trigger not found')
  await assertTriggerAccess(trigger, actor, level)

  return {
    triggerId: trigger._id.toHexString(),
    userId: actor.userId,
    teamId: actor.teamId,
    sessionId: trigger.targetSessionId,
  }
}

const within = (scope: ItemScope) => ({
  triggerId: scope.triggerId,
  userId: scope.userId,
  teamId: scope.teamId ?? { $exists: false },
  sessionId: scope.sessionId ?? { $exists: false },
  deleteAt: { $gt: new Date() },
})

async function jobsOf(rows: readonly TriggerItem[], scope: ItemScope) {
  const ids = rows.flatMap(({ jobId }) => jobId ?? [])

  if (!ids.length || !scope.sessionId) return new Map()
  const jobs = await agentConversations()
    .find(
      {
        sessionId: { $in: ids },
        userId: scope.userId,
        teamId: scope.teamId,
        parentSessionId: scope.sessionId,
        ...withoutHiddenSessions(),
      },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          teamId: 1,
          parentSessionId: 1,
          title: 1,
          archivedAt: 1,
          'taskReport.status': 1,
          'taskReport.id': 1,
          delegation: 1,
          projectBotId: 1,
          mexericaProjectId: 1,
          'claudeCodePreviewContext.activeTurnKey': 1,
          'claudeCodePreviewContext.handedOffTurnKey': 1,
        },
      },
    )
    .toArray()

  return new Map(jobs.map((job) => [job.sessionId, job]))
}

export async function itemQuote(scope: ItemScope, itemId: string, expected?: string) {
  if (!expected) throw quoteUnavailable()
  try {
    const row = await triggerItems().findOne({ ...within(scope), _id: itemId })

    if (!row?.jobId) throw quoteUnavailable()
    const jobs = await jobsOf([row], scope)
    const quote = await openQuote(row, jobs.get(row.jobId), expected)
    const still = await triggerItems().findOne(
      {
        ...within(scope),
        _id: itemId,
        jobId: row.jobId,
        'quote.version.versionId': expected,
        'quote.ambiguous': { $exists: false },
      },
      { projection: { _id: 1 } },
    )

    if (!still) throw quoteUnavailable()

    return quote
  } catch {
    throw quoteUnavailable()
  }
}

export async function listItems(scope: ItemScope) {
  const filter = within(scope)
  const rows = await triggerItems()
    .find(filter)
    .sort({ seenAt: -1, key: 1 })
    .limit(LISTED)
    .toArray()
  const jobOf = await jobsOf(rows, scope)
  const quotes = await quoteStates(rows, jobOf, scope)
  const [latest] = await triggerItems().find(filter).sort({ 'run.at': -1 }).limit(1).toArray()

  return {
    total: await triggerItems().countDocuments(filter),
    ...(latest
      ? {
          lastRun: {
            at: latest.run.at,
            ...(await runCounts(scope.triggerId, latest.run.id, filter)),
          },
        }
      : {}),
    items: rows.map((row) => {
      const job = row.jobId ? jobOf.get(row.jobId) : undefined
      const quote = quotes.get(row._id)
      const jobPhase = !job
        ? undefined
        : job.claudeCodePreviewContext?.activeTurnKey
          ? ('working' as const)
          : job.taskReport?.status === 'done' || (quote && row.quote?.ended === 'completed')
            ? ('completed' as const)
            : undefined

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
        ...(quote ? { quote } : {}),
        ...(jobPhase ? { jobPhase } : {}),
      }
    }),
  }
}

/** The next run that finds the item opens a new job for it. False takes the request back. */
export async function askAgain(scope: ItemScope, itemId: string, again: boolean): Promise<void> {
  const { matchedCount } = await triggerItems().updateOne(
    { ...within(scope), _id: itemId, state: { $in: ['opened', 'failed'] } },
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

    c.header('Cache-Control', 'private, no-store')

    return c.json(await listItems(await ownTrigger(c.req.param('triggerId'), actor, 'read')))
  })

  routes.get('/:triggerId/items/:itemId/quote', async (c) => {
    const actor = await triggerActor(c, c.req.query('teamId'))

    if (isAgentCaller(actor)) throw quoteUnavailable()
    const scope = await ownTrigger(c.req.param('triggerId'), actor, 'read')

    c.header('Cache-Control', 'private, no-store')

    return c.json(await itemQuote(scope, c.req.param('itemId'), c.req.query('versionId')))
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
    const scope = await ownTrigger(c.req.param('triggerId'), actor, 'manage')

    await askAgain(scope, c.req.param('itemId'), body.again)

    return c.json(await listItems(scope))
  })
}
