// The recordings a Bot may hand in to be cleaned: audio of an accepted type, within the size limit.
import { AppError } from '@/lib/errors'

import { AUDIO_INPUT_MAX_BYTES, AUDIO_INPUT_TYPES } from './limits'

export const inputTooLarge = () =>
  new AppError(413, 'voice_audio_input_too_large', 'The recording is over 25 MB')

/** The recording's type, once its type and size are accepted. */
export function botRecordingCheck(file: { size: number; contentType: string | null }): string {
  const contentType = (file.contentType ?? '').split(';')[0]!.trim().toLowerCase()

  if (!AUDIO_INPUT_TYPES.includes(contentType))
    throw new AppError(
      415,
      'voice_audio_type_unsupported',
      'Only an audio recording can be cleaned',
    )
  if (file.size > AUDIO_INPUT_MAX_BYTES) throw inputTooLarge()

  return contentType
}
