import { voiceRequest } from './voice-request.ts'

/** Which cost: the person's month, their monthly cap, or one Bot's month. */
export type VoiceCostTarget = { cap: number | null } | { botId: string } | Record<string, never>

/** Voice cost (MEP-947): the month on the person's own keys, the cap they set, a Bot's month. */
export const voiceCostChannels = {
  'mexerica:voiceCost': async (_e: unknown, target: VoiceCostTarget = {}) => {
    if ('botId' in target)
      return voiceRequest('GET', `/mexerica-voice/cost/bots/${encodeURIComponent(target.botId)}`)
    if ('cap' in target)
      return voiceRequest('PUT', '/mexerica-voice/cost/cap', { usd: target.cap }, 200)

    return voiceRequest('GET', '/mexerica-voice/cost')
  },
}
