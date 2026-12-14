import { randomUUID } from 'node:crypto'

import { createBot } from '@/lib/agent/bots'

import { inheritConnectionPolicies } from './connection-policy-store'
import { holdAsVoiceBorn, voiceMarked } from './voice/relay/origin'

import type { NewBot } from '@/lib/agent/bots'

/** A Bot an agent makes with create_bot starts with that agent's connection choices. */
export async function createBotFromMaker(
  maker: { sessionId: string } | null | undefined,
  userId: string,
  teamId: string,
  bypass: boolean,
  bot: NewBot,
) {
  const sessionId = randomUUID()

  if (maker) await inheritConnectionPolicies(teamId, maker.sessionId, sessionId, userId)

  // Read first: when it cannot be told whether its maker is on a voice turn, no Bot is made.
  const held = 'sessionId' in bot.source && (await voiceMarked(bot.source.sessionId))
  const made = await createBot(userId, teamId, bypass, bot, sessionId)

  // A Bot made by a turn started from a live call is held as that turn is (voice/relay/origin.ts).
  if (held) await holdAsVoiceBorn(sessionId)

  return made
}
