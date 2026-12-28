import type { DictationHints } from './dictation-hints'
import type { Recording } from './transcription-upload'

export const GOOGLE_TRANSCRIPTION_MODEL = 'gemini-3.5-transcribe'

export function googleTranscriptionRequest(key: string, audio: Recording, hints?: DictationHints) {
  return {
    url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    init: {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GOOGLE_TRANSCRIPTION_MODEL,
        store: false,
        input: [
          {
            type: 'audio',
            data: Buffer.from(audio.bytes).toString('base64'),
            mime_type: audio.type,
          },
        ],
        ...(hints && {
          generation_config: {
            transcription_config: {
              mode: { type: 'verbatim' },
              ...(hints.language && { language_codes: [hints.language] }),
              ...(hints.vocabulary.length && { custom_vocabulary: hints.vocabulary }),
            },
          },
        }),
      }),
    },
  }
}
