// The text of the person's message a turn answers, to check a proposed date against it (MEP-461).
import { agentMessages } from '@/lib/agent/db/shared'

export async function askedText(turn: { sessionId: string; messageId: string }): Promise<string> {
  const message = await agentMessages().findOne(
    { sessionId: turn.sessionId, messageId: turn.messageId },
    { projection: { parts: 1 } },
  )

  return ((message?.parts ?? []) as { type?: string; text?: unknown }[])
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    .join('\n')
}
