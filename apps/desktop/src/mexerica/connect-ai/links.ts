// Which OpenCode runtimes added on this computer are Connect your AI cards, and which card.

import type { CardId } from './connectAiDraft'

export type ConnectAiLink = { instanceId: string; runtimeId: string; card: CardId }

const CARDS = new Set<string>(['maritaca', 'fireworks', 'kimi', 'glm', 'openrouter', 'other'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const RUNTIME_ID = /^\S{1,200}$/u

/** The valid links in a value read from disk or sent by a window; the rest is dropped. */
export function parseConnectAiLinks(value: unknown): ConnectAiLink[] {
  if (!Array.isArray(value)) return []
  const links: ConnectAiLink[] = []

  for (const item of value as Partial<ConnectAiLink>[]) {
    if (
      typeof item?.instanceId === 'string' &&
      UUID.test(item.instanceId) &&
      typeof item.runtimeId === 'string' &&
      RUNTIME_ID.test(item.runtimeId) &&
      typeof item.card === 'string' &&
      CARDS.has(item.card) &&
      !links.some((link) => link.instanceId === item.instanceId)
    )
      links.push({ instanceId: item.instanceId, runtimeId: item.runtimeId, card: item.card })
  }

  return links
}
