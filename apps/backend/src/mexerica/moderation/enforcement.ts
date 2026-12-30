import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { withTranscriptWriteLock } from '@/lib/agent/db/transcript-write-lock'
import { AppError } from '@/lib/errors'
import { eraseVoiceRequestPreviews } from '@/mexerica/voice/relay/call-requests'

import { callPages } from '../pages/gateway'
import { deleteIndexedMessages } from '../search/forget-texts'

import { suspendAccount } from './suspension'

import type { ModerationAction } from './queue'
import type { ModerationTarget } from './targets'

export function allowedActions(
  target: ModerationTarget,
  operatorUserId: string,
): ModerationAction[] {
  const actions: ModerationAction[] = ['archive']

  if (target.kind === 'page') actions.push('unpublish_page', 'suspend_publishing')
  if (target.kind === 'message') actions.push('remove_message')
  if (target.accountId && ObjectId.isValid(target.accountId) && target.accountId !== operatorUserId)
    actions.push('suspend_account')

  return actions
}

async function enforcePage(
  target: Extract<ModerationTarget, { kind: 'page' }>,
  action: 'unpublish_page' | 'suspend_publishing',
) {
  const settings = config.mexericaPages

  if (!settings)
    throw new AppError(503, 'moderation_pages_disabled', 'Published pages are not configured')
  if (action === 'suspend_publishing') {
    await callPages(settings, 'suspend', target.accountId, { suspended: true })

    return
  }
  const slug = new URL(target.url).hostname.split('.')[0]!
  const current = await callPages(settings, 'find', '', { slug })

  if (
    current.id !== target.pageId ||
    current.owner !== target.accountId ||
    current.version !== target.version
  )
    throw new AppError(409, 'moderation_page_changed', 'The page changed after it was reported')
  if (current.visibility === 'private') return
  await callPages(settings, 'change', target.accountId, {
    id: target.pageId,
    version: current.version,
    action: 'visibility',
    value: 'private',
  })
}

async function removeMessage(target: Extract<ModerationTarget, { kind: 'message' }>, at: Date) {
  const scope = { sessionId: target.conversationId, userId: target.ownerId }

  await withTranscriptWriteLock(scope.sessionId, scope.userId, async () => {
    const conversation = await agentConversations().findOne(scope)

    if (!conversation)
      throw new AppError(404, 'moderation_message_missing', 'This message is no longer available')
    const filter = { ...scope, _id: new ObjectId(target.rowId), messageId: target.messageId }
    const found = await agentMessages().findOne(filter, { projection: { _id: 1, index: 1 } })

    if (!found && !conversation.moderatedMessageIds?.includes(target.messageId))
      throw new AppError(404, 'moderation_message_missing', 'This message is no longer available')
    await agentConversations().updateOne(scope, {
      $addToSet: { moderatedMessageIds: target.messageId },
    })
    await eraseVoiceRequestPreviews(scope.userId, scope.sessionId, [target.messageId])
    await agentMessages().updateOne(filter, {
      $set: { parts: [], moderationRemovedAt: at, updatedAt: at },
      $unset: { metadata: '', reactions: '', feedback: '', replyOrigin: '' },
    })
    await agentMessages().updateMany(
      { ...scope, 'metadata.replyTo.id': target.messageId },
      { $unset: { 'metadata.replyTo': '' }, $set: { updatedAt: at } },
    )
    await agentConversations().updateOne(scope, {
      $set: { transcriptUpdatedAt: at, ...(found?.index === 0 ? { firstMessage: '' } : {}) },
    })
    await deleteIndexedMessages({
      sessionId: target.conversationId,
      teamId: conversation.teamId,
      messageIds: [target.messageId],
      keptGroupIds: [],
    })
  })
}

export async function enforceDecision(
  target: ModerationTarget,
  action: ModerationAction,
  operatorUserId: string,
  at: Date,
) {
  if (!allowedActions(target, operatorUserId).includes(action))
    throw new AppError(
      400,
      'moderation_action_unavailable',
      'That action is not available for this report',
    )
  if ((action === 'unpublish_page' || action === 'suspend_publishing') && target.kind === 'page')
    await enforcePage(target, action)
  if (action === 'remove_message' && target.kind === 'message') await removeMessage(target, at)
  if (
    action === 'suspend_account' &&
    target.accountId &&
    !(await suspendAccount(target.accountId, at))
  )
    throw new AppError(404, 'moderation_account_missing', 'This account is no longer available')
}
