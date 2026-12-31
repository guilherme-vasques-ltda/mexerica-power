// MEP-796: admit signed-in, explicitly authorized sends to an offline computer. A first message
// opens its conversation as an empty shell pinned to the chosen computer; files must be the
// sender's finished uploads, which the wait then keeps (attachments.ts).
import { MongoServerError } from 'mongodb'

import { agentConversations, agentMessages, upsertConversationShell } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { openSignInRequest } from '@/lib/agent/sign-in-request'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { placeNewTask } from '@/mexerica/projects/conversation'
import { assertFolderSeparate } from '@/mexerica/reserved-bots/folders'

import { readyUploadParts, retainAttachments, uploadParts } from './attachments'
import { isEligibleWaitPart } from './rules'
import { nextQueueSequence } from './sequence'
import {
  COMPUTER_WAIT_DRAFT_RETENTION_MS,
  COMPUTER_WAIT_MAX_MS,
  acceptComputerWait,
  computerWaitConflict,
  computerWaits,
} from './store'
import { enqueueWaitingComputerWait } from './transitions'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { QueueableChat } from '@/routes/agent/session-queue-turn'
import type { UIMessage } from 'ai'
import type { ClientSession } from 'mongodb'

export const computerWaitNotEligible = () =>
  new AppError(409, 'computer_wait_not_eligible', 'This message cannot wait for its computer')

type WaitRequest = Omit<QueueableChat, 'snapshot' | 'runtimeOffline'> & { teamId?: string }

/** A fresh send of text and finished uploads, nothing the runtime already holds. */
export function heldSendShape(args: WaitRequest): UIMessage | null {
  const { body, context } = args
  const message = args.clientView.at(-1)

  if (
    !context.signedIn ||
    args.readOnlyResume ||
    body.resume ||
    body.resumeReason ||
    body.continueAfterInterruption ||
    body.sendOnce ||
    body.workspace ||
    context.decisionReplyTo ||
    !message ||
    message.role !== 'user' ||
    (message.metadata as { turnKind?: unknown } | undefined)?.turnKind === 'plan-approval' ||
    !/^[\w-]{1,128}$/.test(message.id) ||
    !Array.isArray(message.parts) ||
    message.parts.length === 0 ||
    message.parts.some((part) => !isEligibleWaitPart(part))
  )
    return null

  return message
}

/** The runtime a held send would pin: the conversation's, or the one a first message chose. */
function pinnedRuntime(args: WaitRequest): string | null {
  const runtimeId = args.conversation?.runtimeId ?? args.body.runtimeId

  if (!runtimeId || args.body.runtimeId !== runtimeId || !parseLocalRuntimeId(runtimeId))
    return null
  if (args.conversation && openSignInRequest(args.conversation)) return null

  return runtimeId
}

/**
 * Asked before an ordinary send queues for an offline computer (`offlineComputerPolicy: 'ask'`,
 * §7.2 B): nothing is queued, and the sender chooses between the usual short wait and 24 hours.
 */
export function offerComputerWait(
  args: WaitRequest,
  reason: 'computer_offline' | 'runtime_disconnected',
  runtimeLabel?: string,
): void {
  if (args.body.offlineComputerPolicy !== 'ask' || args.body.computerWait) return
  const runtimeId = pinnedRuntime(args)

  if (!runtimeId || !heldSendShape(args)) return
  throw new AppError(409, 'computer_wait_available', 'The computer running this agent is offline', {
    reason,
    runtimeId,
    ...((runtimeLabel ?? args.conversation?.runtimeLabel)
      ? { computerName: runtimeLabel ?? args.conversation?.runtimeLabel }
      : {}),
    maxWaitSeconds: COMPUTER_WAIT_MAX_MS / 1000,
    accepted: false,
  })
}

/** The pinned runtime, checked as the sender may use it now; online or offline. */
async function authorizedPlacement(args: WaitRequest, teamId: string, runtimeId: string) {
  const resolved = await resolveConversationChatRuntime(teamId, args.conversation, {
    userId: args.userId,
    sessionId: args.body.id,
    runtimeId,
    ...(args.body.agentRuntime ? { runtime: args.body.agentRuntime } : {}),
  }).catch((error: unknown) => {
    if (!(error instanceof AppError) || error.code !== 'runtime_offline') throw error
    const details = error.details as { runtimeId?: unknown; runtimeLabel?: unknown } | undefined

    if (details?.runtimeId !== runtimeId) throw computerWaitNotEligible()

    return { runtimeLabel: typeof details.runtimeLabel === 'string' ? details.runtimeLabel : '' }
  })

  if ('endpoint' in resolved && resolved.endpoint.runtimeId !== runtimeId)
    throw computerWaitNotEligible()

  return resolved.runtimeLabel || undefined
}

