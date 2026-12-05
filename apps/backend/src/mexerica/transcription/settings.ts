import { z } from 'zod'

/** Which received media a bot sends to be transcribed, and from whom. */
export const TRANSCRIPTION_MEDIA = ['audio', 'video'] as const
export type TranscriptionMedia = (typeof TRANSCRIPTION_MEDIA)[number]

/** `marked`: only contacts the owner marked, the ones the bot acts on; `all`: every admitted chat. */
export const TRANSCRIPTION_CONTACTS = ['marked', 'all'] as const
export type TranscriptionContacts = (typeof TRANSCRIPTION_CONTACTS)[number]

export type BotTranscriptionSettings = {
  audio: boolean
  video: boolean
  contacts: TranscriptionContacts
}

/** Off for both kinds: no media of a bot leaves this server until its owner turns one on. */
export const DEFAULT_TRANSCRIPTION_SETTINGS: BotTranscriptionSettings = {
  audio: false,
  video: false,
  contacts: 'marked',
}

export const transcriptionSettingsBody = z
  .object({
    audio: z.boolean().optional(),
    video: z.boolean().optional(),
    contacts: z.enum(TRANSCRIPTION_CONTACTS).optional(),
  })
  .strict()

/**
 * Saved settings, each missing or invalid value read as its default and unknown fields ignored.
 * Kept beside the WhatsApp settings, not in them: an older server reads those with a strict schema.
 */
export function readTranscriptionSettings(stored: unknown): BotTranscriptionSettings {
  const value: Partial<BotTranscriptionSettings> = {}
  const record = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {}
  const shape = transcriptionSettingsBody.shape

  for (const name of Object.keys(
    DEFAULT_TRANSCRIPTION_SETTINGS,
  ) as (keyof BotTranscriptionSettings)[]) {
    const parsed = shape[name].safeParse(record[name])

    if (parsed.success && parsed.data !== undefined) Object.assign(value, { [name]: parsed.data })
  }

  return { ...DEFAULT_TRANSCRIPTION_SETTINGS, ...value }
}

/** Whether a received media kind may leave this server for the provider under these settings. */
export function transcribes(settings: BotTranscriptionSettings, media: TranscriptionMedia) {
  return settings[media]
}
