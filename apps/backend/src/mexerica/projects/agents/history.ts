// What a cited Agent is shown of the project's conversation (MEP-2961): only what people and Agents
// said there, as text. No tool output, attachment, card or removed message, secrets covered before
// the cut, and taken once per message so no cited Agent reads another's answer to it.
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { redactSecrets } from '@/lib/secrets/scan'

export const HISTORY = { messages: 20, each: 1500, total: 8000 } as const

const textOf = (parts: unknown) =>
  (Array.isArray(parts) ? (parts as { type?: unknown; text?: unknown }[]) : [])
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    .join('\n')
    .trim()

export async function conversationSoFar(
  botId: string,
  userId: string,
  without: string,
): Promise<string> {
  const rows = await agentMessages()
    .find(
      { sessionId: botId, userId, messageId: { $ne: without } },
      { projection: { role: 1, parts: 1, metadata: 1 } },
    )
    .sort({ index: -1 })
    .limit(HISTORY.messages * 2)
    .toArray()
  const lines: string[] = []
  let room: number = HISTORY.total

  for (const row of rows) {
    const metadata = parseMessageMetadata(row.metadata)
    const cited = metadata?.projectCited ? metadata.sender.displayName : undefined
    const person = row.role === 'user' && (!metadata || metadata.sender.type === 'user')
    const text = textOf(row.parts)

    if (!text || !(cited || person || row.role === 'assistant')) continue
    const safe = (await redactSecrets(text)).redacted.slice(0, HISTORY.each)
    const line = JSON.stringify({
      from: cited ?? (person ? 'the person' : 'the Agent of the project'),
      said: safe,
    })

    if (line.length > room || lines.length >= HISTORY.messages) break
    room -= line.length + 1
    lines.unshift(line)
  }

  return lines.join('\n')
}
