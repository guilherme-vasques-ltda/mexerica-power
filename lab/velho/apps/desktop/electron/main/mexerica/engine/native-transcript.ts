import { createHash } from 'node:crypto'

import type { EngineTool, Turn } from './turn.ts'

export type NativeMessage = Readonly<{ role: 'user' | 'assistant'; text: string }>
export type NativeTranscript = {
  scope: string
  mode: 'compatible' | 'unsafe' | 'native' | 'blocked'
  messages: NativeMessage[]
  authority?: string
}

const maxTurns = 16

export const nativeTranscriptBytes = 64 * 1024

export function nativeTranscriptScope(
  revision: string,
  model: string,
  baseUrl: string,
  turn: Turn,
  tools: readonly EngineTool[],
) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        revision,
        model,
        baseUrl,
        turn.conversation,
        turn.access?.team,
        turn.access?.chat,
        turn.systemPrompt,
        tools.map(({ name, description, parameters }) => [name, description, parameters]),
      ]),
    )
    .digest('hex')
}

export function transcriptNext(
  previous: readonly NativeMessage[],
  user: string,
  assistant: string,
) {
  const messages = [
    ...previous,
    { role: 'user', text: user },
    { role: 'assistant', text: assistant },
  ]
  const pairBytes = (at: number) =>
    Buffer.byteLength(messages[at].text) + Buffer.byteLength(messages[at + 1].text)
  let size = 0
  let start = messages.length

  if (!user.trim() || !assistant.trim() || pairBytes(messages.length - 2) > nativeTranscriptBytes)
    return
  while (start > 0 && messages.length - start < maxTurns * 2) {
    const next = size + pairBytes(start - 2)

    if (next > nativeTranscriptBytes) break
    start -= 2
    size = next
  }

  return messages.slice(start) as NativeMessage[]
}
