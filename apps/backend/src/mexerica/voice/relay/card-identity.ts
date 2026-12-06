/**
 * What an agent's permission request asks, as the agent asked it: its title and its input, kept
 * by wait id when the wait is registered. The wait itself keeps only the call id, and the turn's
 * frames can be rewritten after, so voice reads and allows only what is kept here. A copy, frozen:
 * nothing changes it later. A request without the tool's own name or without its input is not
 * kept: voice cannot tell what it runs, so the app answers it. Kept in memory on the server that runs the turn; a call elsewhere
 * finds nothing and leaves the card to the app. The memory has a ceiling: a card voice could not
 * read whole is not kept, and past the most cards the oldest goes, so its card stays in the app.
 */

import { REDACTED_MAX } from './redact'

export type CardIdentity = {
  readonly tool: string
  readonly title: string
  readonly input: unknown
}

/** Past the longest permission wait, so a pending wait is never forgotten. */
const KEEP_MS = 10 * 60_000
const MAX_CARDS = 1_000
const MAX_INPUT_CHARS = 16_384
const cards = new Map<string, CardIdentity & { at: number }>()

const frozen = (value: unknown): unknown => {
  if (value && typeof value === 'object') Object.values(value).forEach(frozen)

  return Object.freeze(value)
}

export function rememberPermissionCard(
  waitId: string,
  toolCall: { title: string; name?: string; rawInput?: unknown },
  now = Date.now(),
): void {
  forgetOld(now)
  cards.delete(waitId)
  const { name, rawInput } = toolCall

  if (!name || rawInput === undefined || toolCall.title.length > REDACTED_MAX.card) return
  try {
    const input = structuredClone(rawInput)

    if (JSON.stringify(input).length > MAX_INPUT_CHARS) return

    for (const id of cards.keys()) {
      if (cards.size < MAX_CARDS) break
      cards.delete(id)
    }
    cards.set(waitId, { tool: name, title: toolCall.title, input: frozen(input), at: now })
  } catch {
    cards.delete(waitId)
  }
}

function forgetOld(now: number) {
  for (const [id, card] of cards) {
    if (now - card.at <= KEEP_MS) break
    cards.delete(id)
  }
}

export function permissionCard(waitId: string, now = Date.now()): CardIdentity | undefined {
  forgetOld(now)
  const card = cards.get(waitId)

  return card && { tool: card.tool, title: card.title, input: card.input }
}
