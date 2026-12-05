// Whether the turn answers the person themselves: the newest message of the conversation is the
// one they sent from the app with their own session (see human-turn.ts), and its record says it
// was typed by them in a Mexerica app. Another agent's message, an agent's run, a Slack or Discord
// author, a bot's token or the person's own CLI token is not.
import { agentMessages } from '@/lib/agent/db/shared'

import { mongoHumanTurnStore } from './human-turn'

import type { HumanTurnStore } from './human-turn'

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

export async function personTypedLastMessage(
  sessionId: string,
  userId: string,
  humanTurns: HumanTurnStore = mongoHumanTurnStore(),
): Promise<boolean> {
  const [[last], human] = await Promise.all([
    agentMessages()
      .find({ sessionId, role: 'user' }, { projection: { messageId: 1, metadata: 1 } })
      .sort({ index: -1 })
      .limit(1)
      .toArray(),
    humanTurns.messageId(sessionId, userId),
  ])

  return isHumanTurn(last, human, userId)
}
