// Whether the bot reacts and uses emoji for one person: the server flag and their choice.
// A read that fails keeps the bot quiet rather than guess the person wanted emoji.
import { config } from '@/config'

import { mongoReactionPreferenceStore } from './preference-store'

import type { ReactionPreferenceStore } from './preference-store'

export type ReactionSettingsDeps = {
  enabled: () => boolean
  store: ReactionPreferenceStore
}

const liveDeps = (): ReactionSettingsDeps => ({
  enabled: () => config.mexericaReactions.enabled,
  store: mongoReactionPreferenceStore(),
})

/** off: the server has no reactions; quiet: the person turned the bot's off; on: the bot reacts. */
export type BotReactionMode = 'off' | 'quiet' | 'on'

export async function botReactionMode(
  userId: string,
  deps: ReactionSettingsDeps = liveDeps(),
): Promise<BotReactionMode> {
  if (!deps.enabled()) return 'off'
  const on = await deps.store.botReactions(userId).catch(() => false)

  return on ? 'on' : 'quiet'
}

/** A turn's mode: the bot's owner turns it off for every turn, the person driving it for theirs. */
export async function turnReactionMode(
  ownerUserId: string,
  actorUserId: string,
  deps?: ReactionSettingsDeps,
): Promise<BotReactionMode> {
  const owner = await botReactionMode(ownerUserId, deps)

  if (owner !== 'on' || actorUserId === ownerUserId) return owner

  return botReactionMode(actorUserId, deps)
}
