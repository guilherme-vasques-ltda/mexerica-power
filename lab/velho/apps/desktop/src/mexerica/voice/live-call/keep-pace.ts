import { changeBotArea, readBotArea } from '../use-bot-voice-areas'

import { inTurn } from './in-turn'

import type { Live, Pace } from '../../../../shared/mexerica/voice/bot-voice-areas'

/** Whether a pace picked on a call has a saved choice of the Bot to go into. */
export const keepsPace = (live: Live | undefined) => live?.choice?.provider === 'openai'

/**
 * Keeps a pace the call already took as the Bot's own, over the choice as it is saved now: only the
 * pace changes, and a save made elsewhere in between is refused, never overwritten.
 */
export function keepPace(userId: string, teamId: string, botId: string, pace: Pace) {
  return inTurn(teamId, botId, async () => {
    const { value, revision } = await readBotArea(userId, teamId, 'live', botId)

    if (!value.choice || !keepsPace(value) || value.choice.pace === pace) return
    await changeBotArea(userId, teamId, 'live', botId, {
      value: { ...value, choice: { ...value.choice, pace } },
      ifRevision: revision,
    })
  })
}
