import { pickedChoice, saveLiveCallPicks, savedLiveCallPicks } from '../realtime-contract'
import { changeBotArea, readBotArea } from '../use-bot-voice-areas'

import { inTurn } from './in-turn'

import type { Live } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { RelayCallRequest } from '../relay-contract'
import type { RealtimeOptions } from '../realtime-contract'

type Provider = RelayCallRequest['provider']

/** The voice the next call uses: the Bot's own, or the person's usual one where it has none. */
export function nextVoice(userId: string, options: RealtimeOptions, live: Live | undefined) {
  if (live?.choice) return live.choice.voice
  const picks = savedLiveCallPicks(userId)

  return pickedChoice(options, picks.provider === options.provider ? picks : {}).voice
}

/** Keeps another usual voice on this computer; the rest of what the person picked stays. */
export function keepUsualVoice(userId: string, options: RealtimeOptions, voice: string) {
  const picks = savedLiveCallPicks(userId)
  const { model } = pickedChoice(options, picks.provider === options.provider ? picks : {})

  saveLiveCallPicks(userId, { ...picks, provider: options.provider, model, voice })
}

/**
 * Keeps another voice as the Bot's own, over the choice as it is saved now: only the voice changes.
 * A choice that moved to another provider meanwhile, or a save made in between, is never overwritten.
 */
export function keepBotVoice(
  userId: string,
  teamId: string,
  botId: string,
  provider: Provider,
  voice: string,
) {
  return inTurn(teamId, botId, async () => {
    const { value, revision } = await readBotArea(userId, teamId, 'live', botId)

    if (value.choice?.provider !== provider) throw new Error('The live voice changed elsewhere')
    if (value.choice.voice === voice) return
    await changeBotArea(userId, teamId, 'live', botId, {
      value: { ...value, choice: { ...value.choice, voice } },
      ifRevision: revision,
    })
  })
}
