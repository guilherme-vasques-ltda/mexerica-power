import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'

import type { VoiceProvider } from './capabilities'
import type { AuthVariables } from '@/middleware/auth'

/**
 * The longest recording one request may carry: OpenAI's own 25 MB upload limit, the same as the
 * server's dictation. Google takes the audio inside JSON as Base64, capped at 20 MB in all, so it
 * takes less. The apps record far below it: ten minutes of Opus is about 2 MB.
 */
export const TRANSCRIPTION_MAX_AUDIO_BYTES = 25 * 1024 * 1024
const GOOGLE_MAX_AUDIO_BYTES = 14 * 1024 * 1024

/** Spelling hints, at most this long, so a request cannot grow the provider call. */
export const TRANSCRIPTION_MAX_PROMPT_CHARS = 500

/** The recordings the apps make, by type and by file name; a provider reads the format from both. */
const AUDIO_TYPES: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
}
const EXTENSION_TYPES: Record<string, string> = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
}

export type Recording = { bytes: Uint8Array<ArrayBuffer>; type: string; extension: string }

/**
 * The audio type of an upload. A sound-only WebM or MP4 may be labelled as video, and some clients
 * label nothing: then the file name says which it is.
 */
function audioType(file: File): string | undefined {
  const type = file.type
    .split(';')[0]!
    .trim()
    .toLowerCase()
    .replace(/^video\//u, 'audio/')

  if (AUDIO_TYPES[type]) return type
  if (type && type !== 'application/octet-stream' && type !== 'audio/') return undefined
  const extension = /\.([a-z0-9]+)$/iu.exec(file.name)?.[1]?.toLowerCase()

  return extension ? EXTENSION_TYPES[extension] : undefined
}

/**
 * Only a recording in a format the providers read, and only up to the provider's limit: checked by
 * its size and type, without reading it.
 */
export function recordingChecked(
  file: unknown,
  provider: VoiceProvider,
): { file: File; type: string; extension: string } {
  if (!(file instanceof File)) throw new AppError(400, 'invalid_input', 'file is required')
  const type = audioType(file)

  if (!type) {
    throw new AppError(415, 'voice_audio_invalid', 'This recording format is not supported')
  }
  if (file.size === 0) throw new AppError(400, 'invalid_input', 'The recording is empty')
  const max = provider === 'google' ? GOOGLE_MAX_AUDIO_BYTES : TRANSCRIPTION_MAX_AUDIO_BYTES

  if (file.size > max) {
    throw new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
  }

  return { file, type, extension: AUDIO_TYPES[type]! }
}

/** A checked recording, read into memory. */
export async function recordingOf(file: unknown, provider: VoiceProvider): Promise<Recording> {
  const checked = recordingChecked(file, provider)

  return {
    bytes: new Uint8Array(await checked.file.arrayBuffer()),
    type: checked.type,
    extension: checked.extension,
  }
}

/**
 * Counted per person before the upload is read, so no one can make the server read recordings
 * without limit, with or without a key.
 */
export const transcriptionQuotaFor = (
  stt: boolean,
  reserve: (userId: string) => Promise<boolean>,
) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!stt) throw new AppError(404, 'not_found', 'Voice to text is not available')
    if (!(await reserve(c.get('userId')))) {
      throw new AppError(
        429,
        'voice_transcription_limited',
        'Too many voice-to-text requests; try again later',
      )
    }
    await next()
  })

/** Refuses an upload above the largest recording before it is read. */
export const transcriptionBodyLimit = bodyLimit({
  maxSize: TRANSCRIPTION_MAX_AUDIO_BYTES + 64 * 1024,
  onError: () => {
    throw new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
  },
})

export function transcriptionPrompt(value: unknown): string | undefined {
  const prompt = typeof value === 'string' ? value.trim() : ''

  return prompt ? prompt.slice(0, TRANSCRIPTION_MAX_PROMPT_CHARS) : undefined
}
