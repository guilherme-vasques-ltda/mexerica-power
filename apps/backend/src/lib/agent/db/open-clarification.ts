// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { queueWebhookEvents } from '@/lib/webhooks/store'
import { wakeConversationLifecycle } from '@/mexerica/conversation-lifecycle/wake'

import { agentConversations } from './shared'

import type { InputRequest } from './pending-decision'

/** Only records made by the verified private clarification path have a reuse key. */
export async function openOrReuseClarification(
  scope: { sessionId: string; userId: string; teamId: string; turnKey: string },
  request: Omit<InputRequest, 'status'>,
) {
  const { sessionId, userId, teamId, turnKey } = scope
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        turnKey,
        request.question,
        request.body,
        request.options,
        !!request.multiSelect,
      ]),
    )
    .digest('hex')
  const entry: InputRequest = { ...request, status: 'open', privateClarificationKey: key }
  const current = { $ifNull: ['$inputRequests', []] }
  const duplicate = {
    $in: [
      key,
      {
        $map: {
          input: current,
          as: 'request',
          in: '$$request.privateClarificationKey',
        },
      },
    ],
  }
  const before = await agentConversations().findOneAndUpdate(
    {
      sessionId,
      userId,
      teamId,
      $or: [{ generalAccess: 'none' }, { generalAccess: { $exists: false } }],
      public: { $ne: true },
      archivedAt: { $exists: false },
      botTopicOf: { $exists: false },
      external: { $exists: false },
      webhookId: { $exists: false },
      'originChannelIds.0': { $exists: false },
      'guestAgentIds.0': { $exists: false },
      participantIds: { $not: { $elemMatch: { $ne: userId } } },
      botOnboarding: { $nin: ['pending', 'active'] },
      'claudeCodePreviewContext.activeTurnKey': turnKey,
      'claudeCodePreviewContext.activeTurnOrigin': 'user',
      'claudeCodePreviewContext.activeTurnHuman': true,
      'claudeCodePreviewContext.unsignedText': { $ne: true },
      'claudeCodePreviewContext.runStopPoints.0': { $exists: false },
    },
    [
      {
        $set: {
          inputRequests: {
            $cond: [duplicate, current, { $concatArrays: [current, [{ $literal: entry }]] }],
          },
        },
      },
    ],
    { returnDocument: 'before', projection: { inputRequests: 1 } },
  )

  if (!before) return undefined
  const open = before.inputRequests?.find((row) => row.privateClarificationKey === key)

  if (open) return { requestId: open.id, reused: true }

  queueWebhookEvents(sessionId, 'session.input_required')
  void wakeConversationLifecycle(sessionId, 'question')

  return { requestId: entry.id, reused: false }
}
