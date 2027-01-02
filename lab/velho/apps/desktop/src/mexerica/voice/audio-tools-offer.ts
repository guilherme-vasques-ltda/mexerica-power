/** The audio tools a server may let Bots use; nothing that clones or designs a voice. */
export const AUDIO_TOOLS = ['speech', 'sound_effects', 'clean_audio'] as const
export type AudioTool = (typeof AUDIO_TOOLS)[number]

/** What the server offers: the services, their tools and how many calls a Bot gets each day. */
export type AudioToolsOffer<P extends string> = {
  services: P[]
  tools: AudioTool[]
  dailyLimit: number
}

export const knownOf = <T extends string>(values: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? values.filter((entry) => value.includes(entry)) : []

/** The offer, when whole; an older server sends none and the block stays "coming soon". */
export function parseAudioToolsOffer<P extends string>(
  value: unknown,
  providers: readonly P[],
): AudioToolsOffer<P> | undefined {
  const sent = (value ?? {}) as Record<string, unknown>
  const services = knownOf(providers, sent.services)
  const tools = knownOf(AUDIO_TOOLS, sent.tools)
  const limit = sent.dailyLimit

  if (!services.length || !tools.length) return undefined
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1) return undefined

  return { services, tools, dailyLimit: limit }
}
