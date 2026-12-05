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

/** The turn a call was sent from: who, where, and the token and message it is tied to. */
export type LiveTurn = {
  userId: string
  sessionId: string
  teamId: string
  turnKey: string
  jti: string
  mintedAt: number
  messageId: string
}

/** The conversation, the person's mark and the newest person message, read fresh. */
async function turnFacts(
  sessionId: string,
  teamId: string,
  userId: string,
  humanTurns: HumanTurnStore,
): Promise<Omit<TurnFacts, 'caller'>> {
  const [conversation, mark, [last]] = await Promise.all([
    agentConversations().findOne(
      { sessionId, teamId },
      { projection: { runtimeMigration: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
    ),
    humanTurns.turn(sessionId, userId),
    agentMessages()
      .find({ sessionId, role: 'user' }, { projection: { messageId: 1, metadata: 1 } })
      .sort({ index: -1 })
      .limit(1)
      .toArray(),
  ])

  return {
    conversation: conversation
      ? {
          activeTurnKey: conversation.claudeCodePreviewContext?.activeTurnKey,
          movedAt: conversation.runtimeMigration?.movedAt,
        }
      : null,
    mark,
    last,
  }
}

/**
 * The turn a call was sent from still holds: the same token and the same message of the person,
 * still tied together, and still the conversation's active turn on its current runtime.
 */
export function callTurnHolds(turn: LiveTurn, facts: Omit<TurnFacts, 'caller'>): boolean {
  return (
    facts.mark?.messageId === turn.messageId && turnAuthorized(turn, { ...facts, caller: turn })
  )
}

/** Reads the facts again from the database each time, so a wait in between never goes stale. */
export async function authorizedTurn(
  ctx: PreviewToolContext,
  humanTurns: HumanTurnStore = mongoHumanTurnStore(),
): Promise<LiveTurn | null> {
  const caller = currentRuntimeCaller()

  if (!caller) return null
  const facts = await turnFacts(ctx.sessionId, ctx.teamId, ctx.userId, humanTurns)

  if (!ctx.turnKey || !facts.mark || !turnAuthorized(ctx, { ...facts, caller })) return null

  return {
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    teamId: ctx.teamId,
    turnKey: ctx.turnKey,
    jti: caller.jti,
    mintedAt: caller.mintedAt,
    messageId: facts.mark.messageId,
  }
}

/** The turn a call was sent from, checked again in the database, from any replica. */
export async function turnStillLive(
  turn: LiveTurn,
  humanTurns: HumanTurnStore = mongoHumanTurnStore(),
): Promise<boolean> {
  return callTurnHolds(turn, await turnFacts(turn.sessionId, turn.teamId, turn.userId, humanTurns))
}
