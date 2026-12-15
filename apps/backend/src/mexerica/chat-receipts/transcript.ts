import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendReceiptedTranscript } from '@/lib/agent/db/transcript'
import { AppError } from '@/lib/errors'

import type { ReceiptIntent, ReceiptScope } from './acceptance'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { ClientSession } from 'mongodb'

export async function persistReceiptedTurn(
  scope: ReceiptScope,
  intent: ReceiptIntent & { runtime: OpenAbProvider },
  messageId: string,
  metadata: MessageMetadata,
  session: ClientSession,
) {
  if (scope.ownerUserId !== scope.actorUserId || intent.attachments.length !== 0)
    throw new AppError(403, 'message_receipt_scope_unavailable', 'This request cannot be queued.')
  const { sessionId, teamId, ownerUserId: userId } = scope
  const { text, runtime, runtimeId, model, mode } = intent
  const existing = await agentConversations().findOne({ sessionId }, { session })

  if (existing && (existing.teamId !== teamId || existing.userId !== userId || existing.archivedAt))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await appendReceiptedTranscript(
    {
      sessionId,
      userId,
      teamId,
      title: '',
      firstMessage: text,
      preserveTitle: true,
      source: 'app',
      agentRuntime: existing?.agentRuntime ?? runtime,
      messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }], metadata }],
    },
    session,
  )
  const stored = await agentMessages().updateOne(
    { sessionId, userId, messageId },
    { $set: { receiptExecution: { runtime, model, mode, ...(runtimeId ? { runtimeId } : {}) } } },
    { session },
  )

  if (!stored.matchedCount) throw new Error('Accepted message was not stored')
}

export async function reloadReceiptedIntent(
  scope: ReceiptScope,
  messageId: string,
): Promise<ReceiptIntent | null> {
  const row = await agentMessages().findOne({
    sessionId: scope.sessionId,
    userId: scope.ownerUserId,
    messageId,
    role: 'user',
    'metadata.sender.id': scope.actorUserId,
  })
  const part = row?.parts[0] as { type?: unknown; text?: unknown } | undefined

  if (
    !row?.receiptExecution ||
    row.parts.length !== 1 ||
    part?.type !== 'text' ||
    typeof part.text !== 'string'
  )
    return null

  return { ...row.receiptExecution, text: part.text, attachments: [] }
}
