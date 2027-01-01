// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { Collection } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { assertBot } from '@/lib/agent/db/bot-membership'
import { redacted } from '@/lib/agent/db/transcript-message-writes'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { setSlackChannelExternalChat } from '@/lib/slack/agent-bot'
import { guardExternalLink } from '@/mexerica/plugins/private-bots'
import { refuseProjectBot } from '@/mexerica/projects/bot-marker'
import { isTransientMongoError, toReconcileDbError } from '@/mexerica/slack-decision-errors'
import {
  ensureSlackDecisionRetryIndexes,
  eraseSessionSlackDecisionReconcileJobs,
} from '@/mexerica/slack-decision-retry-store'
import { runSerializedForSession } from '@/mexerica/slack-decision-sync'

import type { SlackChannelMapping } from '@/lib/slack/agent-bot'
import type { SlackCardLeaseGuard } from '@/mexerica/slack-decision-sync'
import type { ClientSession } from 'mongodb'

/**
 * A connected channel's hidden record (#3702): what its Bots read and post
 * there. Made on first connect, kept while the channel stays connected, and
 * deleted with its messages when an admin disconnects it.
 * Nobody watches it and nobody in Nuphos may open it, so no list, badge or Inbox
 * in Nuphos ever shows it.
 */
export async function ensureExternalChat(
  mapping: Pick<
    SlackChannelMapping,
    'slackWorkspaceId' | 'slackChannelId' | 'teamId' | 'externalChatId'
  >,
  userId: string,
  title: string,
): Promise<string> {
  const record = mapping.externalChatId
    ? await agentConversations().findOne(
        { sessionId: mapping.externalChatId, external: 'slack' },
        { projection: { _id: 0, sessionId: 1 } },
      )
    : null

  if (record) return record.sessionId
  const now = new Date()
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId: mapping.teamId,
    kind: 'channel',
    external: 'slack',
    generalAccess: 'none',
    title: await redacted(title),
    firstMessage: '',
    messageCount: 0,
    agentSessionIds: [],
    createdAt: now,
    lastActiveAt: now,
  })
  const kept = await setSlackChannelExternalChat(
    mapping.slackWorkspaceId,
    mapping.slackChannelId,
    sessionId,
    mapping.externalChatId,
  )

  // Another connect got there first: its record is the channel's.
  if (kept !== sessionId) await agentConversations().deleteOne({ sessionId })

  return kept ?? sessionId
}

/**
 * A channel answers with one Bot (#3702), its owner's choice: it comes in while
 * the channel holds no one else's Bot, replacing the owner's own.
 */
export async function bringExternalChatBot(
  externalChatId: string,
  botSessionId: string,
  ownerId: string,
): Promise<boolean> {
  await assertBot(botSessionId)
  await refuseProjectBot('share', botSessionId)
  // Mexerica: a Bot that read plugin data stays with its owner (MEP-600).
  await guardExternalLink(botSessionId)
  const chat = { sessionId: externalChatId, external: { $in: ['slack', 'telegram'] as const } }
  const there = (await agentConversations().findOne(chat))?.agentSessionIds ?? []
  const othersThere = await agentConversations().countDocuments({
    sessionId: { $in: there },
    userId: { $ne: ownerId },
  })

  if (othersThere > 0) return false
  // Only if the channel still holds what was read, so a teammate's Bot is never replaced.
  const { matchedCount } = await agentConversations().updateOne(
    { ...chat, agentSessionIds: there },
    { $set: { agentSessionIds: [botSessionId] } },
  )

  return matchedCount > 0
}

/**
 * Before #4936 a startup backfill made the connecting admin a watcher of each
 * hidden record, so its posts pushed to them and counted as unread.
 */
export async function unwatchExternalChats(): Promise<void> {
  await agentConversations().updateMany(
    { external: 'slack', watcherIds: { $exists: true } },
    { $unset: { watcherIds: '' } },
  )
}

async function deleteExternalChatRecords(
  externalChatId: string,
  session?: ClientSession,
  lease?: SlackCardLeaseGuard,
): Promise<void> {
  const opts = session ? { session } : undefined

  if (!session && lease) await lease.assertOwnedInSession()
  await agentMessages().deleteMany({ sessionId: externalChatId }, opts)
  if (!session && lease) await lease.assertOwnedInSession()
  await agentConversations().deleteOne({ sessionId: externalChatId, external: 'slack' }, opts)
  if (session) {
    await eraseSessionSlackDecisionReconcileJobs(externalChatId, session)

    return
  }
  if (lease) await lease.assertOwnedInSession()
  await eraseSessionSlackDecisionReconcileJobs(externalChatId).catch((error: unknown) => {
    logError('slack.external_chat.reconcile_jobs_cleanup_failed', error, {
      session_id: externalChatId,
    })
  })
}

/** A disconnected channel's record goes, with the Slack messages it held. */
export async function removeExternalChat(
  externalChatId: string,
  beforeDelete?: (session?: ClientSession) => Promise<boolean>,
): Promise<boolean> {
  return await runSerializedForSession(externalChatId, async (lease) => {
    const isMongoCollection = (agentConversations() as unknown) instanceof Collection

    if (isMongoCollection) {
      await ensureSlackDecisionRetryIndexes().catch((error: unknown) => {
        logError('slack.external_chat.reconcile_index_failed', error, {
          session_id: externalChatId,
        })
      })
      let proceeded = true

      try {
        await withTransaction(async (session) => {
          proceeded = true
          await lease.assertOwnedInSession(session)
          if (beforeDelete) {
            proceeded = await beforeDelete(session)
            if (!proceeded) return
          }
          await deleteExternalChatRecords(externalChatId, session)
        })
      } catch (error) {
        if (isTransientMongoError(error)) {
          throw toReconcileDbError('Transient DB error removing Slack external chat', error)
        }
        throw error
      }

      return proceeded
    }

    await lease.assertOwnedInSession()
    if (beforeDelete) {
      const ok = await beforeDelete(undefined)

      if (!ok) return false
    }
    await deleteExternalChatRecords(externalChatId, undefined, lease)

    return true
  })
}
