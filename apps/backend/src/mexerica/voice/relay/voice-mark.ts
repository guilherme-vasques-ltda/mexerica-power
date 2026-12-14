/**
 * The mark itself, as it sits on a message's metadata: what the server writes when the relay sends
 * a said request or a marked conversation hands work on, and how it is read back. Kept apart from
 * the conversation's marks (origin.ts) so that what stores a message can keep it without reaching
 * the database.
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

/**
 * The mark as the stored form of a message keeps it: whole or not at all. Keeping it gives nothing
 * to whoever wrote the message, since the mark only takes authority away.
 */
export function keptVoiceMark(metadata: unknown) {
  const origin = voiceOriginOf(metadata)

  return origin ? saidByVoice({}, origin) : {}
}
