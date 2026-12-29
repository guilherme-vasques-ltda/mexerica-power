// The key of the round a run starts on a person's computer (MEP-1305, MEP-1488). The server makes
// it, one per run and never from anything a client or the agent sends. It goes to that computer in
// the prompt's `_meta` and is stored once, on that run's reply, so the app there ties the round to
// the reply it is stored on and to no other.
import { randomUUID } from 'node:crypto'

import { agentMessages } from '@/lib/agent/db/shared'
import { isForeignProof } from '@/mexerica/run-proof/part'

export const TURN_PART = 'data-mexerica-turn'

const keys = new WeakMap<object, string>()

/** The key of the round this run starts, made the first time it is asked. */
export function runTurnKey(run: object): string {
  const known = keys.get(run)

  if (known) return known
  const key = randomUUID()

  keys.set(run, key)

  return key
}

const isTurnPart = (part: unknown) =>
  Boolean(part && typeof part === 'object' && (part as { type?: unknown }).type === TURN_PART)

const serverOnly = (part: unknown) => isTurnPart(part) || isForeignProof(part)

/** Parts as a client or the agent sent them: the round's key and the receipt are the server's alone to store. */
export function withoutTurnParts<T>(parts: T[]): T[] {
  return parts.some(serverOnly) ? parts.filter((part) => !serverOnly(part)) : parts
}

type Reply = { id: string; parts: unknown[] }
type Scope = { sessionId: string; userId: string }

/**
 * The messages with the run's round key on its reply, taken once. None when the run started no
 * round, or when its reply's id already names a stored message or another in the same batch.
 */
export async function withRunTurnKey<M extends Reply>(
  run: { streamId: string },
  /** `replyId`: what the reply is stored under, when that is not its stream's id. */
  { replyId = run.streamId, ...scope }: Scope & { replyId?: string },
  messages: M[],
  taken: (scope: Scope, messageId: string) => Promise<boolean> = replyIdTaken,
): Promise<M[]> {
  const turnKey = keys.get(run)
  const at = messages.findIndex((message) => message.id === replyId)

  if (!turnKey || at < 0 || messages.findLastIndex((m) => m.id === replyId) !== at) return messages
  keys.delete(run)
  if (await taken(scope, replyId).catch(() => true)) return messages

  return messages.map((message, index) =>
    index === at
      ? { ...message, parts: [...message.parts, { type: TURN_PART, data: { turnKey } }] }
      : message,
  )
}

async function replyIdTaken({ sessionId, userId }: Scope, messageId: string) {
  return Boolean(
    await agentMessages().findOne({ userId, sessionId, messageId }, { projection: { _id: 1 } }),
  )
}
