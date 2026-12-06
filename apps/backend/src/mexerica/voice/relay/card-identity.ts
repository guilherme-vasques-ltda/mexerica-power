/**
 * What an agent's permission request asks, as the agent asked it: its title and its input, kept
 * by wait id when the wait is registered. The wait itself keeps only the call id, and the turn's
 * frames can be rewritten after, so voice reads and allows only what is kept here. A copy, frozen:
 * nothing changes it later. Kept in memory on the server that runs the turn; a call elsewhere
 * finds nothing and leaves the card to the app.
 */

export type CardIdentity = { readonly title: string; readonly input: unknown }

/** Past the longest permission wait, so a pending wait is never forgotten. */
const KEEP_MS = 10 * 60_000
const cards = new Map<string, CardIdentity & { at: number }>()

const frozen = (value: unknown): unknown => {
  if (value && typeof value === 'object') Object.values(value).forEach(frozen)

  return Object.freeze(value)
}

export function rememberPermissionCard(
  waitId: string,
  toolCall: { title: string; rawInput?: unknown },
  now = Date.now(),
): void {
  for (const [id, card] of cards) if (now - card.at > KEEP_MS) cards.delete(id)
  try {
    const input = toolCall.rawInput === undefined ? undefined : structuredClone(toolCall.rawInput)

    cards.set(waitId, { title: toolCall.title, input: frozen(input), at: now })
  } catch {
    cards.delete(waitId)
  }
}

export function permissionCard(waitId: string): CardIdentity | undefined {
  const card = cards.get(waitId)

  return card && { title: card.title, input: card.input }
}
