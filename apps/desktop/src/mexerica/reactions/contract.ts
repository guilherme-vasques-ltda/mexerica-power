/** What the server announces for emoji reactions. An old server, or one with them off, announces nothing. */
export type ReactionCapabilities = {
  /** People react to messages, and reactions show under them. */
  reactions: boolean
  /** Each person can turn the bot's reactions and emoji off. */
  botReactionsSetting: boolean
}

export const NO_REACTION_CAPABILITIES: ReactionCapabilities = {
  reactions: false,
  botReactionsSetting: false,
}

/** The person's choice: on unless they turned the bot's reactions and emoji off. */
export type BotReactionsPreference = { botReactions: boolean }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Only `true` turns a part on: a missing key, an old server or a strange answer leaves it off. */
export function parseReactionCapabilities(value: unknown): ReactionCapabilities {
  const body = record(value)

  return {
    reactions: body?.reactions === true,
    botReactionsSetting: body?.reactions === true && body.botReactionsSetting === true,
  }
}

/** Only `false` is off: the bot reacts unless the person said otherwise. */
export function parseBotReactionsPreference(value: unknown): BotReactionsPreference {
  return { botReactions: record(value)?.botReactions !== false }
}
