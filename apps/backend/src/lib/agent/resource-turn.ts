// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'
import { anyAccountBlocked } from '@/mexerica/account-standing'
import { noteBergaResourceEvent } from '@/mexerica/berga/brief-signals'
import {
  claimResourceBatchEvents,
  formatFencedResourceBatch,
  isBotResourceBatch,
  recordResourceBatchReceipts,
} from '@/mexerica/bot-dispatch/resource-guard'
import { releaseMergeDeliveries } from '@/mexerica/task-completion/delivery'
import { settleFromMergedPull } from '@/mexerica/task-completion/merge'

import { questionChainStart } from '@/lib/agent/question-chain-start'
import { executeConversationTurn, startConversationTurn } from './conversation-turn'
import { relatedQuestionsNote } from './db/pending-decision'
import { systemSender } from './message-metadata'
import { authorizedResourceTurn } from './resource-webhook'
import { removeBinding } from './session-resources'

import type { ResourceTurn } from './resource-webhook'

type Authorized = NonNullable<Awaited<ReturnType<typeof authorizedResourceTurn>>>
type Event = Authorized & { data: ResourceTurn }

export async function executeResourceTurn(data: ResourceTurn, notify = notifyNudge) {
  await executeResourceBatch([data], notify)
}

/** The webhook stored the state and health. Recheck each binding and its access at delivery. */
export async function executeResourceBatch(
  batch: ResourceTurn[],
  notify = notifyNudge,
): Promise<boolean> {
  const owner = batch[0]

  if (!owner) return false
  const events: Event[] = []
  const checked = new Map<string, Authorized | null>()

  for (const data of batch) {
    if (data.sessionId !== owner.sessionId) throw new Error('Mixed resource sessions')
    const cacheKey = `${data.resourceId}:${data.actorUserId ?? ''}:${data.githubActorLogin ?? ''}:${data.githubSenderId ?? ''}:${data.botSessionId ?? ''}:${data.automated ? '1' : '0'}`

    if (!checked.has(cacheKey)) checked.set(cacheKey, await authorizedResourceTurn(data))
    const authorized = checked.get(cacheKey)

    if (authorized) events.push({ ...authorized, data })
  }
  const initial = events[0]

  if (!initial || (await anyAccountBlocked([initial.conversation.userId]))) return false
  const admitted = await claimResourceBatchEvents(initial.conversation, events)
  const first = admitted[0]

  if (!first) return false
  const { conversation, resource } = first
  const single = admitted.length === 1
  const botBatch = isBotResourceBatch(conversation, admitted)
  const summary = botBatch
    ? formatFencedResourceBatch(conversation, admitted)
    : admitted
        .map(
          ({ data, resource: link }) =>
            (single ? data.summary : link.url + ' — ' + data.summary) +
            relatedQuestionsNote(conversation, link.id, 'resource'),
        )
        .join('\n')

  // Mexerica: the owner's private brief groups this authorized change into one card per PR.
  await noteBergaResourceEvent(conversation, resource)
  try {
    const mergedAt = single && first.data.mergedAt
    const metadata = systemSender(
      'github',
      'GitHub',
      !botBatch && single ? resource.url : undefined,
    )

    metadata.startsQuestionChain = admitted.map(({ data }) =>
      questionChainStart(metadata, data.messageId),
    )
    const args: Parameters<typeof executeConversationTurn> = [
      {
        userId: conversation.userId,
        teamId: conversation.teamId!,
        targetSessionId: owner.sessionId,
        // Keep the id stable even if the first binding is no longer authorized on retry.
        messageId: owner.messageId,
        locale: conversation.metadata?.locale ?? 'en-US',
        ...(botBatch ? { deferRequeue: true as const } : {}),
      },
      conversation,
      summary,
      'agent.resource',
      metadata,
    ]
    const turn = mergedAt ? await startConversationTurn(...args) : null
    const finish = turn ? await turn.run : await executeConversationTurn(...args)

    await recordResourceBatchReceipts(conversation, admitted)

    if (mergedAt && turn?.status === 'started' && ['stop', 'end_turn'].includes(finish ?? '')) {
      await releaseMergeDeliveries([first.data])
      await settleFromMergedPull(
        conversation.sessionId,
        { key: resource.key, state: 'merged', mergedAt },
        first.data.deliveryId ?? '',
        new Date(),
        { before: conversation, messageId: owner.messageId },
      ).catch((error: unknown) => {
        logError('agent.task_completion.followup_failed', error)
      })
    }

    return true
  } catch (error) {
    if (!(error instanceof AppError && error.code === 'runtime_not_found')) throw error

    for (const entry of checked.values()) {
      if (entry) await unlinkGone(entry, error, notify)
    }

    return false
  }
}

async function unlinkGone(
  { conversation, resource }: Authorized,
  error: AppError,
  notify: typeof notifyNudge,
) {
  // Every later event would fail the same way, unseen: unlink it and tell the owner once.
  // The event itself stays in the conversation, marked undelivered.
  // Only the event that removed the link tells the owner: concurrent ones see nothing to remove.
  if (!(await removeBinding(conversation, resource.id))) return
  notify([conversation.userId], {
    kind: 'failed',
    sessionId: conversation.sessionId,
    teamId: conversation.teamId!,
    title: 'GitHub updates stopped',
    body: `${resource.title} no longer wakes this conversation. ${error.message} Then link it again.`,
  })
  logEvent('warn', 'agent.resource.unlinked_runtime_gone', {
    session_id: conversation.sessionId,
    resource_key: resource.key,
  })
}
