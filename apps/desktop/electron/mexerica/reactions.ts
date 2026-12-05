import {
  NO_REACTION_CAPABILITIES,
  parseBotReactionsPreference,
  parseReactionCapabilities,
} from '../../src/mexerica/reactions/contract.ts'
import { callJson } from '../agent/http.ts'

import type { ReactionCapabilities } from '../../src/mexerica/reactions/contract.ts'

/** What the server announces; an old server, or any failure, turns reactions off. */
export async function readReactionCapabilities(): Promise<ReactionCapabilities> {
  try {
    return parseReactionCapabilities(
      await callJson('GET', '/agent/mexerica-reactions/capabilities'),
    )
  } catch {
    return NO_REACTION_CAPABILITIES
  }
}

/** The reaction IPC channels, spread into the app's (main.ts). */
export const reactionChannels = {
  'agent:mexericaReactionCapabilities': () => readReactionCapabilities(),
  'agent:mexericaBotReactions': async () =>
    parseBotReactionsPreference(await callJson('GET', '/agent/mexerica-reactions/preference')),
  'agent:mexericaSetBotReactions': async (_e: unknown, on: boolean) =>
    parseBotReactionsPreference(
      await callJson('PUT', '/agent/mexerica-reactions/preference', { botReactions: on }),
    ),
}
