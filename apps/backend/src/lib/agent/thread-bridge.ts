// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { cleanUpArchived } from '@/lib/agent/archive-cleanup'
import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { bergaProtected, isBerga } from '@/mexerica/berga/marker'
import { keptBotPass } from '@/mexerica/bot-questions/pass'
import { insideProjectWall, reservedRootOf, sameBoundary } from '@/mexerica/reserved-bots/boundary'
import { nestInProject } from '@/mexerica/projects/nesting'
import { notAppliedNotice } from '@/mexerica/work-executor/request'

import { getConversationBySessionId, recordAgentEvent, setConversationArchived } from './db'
import { isChannel } from './db/channels'
import { relatedQuestionsNote } from './db/pending-decision'
import { delegationThreadId } from './delegation-thread-id'
import { entityLink } from './entity-link'
import { prepareThread } from './thread-delegation'

import type { AgentConversation } from './db'
import type { ThreadModelPick } from './thread-runtime'
import type { BotPass } from '@/mexerica/bot-questions/pass'

export { delegationThreadId } from './delegation-thread-id'

export type ThreadActor = { userId: string; teamId: string; sessionId: string; locale: string }
export type ThreadTurn = ThreadActor & {
  targetSessionId: string
  messageId: string
  prompt: string
  /** Mexerica (MEP-1574): the owner approved this message leaving its reserved Bot. Only the server sets it. */
  shareApproved?: true
  /** Mexerica: known by the caller, when the work it hands over is not the sender's own. */
  askedByOthers?: true
  /** Mexerica: the same, when it follows words an Agent wrote with its person's access. */
  agentWritten?: true
  /** Mexerica: known by the caller, when another conversation asked for it than the sender. */
  askedFrom?: { sessionId: string; at: string }
  botPass?: BotPass
  beforeDelivery?: () => void
}

export async function authorizeThreadActor(actor: ThreadActor): Promise<AgentConversation> {
  const source = await getConversationBySessionId(actor.sessionId)

  if (
    !source ||
    source.botTopicOf ||
    source.userId !== actor.userId ||
    source.teamId !== actor.teamId ||
    !(await getTeamMembership(actor.userId, actor.teamId))
  ) {
    throw new Error('Thread tools require your own conversation in a team you still belong to.')
  }

  return source
}

const unknownThreadTarget = () =>
  new AppError(
    404,
    'thread_target_unknown',
    'Target must be another conversation you own in this team.',
  )

export async function authorizeThreadDelivery(
  data: ThreadActor & { targetSessionId: string; shareApproved?: true },
): Promise<{ source: AgentConversation; target: AgentConversation }> {
  const source = await authorizeThreadActor(data)
  const target = await getConversationBySessionId(data.targetSessionId)

  if (
    !target ||
    target.botTopicOf ||
    target.sessionId === source.sessionId ||
    target.userId !== data.userId ||
    target.teamId !== data.teamId
  ) {
    throw unknownThreadTarget()
  }
  if (isChannel(target)) throw new Error('A channel has no agent of its own to message.')
  if (isBerga(target)) throw new Error(bergaProtected('agent_access').message)
  // Mexerica (MEP-1574): nothing reaches into a reserved Bot, and nothing leaves one unasked.
  const [from, to] = await Promise.all([
    reservedRootOf(source.sessionId),
    reservedRootOf(target.sessionId),
  ])

  if (from !== to && (to || !data.shareApproved)) throw unknownThreadTarget()
  // Mexerica (MEP-1974): a project's own Bot and what it opened keep to their project.
  if (!(await insideProjectWall(source.sessionId, target.sessionId))) throw unknownThreadTarget()

  return { source, target }
}

function receipt(
  actor: ThreadActor,
  messageId: string,
  { status, target }: Awaited<ReturnType<typeof startThreadTurn>>,
) {
  return {
    status,
    threadId: target.sessionId,
    ...entityLink('thread', target.sessionId),
    messageId,
    // Where this message runs, which the chat shows on its card.
    ...(target.agentRuntime ? { agentRuntime: target.agentRuntime } : {}),
    ...(target.runtimeLabel ? { runtimeLabel: target.runtimeLabel } : {}),
    _links: { web: `/teams/${actor.teamId}/agent/${target.sessionId}` },
  }
}

function assertThreadCanHandOff(source: AgentConversation) {
  const active = source.claudeCodePreviewContext

  if (isBerga(source) && active?.activeTurnKey && active.requiredReviewer)
    throw new AppError(
      409,
      'berga_reviewer_handoff',
      'Use Berga delegation for a review with a required model.',
    )
}

export async function createAgentThread(
  actor: ThreadActor,
  prompt: string,
  title: string,
  pick: ThreadModelPick & { runtimeId?: string; requestId?: string } = {},
) {
  const source = await authorizeThreadActor(actor)

  assertThreadCanHandOff(source)
  const { threadId, messageId, notApplied } = await prepareThread(
    actor,
    source,
    prompt,
    title,
    pick,
  )
  const started = await startThreadTurn({ ...actor, targetSessionId: threadId, messageId, prompt })

  return {
    ...receipt(actor, messageId, started),
    ...notAppliedNotice(notApplied),
    sourceThreadId: actor.sessionId,
  }
}

