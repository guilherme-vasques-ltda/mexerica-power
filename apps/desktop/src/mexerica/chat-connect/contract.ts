import type { CatalogCapabilities } from '../composio/contract'

/** The Mexerica Plugins card a question asks for: a service slug from the search, or none. */
export type ChatConnectCard = { service?: string }

/** The connection the card made, who it names, and what the person allows them to do. */
export type ChatConnectAnswer = {
  sessionId: string
  requestId: string
  connection: string
  botIds: string[]
}

/** What the server verified and told the bot. */
export type ChatConnectAnswered = { connection: string; bots: string[]; forThisBot: boolean }

const SLUG = /^[a-z0-9_-]{1,100}$/u
const KEY = /^(?:composio:[0-9a-f]{24}|mcp:[0-9a-f]{24}(?::[0-9a-f]{64})?)$/u

/** The most Bots one answer names, as the server accepts it. */
export const MAX_CARD_BOTS = 20

/** The first card version the app answers itself: the server checks and publishes the answer. */
export const CHAT_CONNECT_VERSION = 2

export function chatConnectReady(capabilities: CatalogCapabilities | undefined): boolean {
  return (capabilities?.chatConnect ?? 0) >= CHAT_CONNECT_VERSION
}

/** The first version whose answer also selects a team MCP server for the Bots enabled. */
export const CHAT_CONNECT_MCP_VERSION = 3

export function chatConnectMcpReady(capabilities: CatalogCapabilities | undefined): boolean {
  return (capabilities?.chatConnect ?? 0) >= CHAT_CONNECT_MCP_VERSION
}

/**
 * The card a decision asks to draw, read as the server writes it: a `preference` question with
 * `mexericaConnect`. Anything else, or a shape this app does not know, is a plain question.
 */
export function parseChatConnectCard(input: unknown): ChatConnectCard | null {
  if (!input || typeof input !== 'object') return null
  const { category, mexericaConnect: card } = input as Record<string, unknown>

  if (category !== 'preference' || !card || typeof card !== 'object' || Array.isArray(card))
    return null
  const keys = Object.keys(card)
  const { service } = card as { service?: unknown }

  if (keys.some((key) => key !== 'service')) return null
  if (service === undefined) return {}

  return typeof service === 'string' && SLUG.test(service) ? { service } : null
}

/** The connection a catalog connection is, as the Bot permissions and the card's answer name it. */
export { catalogConnectionKey } from '../../../shared/mexerica/bot-access.ts'

/** Whether a permission row is this team MCP server: by its id, or its query profile's version. */
export const isMcpConnectionOf = (id: string, key: string) =>
  key === `mcp:${id}` || key.startsWith(`mcp:${id}:`)

export function parseChatConnectAnswered(value: unknown): ChatConnectAnswered {
  const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : null

  if (
    typeof body?.connection !== 'string' ||
    !KEY.test(body.connection) ||
    !Array.isArray(body.bots) ||
    !body.bots.every((bot) => typeof bot === 'string') ||
    typeof body.forThisBot !== 'boolean'
  ) {
    throw new Error('Invalid connect card answer')
  }

  return { connection: body.connection, bots: body.bots, forThisBot: body.forThisBot }
}

type BotRow = {
  sessionId: string
  title: string
  avatar?: string
  kind?: string
  isOwner?: boolean
  parentSessionId?: string
  credentialSource?: { sessionId: string }
  triggerRun?: unknown
}

/**
 * The Bots the card offers: the person's own, never a Task, a channel or a trigger run. The Bot this
 * chat runs as comes first and is the one chosen at first; nothing else is chosen for them.
 */
export function chatConnectBots(
  rows: readonly BotRow[],
  sessionId: string,
  isBot: (row: BotRow) => boolean,
): { bots: { id: string; title: string }[]; thisBot: string | null } {
  const here = rows.find((row) => row.sessionId === sessionId)
  const thisBot = here?.credentialSource?.sessionId ?? sessionId
  const bots = rows
    .filter(
      (row) =>
        isBot(row) &&
        row.isOwner !== false &&
        !row.parentSessionId &&
        !row.credentialSource &&
        !row.triggerRun,
    )
    .map((row) => ({ id: row.sessionId, title: row.title }))
    .toSorted((a, b) => Number(b.id === thisBot) - Number(a.id === thisBot))

  return { bots, thisBot: bots.some((bot) => bot.id === thisBot) ? thisBot : null }
}
