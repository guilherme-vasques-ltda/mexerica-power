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
import { githubResourceMessageId } from '@/mexerica/bot-dispatch/resource-batch-guard'
import { confirmedPullCi } from '@/mexerica/github/review-blockers'
import { releaseMergeDeliveries } from '@/mexerica/task-completion/delivery'
import { settleFromMergedPull } from '@/mexerica/task-completion/merge'

import { executeConversationTurn, startConversationTurn } from './conversation-turn'
import { relatedQuestionsNote } from './db/pending-decision'
import { CI_SUMMARY_PREFIX, readPull } from './github-pull-health'
import { systemSender } from './message-metadata'
import { authorizedResourceTurn } from './resource-webhook'
import { removeBinding } from './session-resources'

import type { ResourceTurn } from './resource-webhook'

type Authorized = NonNullable<Awaited<ReturnType<typeof authorizedResourceTurn>>>
type Event = Authorized & { data: ResourceTurn }

async function currentCiIdOf(resource: Authorized['resource'], sha: string) {
  const { integrationId, repository, number } = resource

  if (!repository || !number) return undefined
  // A rerun can start before a webhook has recorded it, even on the same SHA.
  const read = await readPull(Number(integrationId), repository, number, undefined, sha).catch(
    () => null,
  )

  return read?.ci?.id
}

async function currentResourceEvents(events: Event[]) {
  const current = new Map<string, ReturnType<typeof currentCiIdOf>>()
  const confirmed: Event[] = []

  for (const entry of events) {
    const { resource, data } = entry

    if (!data.ciSha && !data.summary.startsWith(CI_SUMMARY_PREFIX)) {
      confirmed.push(entry)
      continue
    }
    const id = confirmedPullCi(resource.pullReview, data.ciSha)

    if (
      !id ||
      !data.ciSha ||
      resource.state !== 'open' ||
      data.messageId !== githubResourceMessageId(data.sessionId, resource.id, '', id)
    )
      continue
    let reading = current.get(resource.id)

    if (!reading) {
      reading = currentCiIdOf(resource, data.ciSha)
      current.set(resource.id, reading)
    }
    if ((await reading) === id) confirmed.push(entry)
  }

  return confirmed
}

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

    if (!authorized) continue
    events.push({ ...authorized, data })
  }
  const initial = events[0]

  if (!initial || (await anyAccountBlocked([initial.conversation.userId]))) return false
  const admitted = await currentResourceEvents(
    await claimResourceBatchEvents(initial.conversation, events),
  )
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
      systemSender('github', 'GitHub', !botBatch && single ? resource.url : undefined),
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
