// Provider settings both ends of a Gemini Live session agree on: the app opens the socket, and
// the server may mint the token that locks the same setup. Changing one side alone would leave
// the other locking a different model.
export const GEMINI_LIVE_MODEL = 'models/gemini-live-1'

/** Long enough for a capped session plus its reconnects; the token is reused to resume. */
export const GEMINI_LIVE_TOKEN_MS = 2 * 60 * 60_000
/** Time to open the first connection with a fresh token. */
export const GEMINI_LIVE_NEW_SESSION_MS = 60_000

/**
 * Audio out, with the context compressed as it grows, so a session with the screen does not end
 * at the provider's two-minute audio and video limit; and resumable, so a dropped connection or
 * a GoAway carries on in the same session. Both sides are transcribed for the panel's caption.
 */
export const GEMINI_LIVE_SETUP = Object.freeze({
  model: GEMINI_LIVE_MODEL,
  generationConfig: { responseModalities: ['AUDIO'] },
  contextWindowCompression: { slidingWindow: {} },
  sessionResumption: {},
  inputAudioTranscription: {},
  outputAudioTranscription: {},
})

export function geminiLiveTokenBody(now: number) {
  return {
    uses: 1,
    newSessionExpireTime: new Date(now + GEMINI_LIVE_NEW_SESSION_MS).toISOString(),
    expireTime: new Date(now + GEMINI_LIVE_TOKEN_MS).toISOString(),
    bidiGenerateContentSetup: GEMINI_LIVE_SETUP,
  }
}
