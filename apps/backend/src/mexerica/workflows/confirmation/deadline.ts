import { config } from '@/config'
import { appendConversationMessages } from '@/lib/agent/db'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { systemSender } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'
import { findBerga } from '@/mexerica/berga/identity'
import { BRAND_NAME } from '@/mexerica/brand'
import { accountLanguage } from '@/mexerica/push-copy'

import { onlyOwnerReads } from '../repair/audience'
import { mayRunIn } from '../step-bot'
import { workflowRuns } from '../store'

import { deadlineCopy } from './deadline-copy'

import type { WorkflowRun } from '../store'

export type ConfirmationDeadlineNotice = { key: string; stageKey: string; at: Date }

const BATCH = 200
const RETRY_MS = 5 * 60_000

const messageId = ({ teamId }: WorkflowRun, { key }: ConfirmationDeadlineNotice) =>
  `workflow-confirmation-deadline:${teamId}:${key}`

async function privateDestination(place: { teamId: string; userId: string; sessionId: string }) {
  if (await onlyOwnerReads(place)) return place
  const berga = await findBerga(place)

  if (!berga || berga.archivedAt) return null
  const fallback = { ...place, sessionId: berga.sessionId }

  return (await onlyOwnerReads(fallback)) ? fallback : null
}

async function clearNotice(run: WorkflowRun, notice: ConfirmationDeadlineNotice) {
  const result = await workflowRuns().updateOne(
    { _id: run._id, teamId: run.teamId, 'confirmationDeadlineNotices.key': notice.key },
    { $pull: { confirmationDeadlineNotices: { key: notice.key } } },
  )

  return result.modifiedCount > 0
}

async function deliver(
  run: WorkflowRun,
  notice: ConfirmationDeadlineNotice,
  notify: typeof notifyNudge,
) {
  const { sessionId, createdBy: userId, stages } = run.definitionSnapshot
  const place = { teamId: run.teamId, userId, sessionId }
  const stage = stages.find((entry) => entry.key === notice.stageKey)

  if (!stage || !(await mayRunIn(run.projectId, place))) {
    await clearNotice(run, notice)

    return true
  }
  const body = deadlineCopy[await accountLanguage(userId)]
  const destination = await privateDestination(place)

  if (!destination) return false
  const written = await appendConversationMessages({
    ...destination,
    requireConversation: {
      teamId: destination.teamId,
      kind: { $ne: 'channel' },
      archivedAt: { $exists: false },
      external: { $exists: false },
      webhookId: { $exists: false },
      $or: [
        { avatar: { $exists: true } },
        { botTopicOf: { $exists: true } },
        { generalAccess: 'none', 'participantIds.0': { $exists: false } },
      ],
    },
    messages: [
      {
        id: messageId(run, notice),
        role: 'user',
        parts: [{ type: 'text', text: `${body}\n\n${stage.title}` }],
        metadata: systemSender('mexerica:workflow', BRAND_NAME),
      },
    ],
  })

  if (!written) return false
  if (await clearNotice(run, notice)) {
    await bumpConversationActivity(destination.sessionId, userId)
    notify([userId], {
      sessionId: destination.sessionId,
      teamId: run.teamId,
      kind: 'routine',
      title: BRAND_NAME,
      body,
    })
  }

  return true
}

/** Each notice is queued by the same version write that records the deadline. */
export async function deliverConfirmationDeadlines(now: Date, notify = notifyNudge): Promise<void> {
  if (!config.mexericaWorkflowConfirmations) return
  const runs = await workflowRuns()
    .find({ 'confirmationDeadlineNotices.at': { $lte: now } })
    .sort({ 'confirmationDeadlineNotices.at': 1 })
    .limit(BATCH)
    .toArray()

  for (const run of runs) {
    for (const notice of run.confirmationDeadlineNotices ?? []) {
      if (notice.at > now) continue
      try {
        if (await deliver(run, notice, notify)) continue
      } catch (error) {
        logError('mexerica.workflow.confirmation_notice_failed', error, {
          run_id: run._id.toHexString(),
        })
      }
      await workflowRuns().updateOne(
        {
          _id: run._id,
          teamId: run.teamId,
          confirmationDeadlineNotices: { $elemMatch: { key: notice.key, at: notice.at } },
        },
        { $set: { 'confirmationDeadlineNotices.$.at': new Date(now.getTime() + RETRY_MS) } },
      )
    }
  }
}
