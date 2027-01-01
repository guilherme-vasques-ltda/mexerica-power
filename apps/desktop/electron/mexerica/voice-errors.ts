export function voiceErrorCode(answer: unknown) {
  const error = (answer as { error?: { code?: unknown; message?: unknown } } | null)?.error

  if (error?.code === 'not_found' && error.message === 'Conversation not found')
    return 'voice_conversation_not_found'

  return typeof error?.code === 'string' ? error.code : undefined
}

export const INSECURE_SERVER =
  'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.'

export const VOICE_AUDIO_TOO_LARGE = 'The audio for this text was too large to play'

/** The only answers passed to the window; anything else from the server or a proxy is dropped,
 * since a body that echoed the request would carry the key. */
export const VOICE_ERRORS: Record<string, string> = {
  ai_consent_required: 'Confirm your AI sharing choice before using voice',
  account_deletion_pending: 'Voice cannot be used while this account is being deleted.',
  not_found: 'Voice is not available on this server',
  voice_conversation_not_found: 'Conversation not found',
  voice_key_missing: 'No key saved for this provider',
  voice_key_invalid: 'The provider did not accept this key',
  voice_key_malformed: 'This does not look like an API key',
  voice_key_checks_limited: 'Too many key checks; try again later',
  voice_provider_limited: 'The provider is limiting requests; wait a few minutes and try again',
  voice_provider_unreachable: 'Could not reach the voice provider',
  voice_choice_invalid: 'This model or voice is not offered',
  voice_reserve_invalid: 'The reserve service is not offered for these settings',
  voice_reserve_notice_required: 'Allow the reserve service again before using it',
  bot_voice_conflict: 'Voice settings changed. Read them again before saving.',
  bot_voice_invalid: 'Could not change voice settings',
  voice_provider_no_credit: 'The provider account has no credit left',
  voice_speech_limited: 'Too many read-aloud requests; try again later',
  voice_audio_too_large: VOICE_AUDIO_TOO_LARGE,
  voice_transcription_limited: 'Too many voice-to-text requests; try again later',
  voice_audio_invalid: 'This recording format is not supported',
  recording_too_large: 'The recording is too long to transcribe',
  voice_provider_refused: 'The provider refused voice to text for this key',
  transcription_key_invalid: 'The provider did not accept this key',
  transcription_key_malformed: 'This does not look like an API key',
  transcription_key_missing: 'No transcription key saved',
  transcription_key_changed: 'The key changed while it was saved',
  transcription_key_checks_limited: 'Too many key checks; try again later',
  transcription_provider_limited: 'The transcription provider is limiting requests',
  transcription_provider_unreachable: 'Could not reach the transcription provider',
  transcription_provider_unavailable: 'This transcription provider is not offered on this server',
  transcription_preference_invalid: 'This transcription choice is not valid',
  transcription_no_balance: 'The provider account has no credit left',
  voice_calls_limited: 'Too many calls in the last hour; try again later',
  voice_call_active: 'End your current call before starting another.',
  voice_model_unavailable: 'This model is not available for calls with your key',
  voice_voice_unavailable: 'This voice is not available',
  voice_no_realtime_model: 'Your key has no model for calls',
  voice_gemini_terms_required: "Accept Google's terms for Gemini calls first",
  voice_gemini_terms_changed: "Google's terms for Gemini calls changed; read them again",
  voice_relay_busy: 'The server has no room for another call; try again in a moment',
  voice_call_not_found: 'This call is no longer open',
  voice_relay_upgrade: 'Update the app to call your Bot',
  voice_audio_tools_off: 'Turn the service on in Settings > Voice first',
  voice_provider_timeout: 'The voice provider took too long',
  voice_recording_too_long: 'The recording is too long for this provider',
  voice_dictation_provider_unavailable: 'This provider is not offered for dictation on this server',
  voice_muse_terms_required: 'Accept the notice about Meta first',
  voice_muse_terms_changed: 'This notice changed; read it again',
  outside_check_needs_key: 'Save a working Gemini key first',
  research_key_invalid: 'The service did not accept this key',
  research_key_malformed: 'This does not look like an API key',
  research_key_missing: 'Save a working key for this service first',
  research_key_checks_limited: 'Too many key checks; try again later',
  research_unreachable: 'Could not check the key with the service',
  research_bots_limit: 'Too many Bots may use this service',
  image_key_invalid: 'The service did not accept this key',
  image_key_malformed: 'This does not look like an API key',
  image_key_missing: 'Save a working fal.ai key first',
  image_key_checks_limited: 'Too many key checks; try again later',
  image_unreachable: 'Could not check the key with fal.ai',
  image_not_allowed: 'This Bot may not create images',
  image_daily_limit: 'This Bot reached its images for today',
  image_no_space: "There is no room in the Bot's files",
  image_order_changed: 'This request changed; ask the Bot for a new card',
  image_order_expired: 'This card expired: nothing was sent',
  fal_not_allowed: 'This Agent may not use the fal.ai key',
  fal_key_missing: 'Save a working fal.ai key first',
  fal_daily_limit: 'This Agent reached its fal.ai requests for today',
  fal_batch_changed: 'This batch changed; look at it again',
  fal_batch_expired: 'This card expired: nothing was sent',
  voice_cost_cap_reached: 'The monthly voice cap you set was reached',
}
