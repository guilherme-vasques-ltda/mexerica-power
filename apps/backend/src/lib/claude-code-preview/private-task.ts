// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { liveChannels } from '@/lib/agent/live-channels'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { sessionThreadResources } from '@/lib/agent/session-thread-resources'
import { getTeamMembership } from '@/lib/identity'
import { getLarkAgentThreadBySessionId } from '@/lib/lark/agent-bot'
import { memoryAllowed } from '@/mexerica/memory-control/settings'

import type { TeamSession } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

type Turn = {
  userId: string
  teamId: string
  sessionId: string
  turnKey: string
  streamId: string
}

export type ProjectMemoryGrant = Pick<Turn, 'userId' | 'teamId' | 'sessionId'> & {
  // The prompt appends hidden context after this prefix. Never use it to rank local files.
  typedLength: number
  expiresAt: number
}

export function typedTaskText(args: PreviewChatTurnArgs) {
  return (
    args.messages
      .at(-1)
      ?.parts.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
      .join('\n\n') ?? ''
  )
}

/** A direct app send can have a queue item before admission; deferred sends lack direct. */
export function isDirectTaskTurn(args: PreviewChatTurnArgs, carriedCount: number): boolean {
  if (
    !args.signedIn ||
    !args.humanTurn ||
    args.origin !== 'user' ||
    (args.actorUserId ?? args.userId) !== args.userId ||
    args.channelTurn ||
    args.slackThread ||
    args.resume ||
    args.decisionReplyTo ||
    args.scheduledTriggerId ||
    carriedCount !== 0
  )
    return false
  const last = args.messages.at(-1)

  if (!last || last.role !== 'user' || args.messages.at(-2)?.role === 'user') return false
  if (args.queued && (!args.direct || args.queued.source !== 'app' || args.queued.id !== last.id))
    return false
  const author = parseMessageMetadata(last.metadata)

  return (
    author?.source === 'nuphos' &&
    author.sender.type === 'user' &&
    author.sender.id === args.userId &&
    !author.cliTokenId &&
    !author.unattested
  )
}

function privateTask(task: AgentConversation, turn: Turn) {
  return (
    task.sessionId === turn.sessionId &&
    task.teamId === turn.teamId &&
    task.userId === turn.userId &&
    task.claudeCodePreviewContext?.activeTurnKey === turn.turnKey &&
    task.claudeCodePreviewContext.activeTurnOrigin === 'user' &&
    generalAccessOf(task) === 'none' &&
    !task.participantIds?.length &&
    !task.kind &&
    !isBot(task) &&
    !task.external &&
    !task.archivedAt &&
    !task.parentSessionId &&
    !task.webhookId &&
    !task.delegation &&
    !task.originChannelIds?.length &&
    task.metadata?.source === 'app'
  )
}

/** Check the audience when releasing context. Unknown membership or routing fails closed. */
export async function privateTaskForTurn(turn: Turn): Promise<AgentConversation | undefined> {
  const { userId, sessionId, streamId, teamId, turnKey } = turn

  if (!userId || !sessionId || !streamId || !teamId || !turnKey) return
  try {
    const run = await activeRunForSession(userId, sessionId)

    if (!run || run.streamId !== streamId || run.actorUserId !== userId) return
    const [channels, member, threads, lark, task, enabled] = await Promise.all([
      liveChannels(userId, run),
      getTeamMembership(userId, teamId),
      sessionThreadResources([{ sessionId, firstMessage: '' }]),
      getLarkAgentThreadBySessionId(sessionId),
      getConversationBySessionId(sessionId),
      memoryAllowed(userId, teamId, sessionId),
    ])

    if (!enabled || channels?.length !== 0 || !member || threads.has(sessionId) || lark) return

    return task && privateTask(task, turn) ? task : undefined
  } catch {
    return undefined
  }
}

/** Only an attached workspace on the owner's own device may receive a one-prompt hint. */
export function projectGrantForTurn(args: PreviewChatTurnArgs, turnKey: string, carried: number) {
  const { userId, teamId, sessionId, endpoint } = args

  if (endpoint.local?.userId !== userId || !endpoint.runtimeId || !isDirectTaskTurn(args, carried))
    return
  const input = typedTaskText(args)

  if (!input.trim() || input.trimStart().startsWith('/')) return
  const streamId = args.run.streamId

  return async (session: TeamSession): Promise<ProjectMemoryGrant | undefined> => {
    const path = session.runtime?.workingDirectory

    if (
      !path ||
      session.userId !== userId ||
      (session.conversationOwnerUserId ?? userId) !== userId ||
      !session.openabSessionId ||
      session.teamId !== teamId ||
      session.conversationId !== sessionId ||
      session.endpoint.local?.userId !== userId ||
      session.endpoint.local.deviceId !== endpoint.local?.deviceId ||
      session.endpoint.runtimeId !== endpoint.runtimeId
    )
      return
    const task = await privateTaskForTurn({ userId, teamId, sessionId, turnKey, streamId })

    if (
      task?.workspace?.kind !== 'folder' ||
      task.workspace.path !== path ||
      task.workspace.runtimeId !== endpoint.runtimeId ||
      task.runtimeId !== endpoint.runtimeId ||
      task.claudeCodePreview?.forceNew ||
      task.claudeCodePreview?.openabSessionId !== session.openabSessionId
    )
      return

    return { userId, teamId, sessionId, typedLength: input.length, expiresAt: Date.now() + 10_000 }
  }
}