/** A first message's conversation: an empty shell on the chosen computer, nothing to run. */
export async function openShell(
  args: Pick<WaitRequest, 'body' | 'userId' | 'context' | 'credentialAccess'>,
  teamId: string,
  runtimeId: string,
  runtimeLabel: string | undefined,
  text: string,
  session?: ClientSession,
): Promise<AgentConversation> {
  const provider = parseLocalRuntimeId(runtimeId)!.provider as AgentConversation['agentRuntime']
  const { workspace } = args.body

  if (workspace) await assertFolderSeparate(args.body.id, teamId, workspace.path, runtimeId)
  await upsertConversationShell(
    {
      sessionId: args.body.id,
      userId: args.userId,
      teamId,
      title: '',
      firstMessage: text || 'New chat',
      locale: args.context.locale,
      provider,
      source: 'app',
      agentRuntime: provider,
      runtimeId,
      runtimeLabel,
      credentialAccess: args.credentialAccess,
      ...(workspace ? { workspace: { kind: 'folder', path: workspace.path, runtimeId } } : {}),
    },
    session,
  )
  const shell = await agentConversations().findOne(
    { sessionId: args.body.id },
    session && { session },
  )

  if (shell?.userId !== args.userId || shell.teamId !== teamId || shell.runtimeId !== runtimeId)
    throw computerWaitNotEligible()

  return shell
}

async function assertUnsent(ownerUserId: string, sessionId: string, messageId: string) {
  if (await hasPendingUserMessage(ownerUserId, sessionId, messageId)) throw computerWaitConflict()
  if (
    await agentMessages().findOne(
      { sessionId, userId: ownerUserId, messageId },
      { projection: { _id: 1 } },
    )
  )
    throw computerWaitConflict()
}

export async function admitComputerWait(intentId: string, args: WaitRequest) {
  const message = heldSendShape(args)
  const runtimeId = pinnedRuntime(args)
  const teamId = args.conversation?.teamId ?? args.teamId

  if (!message || !runtimeId || !teamId) throw computerWaitNotEligible()
  const { userId, streamId } = args
  const sessionId = args.body.id
  const ownerUserId = args.conversation?.userId ?? userId
  const scope = { teamId, sessionId, actorUserId: userId, intentId }
  const parts = message.parts.flatMap((part) =>
    part.type === 'text' ? [{ type: 'text' as const, text: part.text }] : [],
  )
  const uploads = uploadParts(message.parts)
  const text = parts.map((part) => part.text).join('\n\n')

  if (!text.trim() && uploads.length === 0) throw computerWaitNotEligible()
  const metadata = parseMessageMetadata(message.metadata)
  const item: PendingUserMessage = {
    ...buildPendingUserMessage({
      renderedText: text,
      source: 'app',
      actorUserId: userId,
      metadata,
    }),
    id: message.id,
    chat: {
      streamId,
      message: {
        id: message.id,
        role: 'user',
        parts: [...parts, ...uploads] as unknown as UIMessage['parts'],
        metadata,
      },
      locale: args.context.locale,
      localTools: false,
      initialSessionConfig: args.body.initialSessionConfig,
    },
  }
  const existing = await computerWaits().findOne(scope, { projection: { queueSequence: 1 } })
  const accepted = { ...scope, ownerUserId, runtimeId, item }

  const wait = existing
    ? await acceptComputerWait({ ...accepted, queueSequence: existing.queueSequence ?? 0 })
    : await createWait().catch(async (error: unknown) => {
        // The transaction is already rolled back. Reconcile a concurrent retry by its digest.
        if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
        const prior = await computerWaits().findOne(scope, { projection: { queueSequence: 1 } })

        if (!prior) throw computerWaitConflict()

        return await acceptComputerWait({ ...accepted, queueSequence: prior.queueSequence ?? 0 })
      })

  async function createWait() {
    await assertUnsent(ownerUserId, sessionId, item.id)
    const runtimeLabel =
      (await authorizedPlacement(args, teamId!, runtimeId!)) ?? args.conversation?.runtimeLabel
    const until = new Date(Date.now() + COMPUTER_WAIT_MAX_MS + COMPUTER_WAIT_DRAFT_RETENTION_MS)

    return await mongo.withSession((session) =>
      session.withTransaction(async () => {
        if (!args.conversation)
          await openShell(args, teamId!, runtimeId!, runtimeLabel, text, session)
        const attachments = await retainAttachments(
          { ...scope, messageId: item.id },
          uploads,
          until,
          session,
        )
        const files = readyUploadParts(uploads, attachments)

        return await acceptComputerWait(
          {
            ...accepted,
            runtimeLabel,
            item: {
              ...item,
              chat: {
                ...item.chat!,
                message: {
                  ...item.chat!.message,
                  parts: [...parts, ...files] as unknown as UIMessage['parts'],
                },
              },
            },
            attachments,
            queueSequence: await nextQueueSequence(ownerUserId, sessionId, teamId, session),
          },
          new Date(),
          session,
        )
      }),
    )
  }

  if (!args.conversation)
    await placeNewTask(args.body, { sessionId, teamId, userId, actor: userId })
  await enqueueWaitingComputerWait(wait)
  logEvent('info', 'agent.computer_wait.accepted', {
    wait_id: wait._id,
    session_id: sessionId,
    runtime_id: runtimeId,
    first_message: !args.conversation,
    attachments: wait.attachments?.length ?? 0,
  })

  return {
    status: 'queued' as const,
    streamId,
    waitId: wait._id,
    intentId: wait.intentId,
    messageId: wait.messageId,
    expiresAt: wait.expiresAt.toISOString(),
    serverNow: new Date().toISOString(),
    conversationCreated: !args.conversation,
  }
}
