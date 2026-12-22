// Whose request a prompt is, told to the person's own computer (MEP-1735). Their app may use the AI
// key of their terminal, which spends their money, only for what they asked themselves: a message
// of theirs or an automation of theirs. Whatever has another author, or none known, gets no mark.
import { fromOwner } from '@/lib/agent/db/channel-notes'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

export const OWN_REQUEST_META = 'ai.mexerica/ownRequest'

type Input = { metadata?: unknown; actorUserId?: string }

type Turn = {
  userId: string
  actorUserId?: string
  endpoint: { local?: unknown }
}

/** Whether one message is the person's own, by what the server recorded of its author. */
export function isOwnMessage({ metadata, actorUserId }: Input, ownerId: string): boolean {
  if (actorUserId && actorUserId !== ownerId) return false
  const parsed = parseMessageMetadata(metadata)

  return fromOwner(parsed, ownerId) || parsed?.askedBy === ownerId
}

/** The owner whose own request this turn is, on a computer of theirs: every message must be. */
export function ownRequestOf(turn: Turn, messages: readonly Input[]): string | undefined {
  const { userId, actorUserId = userId, endpoint } = turn

  return endpoint.local &&
    actorUserId === userId &&
    messages.length > 0 &&
    messages.every((message) => isOwnMessage(message, userId))
    ? userId
    : undefined
}

/** The same for new text to a running turn. */
export const ownSteer = (userId: string, endpoint: Turn['endpoint'], message: Input) => ({
  ownRequest: ownRequestOf({ userId, endpoint }, [message]),
})

export const ownRequestMeta = (owner: string | undefined): Record<string, unknown> =>
  owner ? { [OWN_REQUEST_META]: { v: 1, owner } } : {}

/** Told to the app, which leaves the terminal's key alone on a server that does not say it. */
export const ownRequestCapabilities = () => ({ ownRequest: 1 })
