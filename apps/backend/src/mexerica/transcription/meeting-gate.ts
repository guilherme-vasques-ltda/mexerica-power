// The person's meetings switch (MEP-944). A meeting's text is live, from the meeting provider, not
// from the transcription queue, so picking Mamute or Deepgram does not change it; turning meetings
// off keeps the person's Bot out of meetings. When it joins, everyone is still told, as always.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { preferenceOf } from './preferences'

import type { TranscriptionPreference } from './preferences'

/** Throws when the person turned meetings off; nothing changes for anyone who did not. */
export async function assertMeetingTranscription(
  userId: string,
  read: (userId: string) => Promise<TranscriptionPreference> = preferenceOf,
  enabled = config.mexericaTranscription.enabled,
): Promise<void> {
  if (!enabled) return
  if (!(await read(userId)).sources.meetings) {
    throw new AppError(
      403,
      'meeting_transcription_off',
      'Meeting transcription is turned off in your settings',
    )
  }
}
