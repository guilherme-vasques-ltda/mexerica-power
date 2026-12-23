// "Where you left off" (MEP-1777): what a person who comes back to a conversation is told. Facts
// the app holds, never a summary, and nothing at all when nothing changed.

import { readableRefText } from '../entity-refs/text.ts'
import { planText } from '../bot-plan/plan.ts'

/** Shorter than this, the person still remembers. */
export const AWAY_MS = 30 * 60_000

/** How a conversation was when the person last looked at it, kept on this device. */
export type Visit = {
  at: number
  /** The last message that was whole by then. */
  last?: string
  /** The questions that were open when the card was dismissed. */
  dismissed?: string
}

/** A return after long enough: the visit before it, and when it happened. */
export type Arrival = { visit: Visit; now: number }

export type SeenMessage = { id: string; at: number; mine: boolean; text: string }

export type Brief = {
  /** The person's own last request, in their words: cut short, with secrets hidden. */
  asked?: string
  /** What arrived since, oldest first. */
  fresh: string[]
  /** Earlier ones are not loaded, so there may be more than these. */
  more: boolean
  /** The questions and approvals waiting for the person. */
  asks: number
}

/** A clock set back gives a negative time away: not a return. */
export const isReturn = (visit: Visit | undefined, now: number): visit is Visit =>
  visit !== undefined && now - visit.at >= AWAY_MS

/** Which questions are open, whatever their order. */
export const asksKey = (ids: readonly string[]) => [...ids].sort((a, b) => (a < b ? -1 : 1)).join()

/** The last message the person saw whole: a reply still being written is not. */
export function lastWhole(messages: readonly SeenMessage[], writing: boolean): string | undefined {
  const last = messages.at(-1)

  return writing && last && !last.mine ? messages.at(-2)?.id : last?.id
}

/** Where the messages the person has not seen start. */
function freshFrom(visit: Visit, messages: readonly SeenMessage[]): number {
  const seen = messages.findIndex(({ id }) => id === visit.last)

  if (seen >= 0) return seen + 1
  // It was rewound, deleted or is not loaded: only the time is left to tell.
  const later = messages.findIndex(({ at }) => at > visit.at)

  return later >= 0 ? later : messages.length
}

export function briefOf(
  { visit, now }: Arrival,
  messages: readonly SeenMessage[],
  asks: readonly string[],
  hasEarlier: boolean,
): Brief | null {
  const own = messages.findLastIndex(({ mine }) => mine)
  const asked = messages[own]

  // Written after coming back, or a moment before on another device: they know where they are.
  if (asked && now - asked.at < AWAY_MS) return null
  const start = Math.max(freshFrom(visit, messages), own + 1)
  const fresh = messages.slice(start).map(({ id }) => id)

  if (!fresh.length && (!asks.length || visit.dismissed === asksKey(asks))) return null

  const text = asked && planText(readableRefText(asked.text))

  return {
    ...(text ? { asked: text } : {}),
    fresh,
    more: start === 0 && hasEarlier,
    asks: asks.length,
  }
}
