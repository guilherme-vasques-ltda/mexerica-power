import { config } from '@/config'
import { appendConversationMessages } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { systemSender } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'
import { findBerga } from '@/mexerica/berga/identity'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { privateTopicRoom, relayRoom } from '@/mexerica/bot-topics/relay-authorization'
import { BRAND_NAME } from '@/mexerica/brand'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { accountLanguage } from '@/mexerica/push-copy'

import { onlyOwnerReads } from '../repair/audience'
import { authorizedRunRoom } from '../step-bot'
import { workflowRuns } from '../store'

import { deadlineCopy } from './deadline-copy'
import {
  CONFIRMATION_DEADLINE_ID_PREFIX,
  CONFIRMATION_DEADLINE_SENDER,
  CONFIRMATION_REASON,
} from './model'

import type { WorkflowRun } from '../store'
import type { AgentConversation } from '@/lib/agent/db'
import type { Filter } from 'mongodb'

export type ConfirmationDeadlineNotice = { key: string; stageKey: string; at: Date }

const BATCH = 200
const RETRY_MS = 5 * 60_000

class SupersededDeadlineNotice extends Error {}

const messageId = ({ teamId }: WorkflowRun, { key }: ConfirmationDeadlineNotice) =>
  `${CONFIRMATION_DEADLINE_ID_PREFIX}${teamId}:${key}`

type Destination = {
  sessionId: string
  requireConversation: Filter<AgentConversation>
  senderId?: 'nuphos:chat'
}

const privateConversation = {
  kind: { $ne: 'channel' },
  archivedAt: { $exists: false },
  external: { $exists: false },
  webhookId: { $exists: false },
  avatar: { $not: { $type: 'string' } },
  $or: [
    { botTopicOf: { $exists: true } },
    { generalAccess: 'none', 'participantIds.0': { $exists: false } },
  ],
} satisfies Filter<AgentConversation>

async function privateDestination(
  origin: AgentConversation & { teamId: string },
): Promise<Destination | null> {
  const { teamId, userId, sessionId } = origin
  const place = { teamId, userId, sessionId }

  if (!origin.archivedAt && (await onlyOwnerReads(place))) {
    if (!isBot(origin)) return { sessionId, requireConversation: privateConversation }
    const chat = await relayRoom(origin, false)

    if (chat && internal(chat, teamId, await externalLinks([chat.sessionId]))) {
      return {
        sessionId: chat.sessionId,
        senderId: 'nuphos:chat',
        requireConversation: {
          ...privateTopicRoom(origin),
          public: { $ne: true },
          webhookId: { $exists: false },
        },
      }
    }
  }
  const berga = await findBerga(place)

  if (!berga || berga.archivedAt) return null

  return (await onlyOwnerReads({ ...place, sessionId: berga.sessionId }))
    ? {
        sessionId: berga.sessionId,
        requireConversation: { ...privateConversation, 'metadata.source': BERGA_SOURCE },
      }
    : null
}

const noticeScope = (run: WorkflowRun, notice: ConfirmationDeadlineNotice) => ({
  _id: run._id,
  teamId: run.teamId,
  'confirmationDeadlineNotices.key': notice.key,
})
const removeNotice = (notice: ConfirmationDeadlineNotice) => ({
  $pull: { confirmationDeadlineNotices: { key: notice.key } },
})
const waitScope = { status: 'paused', reason: CONFIRMATION_REASON } as const

async function deliver(
  run: WorkflowRun,
  notice: ConfirmationDeadlineNotice,
  notify: typeof notifyNudge,
) {
  const { sessionId, createdBy: userId, stages } = run.definitionSnapshot
  const place = { teamId: run.teamId, userId, sessionId }
  const stage = stages.find((entry) => entry.key === notice.stageKey)

  const shouldDeliver =
    run.status === waitScope.status &&
    run.reason === waitScope.reason &&
    run.idempotencyKey === notice.key &&
    stage
  const origin = shouldDeliver
    ? await authorizedRunRoom(run.projectId, place, { includeArchived: true })
    : null

  if (!stage || !origin) {
    await workflowRuns().updateOne(noticeScope(run, notice), removeNotice(notice))

    return true
  }
  const destination = await privateDestination({ ...origin, teamId: run.teamId })

  if (!destination) return false
  const body = deadlineCopy[await accountLanguage(userId)]
  const written = await appendConversationMessages({
    sessionId: destination.sessionId,
    teamId: run.teamId,
    userId,
    requireConversation: { ...destination.requireConversation, teamId: run.teamId },
    beforeAppend: async (session) => {
      // Consume the notice with the transcript write. A newer human decision can win this race.
      const claimed = await workflowRuns().updateOne(
        { ...noticeScope(run, notice), ...waitScope, idempotencyKey: notice.key },
        removeNotice(notice),
        { session },
      )

      if (!claimed.modifiedCount) throw new SupersededDeadlineNotice()
    },
    messages: [
      {
        id: messageId(run, notice),
        role: 'user',
        parts: [{ type: 'text', text: `${body}\n\n${stage.title}` }],
        metadata: systemSender(destination.senderId ?? CONFIRMATION_DEADLINE_SENDER, BRAND_NAME),
      },
    ],
  })

  if (!written) return false
  await bumpConversationActivity(destination.sessionId, userId)
  notify([userId], {
    sessionId: destination.sessionId,
    teamId: run.teamId,
    kind: 'routine',
    title: BRAND_NAME,
    body,
  })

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
        if (error instanceof SupersededDeadlineNotice) continue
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
