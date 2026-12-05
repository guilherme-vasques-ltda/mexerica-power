// Whether the turn answers the person themselves: the newest message of the conversation is one
// they typed in a Mexerica app, signed in as themselves. Another agent's message, a Slack or
// Discord author, a bot's token or the person's own CLI token is not.
import { agentMessages } from '@/lib/agent/db/shared'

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

export async function personTypedLastMessage(sessionId: string, userId: string): Promise<boolean> {
  const [last] = await agentMessages()
    .find({ sessionId, role: 'user' }, { projection: { metadata: 1 } })
    .sort({ index: -1 })
    .limit(1)
    .toArray()

  return typedByPerson(last?.metadata, userId)
}
