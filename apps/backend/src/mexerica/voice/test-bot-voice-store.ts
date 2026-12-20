import { areaConflict } from './bot-voice-areas'
import { viewVoiceArea, voiceAreaEntry } from './bot-voice-store'

import type { BotVoiceProfile, BotVoiceStore } from './bot-voice-store'
import type { OwnedBot } from '@/mexerica/bot-storage/access'

export function memoryBotVoiceStore(
  legacy: Map<string, { teamId: string; userId: string; choice: unknown }>,
): BotVoiceStore {
  const profiles = new Map<string, BotVoiceProfile & Pick<OwnedBot, 'teamId' | 'userId'>>()
  const profile = ({ botId, teamId, userId }: OwnedBot) => {
    const row = profiles.get(botId)

    return row?.userId === userId && row.teamId === teamId ? row : null
  }

  return {
    saved: (botIds, owners) =>
      Promise.resolve(
        new Map(
          botIds.flatMap((botId) => {
            const owner = owners?.find((bot) => bot.botId === botId)
            const row = owner ? profile(owner) : owners ? null : profiles.get(botId)

            return row?.choice === undefined ? [] : [[botId, row.choice] as const]
          }),
        ),
      ),
    save: (bot, choice) => {
      legacy.set(bot.botId, { teamId: bot.teamId, userId: bot.userId, choice })
      profiles.set(bot.botId, {
        ...profile(bot),
        teamId: bot.teamId,
        userId: bot.userId,
        choice,
        updatedAt: new Date(),
        legacyRevision: crypto.randomUUID(),
      })

      return Promise.resolve()
    },
    profile: (bot) => Promise.resolve(profile(bot)),
    saveArea: (bot, area, value, ifRevision) => {
      const before = profile(bot)

      if (viewVoiceArea(before, area).revision !== ifRevision) return Promise.reject(areaConflict())
      const next = {
        ...before,
        teamId: bot.teamId,
        userId: bot.userId,
        updatedAt: before?.updatedAt ?? new Date(),
        [area]: { value, revision: crypto.randomUUID() },
      }

      profiles.set(bot.botId, next)

      return Promise.resolve({
        view: viewVoiceArea(next, area),
        before: voiceAreaEntry(before, area)?.value ?? null,
      })
    },
  }
}
