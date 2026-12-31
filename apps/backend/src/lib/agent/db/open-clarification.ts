// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { queueWebhookEvents } from '@/lib/webhooks/store'
import { wakeConversationLifecycle } from '@/mexerica/conversation-lifecycle/wake'
import { privateAnswerConversationFilter } from '@/mexerica/decision-answer-files/scope'

import { agentConversations } from './shared'

import type { InputRequest } from './pending-decision'

const FIELDS = new Set(['id', 'category', 'question', 'body', 'options', 'multiSelect', 'askedAt'])

/** Only records made by the verified private clarification path have a reuse key. */
export async function openOrReuseClarification(
  scope: { sessionId: string; userId: string; teamId: string; turnKey: string },
  request: Omit<InputRequest, 'status'>,
) {
  const { sessionId, userId, teamId, turnKey } = scope

  if (request.category !== 'preference' || Object.keys(request).some((field) => !FIELDS.has(field)))
    return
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
    $gt: [
      {
        $size: {
          $filter: {
            input: current,
            as: 'request',
            cond: {
              $and: [
                { $eq: ['$$request.status', 'open'] },
                { $eq: ['$$request.privateClarificationKey', key] },
              ],
            },
          },
        },
      },
      0,
    ],
  }
  const before = await agentConversations().findOneAndUpdate(
    {
      sessionId,
      userId,
      ...privateAnswerConversationFilter(userId, teamId),
      $or: [{ generalAccess: 'none' }, { generalAccess: { $exists: false } }],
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
  const open = before.inputRequests?.find(
    (row) => row.status === 'open' && row.privateClarificationKey === key,
  )

  if (open) return { requestId: open.id, reused: true }

  queueWebhookEvents(sessionId, 'session.input_required')
  void wakeConversationLifecycle(sessionId, 'question')

  return { requestId: entry.id, reused: false }
}
