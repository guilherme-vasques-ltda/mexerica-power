import type { ChatMessage } from '../api/mexerica-client'
import type { StreamTurnState } from '../panel/chat-stream'

/** How long another server may take to go on with the answer. */
export const HAND_OVER_MS = 30_000

export const wasHandedOver = (state: StreamTurnState) =>
  state.terminal === 'paused' && state.pauseReason === 'shutdown'

/** Whether the last message is an answer with more than what had arrived before the hand-over. */
export function answeredSince(state: StreamTurnState, messages: ChatMessage[]): boolean {
  const last = messages.at(-1)

  if (last?.role !== 'assistant') return false
  const text = last.parts
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')

  return text.trim() !== state.text.trim()
}
