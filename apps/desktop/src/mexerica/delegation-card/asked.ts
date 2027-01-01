import { createContext } from 'react'

import type { Message } from '../../components/agent/panel/model.ts'
import type { BergaRequest } from '../berga/contract.ts'

const MAX_CHARS = 80

/** The start of what the person asked before a reply, in one line. */
export function askedBefore(messages: readonly Message[], replyId: string): string | undefined {
  const reply = messages.findIndex((message) => message.id === replyId)

  for (const message of messages.slice(0, Math.max(reply, 0)).toReversed()) {
    if (message.role !== 'user' || message.turnOrigin === 'autonomous') continue
    const words = message.parts
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join(' ')
      .replace(/\s+/gu, ' ')
      .trim()

    if (words)
      return words.length > MAX_CHARS
        ? `${words.slice(0, MAX_CHARS).replace(/\s\S*$/u, '')}…`
        : words
  }

  return undefined
}

/** What the person asked, for the cards of the reply that answers it. */
export const AskedContext = createContext<string | undefined>(undefined)

/** The request's own name; the one the server makes from its first part gives way to what was asked. */
export function requestName({ title, steps }: BergaRequest, asked: string | undefined): string {
  const first = steps[0]?.title ?? ''
  const made = steps.length > 1 ? `${first} (+${String(steps.length - 1)})` : first

  return title && title !== made ? title : (asked ?? title)
}