export const keyedThreadMessageId = (actor: ThreadActor, threadId: string, requestId: string) =>
  `thread-message-${delegationThreadId(actor, JSON.stringify([threadId, requestId]))}`

export async function sendAgentThreadMessage(
  actor: ThreadActor,
  threadId: string,
  prompt: string,
  shareApproved?: true,
  requestId?: string,
) {
  const data = {
    ...actor,
    targetSessionId: threadId,
    messageId: requestId ? keyedThreadMessageId(actor, threadId, requestId) : randomUUID(),
    prompt,
    ...(shareApproved ? { shareApproved } : {}),
  }

  const { askBot } = await import('@/mexerica/bot-questions/ask')
  const started = await askBot(
    actor,
    threadId,
    (botPass, beforeDelivery) => startThreadTurn({ ...data, botPass, beforeDelivery }),
    shareApproved,
    data.messageId,
    requestId ? true : undefined,
  )

  return receipt(actor, data.messageId, started)
}

/** The agents the owner can run a thread on, each with its readiness and usage. */
export async function listThreadRuntimes(actor: ThreadActor) {
  const source = await authorizeThreadActor(actor)
  const { threadRuntimes } = await import('./thread-runtime')

  return threadRuntimes(actor, source.runtimeId)
}

type TaskChange = { fullAccess?: boolean; runtimeId?: string } & ThreadModelPick
type TaskChanged = {
  threadId: string
  mode?: 'full_access' | 'auto'
  runtime?: Awaited<
    ReturnType<
      typeof import('@/lib/claude-code-preview/conversation-runtime-move').moveConversationRuntime
    >
  >
  model?: ThreadModelPick
  appliesFrom?: 'next_turn'
}

/**
 * Controls for a conversation the actor owns: its permission mode, never more
 * than this conversation has, and the agent it runs on. A Task under a Bot takes
 * its credentials and its permission mode from its topmost parent
 * (credentialSource), so neither can be changed on the Task. On itself, only the
 * model settings change, from its next turn.
 */
export async function updateThread(
  actor: ThreadActor,
  threadId: string,
  change: TaskChange,
): Promise<TaskChanged> {
  if (threadId === actor.sessionId)
    return { threadId, model: await updateOwnModel(actor, change), appliesFrom: 'next_turn' }
  const { target } = await authorizeThreadDelivery({ ...actor, targetSessionId: threadId })

  if (change.fullAccess && !(await getSessionBypass(actor.sessionId, actor.userId))) {
    throw new Error('Only a conversation in Full Access can give a thread Full Access.')
  }
  // First, so a Task under a Bot is refused before anything else changes.
  if (change.fullAccess !== undefined) {
    await setSessionBypass(threadId, actor.userId, change.fullAccess)
    recordAgentEvent({
      conversationId: threadId,
      userId: actor.userId,
      event: change.fullAccess ? 'auth.bypass_enabled' : 'auth.bypass_disabled',
      data: { sourceSessionId: actor.sessionId },
    })
  }
  const { assertThreadRuntime, setThreadModel } = await import('./thread-runtime')

  await assertThreadRuntime(actor, change.runtimeId)
  const { moveConversationRuntime } =
    await import('@/lib/claude-code-preview/conversation-runtime-move')
  const by = {
    actorId: actor.userId,
    agentSessionId: actor.sessionId,
    via: 'update_thread',
  } as const
  const runtime = change.runtimeId
    ? await moveConversationRuntime(target, change.runtimeId, actor.userId, { by })
    : undefined
  // Apply any explicit choice after the move has preserved compatible settings.
  const model = await setThreadModel(threadId, actor.userId, change, by)

  return {
    threadId,
    ...(change.fullAccess === undefined
      ? {}
      : { mode: change.fullAccess ? 'full_access' : 'auto' }),
    ...(runtime ? { runtime } : {}),
    ...(model ? { model } : {}),
  }
}

async function updateOwnModel(actor: ThreadActor, change: TaskChange) {
  if (change.fullAccess !== undefined || change.runtimeId)
    throw new Error(
      'A conversation cannot change its own permission mode or agent: only its model, effort or fast mode.',
    )
  const self = await authorizeThreadActor(actor)
  const pick = Object.fromEntries(
    Object.entries({ model: change.model, effort: change.effort, fast: change.fast }).filter(
      ([, value]) => value,
    ),
  )
  const { queueOwnSessionConfig } = await import('@/lib/claude-code-preview/own-session-config')

  return await queueOwnSessionConfig(self, pick, {
    actorId: actor.userId,
    agentSessionId: actor.sessionId,
    via: 'update_thread',
  })
}

