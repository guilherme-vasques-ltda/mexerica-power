// What a Bot's audio tools are and the bounds every call keeps, whatever the provider allows.

/** The audio tools a person may give their Bots; nothing that clones or designs a voice. */
export const AUDIO_TOOLS = ['speech', 'sound_effects', 'clean_audio'] as const
export type AudioTool = (typeof AUDIO_TOOLS)[number]

/** Text one speech call may read. */
export const AUDIO_SPEECH_MAX_CHARS = 2500
/** A sound effect's description. */
export const AUDIO_EFFECT_MAX_CHARS = 450
/** A sound effect's length, within what the provider takes (0.5 to 30 s). */
export const AUDIO_EFFECT_SECONDS = { min: 0.5, max: 30 } as const
/** The largest recording a Bot may hand in to be cleaned. */
export const AUDIO_INPUT_MAX_BYTES = 25 * 1024 * 1024
/** The largest audio a call may bring back. */
export const AUDIO_OUTPUT_MAX_BYTES = 25 * 1024 * 1024
/** How long the provider gets for one call. */
export const AUDIO_TIMEOUT_MS = 60_000
/** Recordings the provider cleans: audio only, by type. */
export const AUDIO_INPUT_TYPES: readonly string[] = [
  'audio/aac',
  'audio/aiff',
  'audio/x-aiff',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/opus',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/flac',
  'audio/x-flac',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
]
/** Bots one person may list by name; past it they give all their Bots. */
export const AUDIO_BOTS_MAX = 200
