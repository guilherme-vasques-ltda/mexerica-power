// A quote is bound to a server-reserved job in the same commit as its first version.
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { isQuoteJob } from './quote-attempt'
import { triggerItems } from './store'

import type { TriggerItem } from './item'
import type { DeliverableVersionDoc } from '@/mexerica/projects/deliverables/history'
import type { ClientSession } from 'mongodb'

export type QuoteWriter = { teamId: string; userId: string; sessionId: string; turnKey: string }

export async function quoteReservation(writer: Omit<QuoteWriter, 'turnKey'>) {
  return triggerItems().findOne({
    jobId: writer.sessionId,
    teamId: writer.teamId,
    userId: writer.userId,
    state: { $in: ['opening', 'opened'] },
    'quote.project': { $exists: true },
    'quote.ended': { $exists: false },
    deleteAt: { $gt: new Date() },
  })
}

function sameAttempt(row: TriggerItem) {
  return {
    _id: row._id,
    teamId: row.teamId,
    userId: row.userId,
    jobId: row.jobId,
    'quote.serial': row.quote!.serial,
    'quote.requestId': row.quote!.requestId,
    'quote.ended': { $exists: false },
    state: { $in: ['opening', 'opened'] as const },
  }
}

export async function reserveQuoteVersion(
  writer: QuoteWriter,
  projectId: string,
  session: ClientSession,
) {
  const row = await triggerItems().findOne(
    {
      jobId: writer.sessionId,
      teamId: writer.teamId,
      userId: writer.userId,
      state: { $in: ['opening', 'opened'] },
      'quote.project.projectId': projectId,
      'quote.ended': { $exists: false },
      deleteAt: { $gt: new Date() },
    },
    { session },
  )

  if (!row?.quote) return null
  const job = await agentConversations().findOne(
    {
      sessionId: writer.sessionId,
      userId: writer.userId,
      teamId: writer.teamId,
      'claudeCodePreviewContext.activeTurnKey': writer.turnKey,
      'claudeCodePreviewContext.activeTurnHuman': { $ne: true },
    },
    { session },
  )

  if (!job || !isQuoteJob(row, job)) return null
  if (!row.quote.version && !row.quote.ambiguous) return row
  // A second candidate asks for a second budget. Preserve the evidence for review
  // and refuse the second save in the same transaction.
  await triggerItems().updateOne(
    sameAttempt(row),
    { $set: { 'quote.ambiguous': true } },
    { session },
  )

  return null
}

export async function bindQuoteVersion(
  row: TriggerItem,
  version: DeliverableVersionDoc,
  session: ClientSession,
) {
  const { author } = version

  if (
    author.by !== 'bot' ||
    row.userId !== author.userId ||
    row.jobId !== author.sessionId ||
    row.quote?.project?.botId !== author.botId ||
    row.teamId !== version.teamId ||
    row.quote?.project?.projectId !== version.projectId ||
    version.revision !== 1 ||
    version.kind !== 'file' ||
    version.link !== null
  )
    throw new Error('Quote version origin could not be verified')

  const { matchedCount } = await triggerItems().updateOne(
    { ...sameAttempt(row), 'quote.version': { $exists: false } },
    {
      $set: {
        'quote.version': {
          versionId: version._id,
          deliverableId: version.deliverableId,
          revision: version.revision,
        },
      },
    },
    { session },
  )

  if (!matchedCount) throw new Error('Quote attempt changed while saving')
}

export async function noteUnconfirmedWrite(row: TriggerItem) {
  await triggerItems()
    .updateOne(
      { ...sameAttempt(row), 'quote.version': { $exists: false } },
      { $set: { 'quote.writeUnconfirmed': true } },
    )
    .catch((error: unknown) => {
      logError('mexerica.item_jobs.quote_write_unconfirmed_failed', error, {
        session_id: row.jobId,
      })
    })
}

/** Start/retry counters belong to jobs. The proof that a delegated turn finished belongs here. */
export async function noteQuoteEnd(
  scope: { targetSessionId: string; userId: string; teamId: string },
  messageIds: readonly string[],
  ended: 'completed' | 'uncertain',
) {
  if (!messageIds.includes(`delegation-${scope.targetSessionId}`)) return
  try {
    const row = await triggerItems().findOne(
      {
        jobId: scope.targetSessionId,
        userId: scope.userId,
        teamId: scope.teamId,
        'quote.jobId': scope.targetSessionId,
      },
      { projection: { _id: 1, quote: 1 } },
    )

    if (!row?.quote || row.quote.ended === 'completed') return
    const { pluginTurnRead } = await import('@/mexerica/plugins/turn-guard')
    const retained =
      ended === 'completed' && (await pluginTurnRead(scope.targetSessionId).catch(() => true))

    await triggerItems().updateOne(
      {
        _id: row._id,
        jobId: scope.targetSessionId,
        userId: scope.userId,
        teamId: scope.teamId,
        'quote.jobId': scope.targetSessionId,
        'quote.ended': { $ne: 'completed' },
      },
      { $set: { 'quote.ended': retained ? 'uncertain' : ended } },
    )
  } catch (error) {
    logError('mexerica.item_jobs.quote_end_failed', error, { session_id: scope.targetSessionId })
  }
}
