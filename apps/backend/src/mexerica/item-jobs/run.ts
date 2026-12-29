// MEP-1783: which running turn is a run of an automation that opens one job per item. It is written
// by the server when the turn starts, from the messages it delivers, so an agent cannot claim it.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'
import { logError } from '@/lib/observability'

import { MAX_JOBS_PER_RUN } from './item'
import { itemJobsBlock } from './prompt'
import { runCounts } from './store'

/** `runId` is the fire's message, one per fire however often it is delivered. */
export type ItemRun = {
  triggerId: string
  name: string
  runId: string
  at: Date
  opened: number
  requireQuote?: true
}

type Turn = { sessionId: string; teamId: string; turnKey: string }

const active = ({ sessionId, teamId, turnKey }: Turn) => ({
  sessionId,
  teamId,
  'claudeCodePreviewContext.activeTurnKey': turnKey,
})

async function runsOf(
  delivered: readonly { id: string; metadata?: unknown }[],
  { sessionId, teamId }: Turn,
) {
  const fires = new Map<string, string>()

  for (const { id, metadata } of delivered) {
    const parsed = parseMessageMetadata(metadata)
    const triggerId = parsed && triggerIdOf({ source: parsed.source, metadata: parsed })

    if (triggerId && !fires.has(triggerId)) fires.set(triggerId, id)
  }
  if (!fires.size) return []
  const rows = await agentTriggers()
    .find(
      {
        _id: { $in: [...fires.keys()].map((id) => new ObjectId(id)) },
        targetSessionId: sessionId,
        teamId,
        itemJobs: true,
      },
      { projection: { name: 1, requireQuote: 1 } },
    )
    .toArray()

  return Promise.all(
    rows.map(async ({ _id, name, requireQuote }): Promise<ItemRun> => {
      const triggerId = _id.toHexString()
      const runId = fires.get(triggerId)!
      const counts = await runCounts(triggerId, runId)

      return {
        triggerId,
        name,
        runId,
        at: new Date(),
        opened: counts.new + counts.redone,
        ...(requireQuote ? { requireQuote: true } : {}),
      }
    }),
  )
}

/** The turn's lead, with how to handle items when an automation it runs opens a job for each. */
export async function withItemJobs(
  lead: string | undefined,
  turn: Turn,
  origin: string,
  delivered: readonly { id: string; metadata?: unknown }[],
): Promise<string | undefined> {
  if (origin !== 'trigger') return lead
  try {
    const runs = await runsOf(delivered, turn)

    if (!runs.length) return lead
    const { matchedCount } = await agentConversations().updateOne(active(turn), {
      $set: { 'claudeCodePreviewContext.itemRuns': runs },
    })

    return matchedCount ? [itemJobsBlock(runs), lead].filter(Boolean).join('\n\n') : lead
  } catch (error) {
    logError('mexerica.item_jobs.open_failed', error, { session_id: turn.sessionId })

    return lead
  }
}

export async function activeItemRuns(turn: Turn): Promise<ItemRun[]> {
  const conversation = await agentConversations().findOne(active(turn), {
    projection: { claudeCodePreviewContext: 1 },
  })

  return conversation?.claudeCodePreviewContext?.itemRuns ?? []
}

/** One of the run's places for a job, or false when it has opened all it may. */
export async function takePlace(turn: Turn, runId: string): Promise<boolean> {
  const { modifiedCount } = await agentConversations().updateOne(
    {
      ...active(turn),
      'claudeCodePreviewContext.itemRuns': {
        $elemMatch: { runId, opened: { $lt: MAX_JOBS_PER_RUN } },
      },
    },
    { $inc: { 'claudeCodePreviewContext.itemRuns.$.opened': 1 } },
  )

  return modifiedCount > 0
}

export async function givePlaceBack(turn: Turn, runId: string): Promise<void> {
  await agentConversations().updateOne(
    { ...active(turn), 'claudeCodePreviewContext.itemRuns.runId': runId },
    { $inc: { 'claudeCodePreviewContext.itemRuns.$.opened': -1 } },
  )
}
