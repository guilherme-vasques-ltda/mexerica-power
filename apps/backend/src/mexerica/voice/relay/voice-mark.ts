/**
 * The mark on a message its owner said in a live call: that it was said, through which provider,
 * and whether the provider placed its words in time. Written by the server alone, for the apps to
 * show and for the Bot to answer for the ear. It gives and takes no permission: whoever opened the
 * call is the author of what is said in it, and a said request is worth what a typed one is.
 */

export type VoiceOrigin = { provider: string; proven: boolean }

const MARK = 'voice'

export const saidByVoice = <T extends object>(metadata: T, origin: VoiceOrigin) => ({
  ...metadata,
  [MARK]: { provider: origin.provider, proven: origin.proven },
})

/** The mark on a message's metadata, read as stored: only a whole one counts. */
export function voiceOriginOf(metadata: unknown): VoiceOrigin | undefined {
  const mark = (metadata as Record<string, unknown> | null | undefined)?.[MARK] as
    Partial<VoiceOrigin> | undefined

  return typeof mark?.provider === 'string' && typeof mark.proven === 'boolean'
    ? { provider: mark.provider, proven: mark.proven }
    : undefined
}

/** The mark as the stored form of a message keeps it: whole or not at all. */
export function keptVoiceMark(metadata: unknown) {
  const origin = voiceOriginOf(metadata)

  return origin ? saidByVoice({}, origin) : {}
}
