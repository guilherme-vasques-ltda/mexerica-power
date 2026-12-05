// Whether the turn answers the person themselves: the newest message of the conversation is the
// one they sent from the app with their own session (see human-turn.ts), and its record says it
// was typed by them in a Mexerica app. Another agent's message, an agent's run, a Slack or Discord
// author, a bot's token or the person's own CLI token is not.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { mongoHumanTurnStore } from './human-turn'
import { currentRuntimeCaller, mintedSinceMove } from './runtime-caller'

import type { HumanTurn, HumanTurnStore } from './human-turn'
import type { RuntimeCaller } from './runtime-caller'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Sender = { type?: string; id?: string; onBehalfOf?: unknown }
type Metadata = { source?: string; sender?: Sender; cliTokenId?: string; unattested?: boolean }

export function typedByPerson(metadata: unknown, userId: string): boolean {
  const m = (metadata ?? {}) as Metadata

  return (
    m.source === 'nuphos' &&
    m.sender?.type === 'user' &&
    m.sender.id === userId &&
    !m.sender.onBehalfOf &&
    !m.cliTokenId &&
    !m.unattested
  )
}

/** The newest message is the one the person sent with their session, and typed by them. */
export function isHumanTurn(
  last: { messageId?: string; metadata?: unknown } | undefined,
  humanMessageId: string | null,
  userId: string,
): boolean {
  return (
    Boolean(last?.messageId && humanMessageId && last.messageId === humanMessageId) &&
    typedByPerson(last?.metadata, userId)
  )
}

type Last = { messageId?: string; metadata?: unknown }

export type TurnFacts = {
  caller: RuntimeCaller | null
  conversation: { activeTurnKey?: string; movedAt?: Date } | null
  mark: HumanTurn | null
  last: Last | undefined
}

/**
 * The call comes from the runtime token minted for the very turn that answers the person's newest
 * message, that turn is still the conversation's active one, and the runtime is the one the
 * conversation runs on now. A token from an earlier turn, a later message or a moved runtime is not.
 */
export function turnAuthorized(
  ctx: Pick<PreviewToolContext, 'userId' | 'sessionId' | 'teamId' | 'turnKey'>,
  facts: TurnFacts,
): boolean {
  const { caller, conversation, mark, last } = facts

  if (
    caller?.userId !== ctx.userId ||
    caller.sessionId !== ctx.sessionId ||
    caller.teamId !== ctx.teamId
  )
    return false
  if (!conversation || !mintedSinceMove(caller.mintedAt, conversation.movedAt)) return false
  if (!mark?.turnKey || !mark.jti || mark.jti !== caller.jti) return false
  if (mark.turnKey !== ctx.turnKey || mark.turnKey !== conversation.activeTurnKey) return false

  return isHumanTurn(last, mark.messageId, ctx.userId)
}

/** Reads the facts again from the database each time, so a wait in between never goes stale. */
export async function authorizedTurn(
  ctx: PreviewToolContext,
  humanTurns: HumanTurnStore = mongoHumanTurnStore(),
): Promise<boolean> {
  const caller = currentRuntimeCaller()

  if (!caller) return false
  const [conversation, mark, [last]] = await Promise.all([
    agentConversations().findOne(
      { sessionId: ctx.sessionId, teamId: ctx.teamId },
      { projection: { runtimeMigration: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
    ),
    humanTurns.turn(ctx.sessionId, ctx.userId),
    agentMessages()
      .find(
        { sessionId: ctx.sessionId, role: 'user' },
        { projection: { messageId: 1, metadata: 1 } },
      )
      .sort({ index: -1 })
      .limit(1)
      .toArray(),
  ])

  return turnAuthorized(ctx, {
    caller,
    conversation: conversation
      ? {
          activeTurnKey: conversation.claudeCodePreviewContext?.activeTurnKey,
          movedAt: conversation.runtimeMigration?.movedAt,
        }
      : null,
    mark,
    last,
  })
}