/**
 * Answered before any receipt: a target whose agent cannot run, removed, signed
 * out or offline, is the sender's error now rather than a "started" that never runs.
 */
export async function assertTargetCanRun(target: AgentConversation, wake = true): Promise<void> {
  try {
    await resolveConversationChatRuntime(target.teamId, target, {
      userId: target.userId,
      readOnly: !wake,
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const box =
      wake &&
      error instanceof AppError &&
      error.code === 'runtime_offline' &&
      (await wakeOfflineBox(target.runtimeId))

    throw new AppError(
      409,
      'thread_target_unavailable',
      box
        ? 'The target thread runs on a Box that is resuming now. Resend in about a minute.'
        : `The target thread cannot run: ${reason} Move it to a running agent with update_task runtimeId, then resend.`,
      undefined,
      { cause: error },
    )
  }
}

// Start the turn in this process if idle; otherwise queue it and report failures to its sender.
export async function startThreadTurn(data: ThreadTurn) {
  const { source, target: delivered } = await authorizeThreadDelivery(data)
  // A keyed message already accepted by the queue or transcript needs no runtime check.
  const { hasAcceptedConversationMessage, startConversationTurn } =
    await import('./conversation-turn')

  if (data.messageId.startsWith('thread-message-') && (await hasAcceptedConversationMessage(data)))
    return { status: 'queued' as const, run: Promise.resolve(undefined), target: delivered }

  assertThreadCanHandOff(source)
  // A thread's turn acts as its owner.
  const target = await fallBackBeforeTurn(delivered, delivered.userId)

  await assertTargetCanRun(target)
  // Lazy so importing the tools does not pull in the route graph.
  const { askMark } = await import('@/mexerica/chrome-extension/asker')
  const prompt = data.prompt + relatedQuestionsNote(target, data.sessionId, 'sub-agent thread')
  const botPass =
    data.askedFrom || !config.mexericaBotQuestions.enabled || isBerga(source)
      ? undefined
      : (data.botPass ?? source.mexericaBotPass)
  const message: Parameters<typeof startConversationTurn>[4] = {
    version: 1,
    sender: {
      type: 'agent',
      id: data.sessionId,
      displayName: source.title || 'Mexerica agent',
      ...(source.agentRuntime ? { agentRuntime: source.agentRuntime } : {}),
    },
    source: 'agent.thread',
    sourceSessionId: data.sessionId,
    sentAt: new Date().toISOString(),
    ...(data.askedByOthers ? { askedByOthers: true } : await askMark(data)),
    ...(data.agentWritten ? { agentWritten: true } : {}),
    ...(data.askedFrom ? { askedFrom: data.askedFrom } : {}),
    ...keptBotPass({ source: 'agent.thread', botPass }, !data.botPass),
  }

  data.beforeDelivery?.()
  const { status, run } = await startConversationTurn(data, target, prompt, 'agent.thread', message)

  run.catch((error: unknown) => {
    logError('agent.thread.turn_failed', error, {
      session_id: data.targetSessionId,
      source_session_id: data.sessionId,
      message_id: data.messageId,
    })
  })

  return { status, run, target }
}

export async function setAgentThreadParent(
  actor: ThreadActor,
  threadId: string,
  parentThreadId: string | null,
) {
  await authorizeThreadActor(actor)
  if (
    (await reservedRootOf(actor.sessionId)) ||
    !(await sameBoundary(actor.sessionId, threadId)) ||
    (parentThreadId && !(await sameBoundary(actor.sessionId, parentThreadId)))
  )
    throw new Error('Thread must be a conversation you own in this team.')
  const result = await nestInProject(actor, threadId, parentThreadId)

  if (result === 'not_found') throw new Error('Thread must be a conversation you own in this team.')
  if (result === 'invalid_parent') {
    throw new Error(
      'Parent must be another conversation you own in this team, and not one nested below the thread.',
    )
  }

  return { threadId, parentThreadId }
}

/** Archive or restore an owned conversation in the actor's team, including this one. */
export async function setAgentThreadArchived(
  actor: ThreadActor,
  threadId: string,
  archived: boolean,
) {
  await authorizeThreadActor(actor)
  const target = await getConversationBySessionId(threadId)

  if (
    !target ||
    target.botTopicOf ||
    target.external ||
    target.userId !== actor.userId ||
    target.teamId !== actor.teamId
  ) {
    throw new Error('Target must be a conversation you own in this team.')
  }
  if (isBerga(target)) throw new Error(bergaProtected('agent_access').message)
  if (!(await sameBoundary(actor.sessionId, threadId)))
    throw new Error('Target must be a conversation you own in this team.')
  await setConversationArchived(threadId, archived, {
    source: 'archive_thread',
    userId: actor.userId,
    agentSessionId: actor.sessionId,
  })
  if (archived) await cleanUpArchived([threadId])

  return { threadId, archived, _links: { web: `/teams/${actor.teamId}/agent/${threadId}` } }
}
