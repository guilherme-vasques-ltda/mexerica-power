import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  agentConversations,
  getConversation,
  storeResource,
  upsertConversationShell,
} from '@/lib/agent/db'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { sessionReleased } from '@/lib/agent/session-released'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity'

import { isPrivateTask } from './task-destination'

import type { Owner } from './connections'
import type { TaskConfirmInput } from './task-contract'
import type { TaskReceipt } from './task-receipt'
import type { TaskSource } from './task-source'
import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { SessionResource } from '@/lib/agent/session-resources'

/** What starting a Task on an issue needs to know of it. */
export type LinkedIssue = {
  issue: Pick<TaskSource['issue'], 'id' | 'identifier' | 'url'> & { state: { type: string } }
  scope: { orgId: string }
}
type TaskRequest = Pick<TaskConfirmInput, 'projectId' | 'request' | 'locale'>

export const taskResourceKey = (orgOrBinding: string, issueId: string) =>
  `linear/${orgOrBinding}/${issueId}`

export const taskDeliveryId = (sessionId: string) => `linear-task-${sessionId}`
const firstMessage = (request: string, identifier: string) => `${request}\n\nLinear: ${identifier}`

export async function prepareLinkedTask(
  owner: Owner,
  receipt: Pick<TaskReceipt, 'sessionId'>,
  source: LinkedIssue,
  bot: AgentConversation & { agentRuntime: NonNullable<AgentConversation['agentRuntime']> },
  input: TaskRequest,
) {
  const { userId, teamId } = owner
  const { sessionId } = receipt
  const { issue, scope } = source
  const existing = await getConversation(sessionId, userId, teamId)

  if (existing && !isPrivateTask(existing, owner, bot.sessionId))
    throw new AppError(409, 'linear_task_destination_unavailable', 'This Task is not available')
  const actor = { sessionId, userId, teamId }
  const runtime = await resolveConversationChatRuntime(teamId, bot, { userId, ownerUserId: userId })

  if (!existing) {
    await upsertConversationShell({
      ...actor,
      source: 'app',
      title: issue.identifier,
      firstMessage: firstMessage(input.request, issue.identifier),
      locale: input.locale ?? bot.metadata?.locale ?? 'en-US',
      agentRuntime: runtime.runtime,
      runtimeId: runtime.runtimeId,
      runtimeLabel: runtime.runtimeLabel,
      initialModel: bot.initialSessionConfig?.model,
      parentSessionId: bot.sessionId,
      workspace: bot.workspace,
    })
    await initializeSessionBypass(sessionId, userId, false)
  }
  const placement = await agentConversations().updateOne(
    {
      ...actor,
      parentSessionId: bot.sessionId,
      archivedAt: { $exists: false },
      generalAccess: 'none',
      $or: [{ mexericaProjectId: input.projectId }, { mexericaProjectId: { $exists: false } }],
    },
    { $set: { mexericaProjectId: input.projectId } },
  )

  if (!placement.matchedCount)
    throw new AppError(409, 'linear_task_destination_unavailable', 'This Task is not available')

  const resource: SessionResource = {
    provider: 'linear',
    key: taskResourceKey(scope.orgId, issue.id),
    resourceId: issue.id,
    integrationId: scope.orgId,
    title: issue.identifier,
    url: issue.url,
    state: issue.state.type,
    stateType: issue.state.type,
    id: randomUUID(),
    linkedAt: new Date().toISOString(),
  }

  await storeResource(actor, resource)
}

export async function queueTaskRequest(
  owner: Owner,
  receipt: Pick<TaskReceipt, 'sessionId'>,
  source: LinkedIssue,
  input: TaskRequest,
  botLocale?: string,
) {
  const { userId } = owner
  const { sessionId } = receipt
  const user = await getNuphosUserById(userId)

  if (!user)
    throw new AppError(403, 'linear_task_destination_unavailable', 'This Task is not available')
  const id = taskDeliveryId(sessionId)
  const text = firstMessage(input.request, source.issue.identifier)
  const metadata: MessageMetadata = {
    version: 1,
    source: 'nuphos',
    sender: { type: 'user', id: userId, displayName: user.name || user.username || '' },
    sentAt: new Date().toISOString(),
  }
  const queued = await enqueuePendingUserMessage(userId, sessionId, {
    ...buildPendingUserMessage({
      renderedText: text,
      source: 'app',
      actorUserId: userId,
      metadata,
    }),
    id,
    chat: {
      streamId: sessionId,
      message: { id, role: 'user', parts: [{ type: 'text', text }], metadata },
      locale: input.locale ?? botLocale ?? 'en-US',
      localTools: false,
      signedIn: true,
    },
  })

  if (!queued)
    throw new AppError(
      503,
      'linear_task_delivery_unavailable',
      'The task request could not be sent yet',
    )
}

export function wakeTaskRequest(owner: Owner, sessionId: string) {
  sessionReleased(owner.userId, sessionId, false)
}
