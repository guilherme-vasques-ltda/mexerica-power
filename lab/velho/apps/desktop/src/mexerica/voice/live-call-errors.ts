import { t } from '../../i18n/index.ts'

/** The live voice refusals the window shows by their own text; any other code reads as a failed request. */
export const LIVE_CALL_ERROR_CODES = [
  'voice_key_missing',
  'voice_key_invalid',
  'voice_no_realtime_model',
  'voice_model_unavailable',
  'voice_voice_unavailable',
  'voice_provider_limited',
  'voice_provider_no_credit',
  'voice_choice_invalid',
  'voice_calls_limited',
  'voice_call_active',
  'not_found',
  'ai_consent_required',
  'voice_insecure_server',
  'account_deletion_pending',
  'voice_gemini_terms_required',
  'voice_gemini_terms_changed',
  'voice_relay_busy',
  'voice_relay_upgrade',
  'voice_call_not_found',
  'voice_conversation_not_found',
  'voice_cost_cap_reached',
] as const

/** The English text this app's main process gives a voice request refused during account deletion. */
export const VOICE_WHILE_DELETING = 'Voice cannot be used while this account is being deleted.'

/**
 * The English text this app's main process gives the voice refusals whose codes other requests use
 * too: only that text marks the refusal as a voice one.
 */
const SHARED_CODE_TEXT: Readonly<Record<string, string>> = {
  account_deletion_pending: VOICE_WHILE_DELETING,
  ai_consent_required: 'Confirm your AI sharing choice before using voice',
  not_found: 'Voice is not available on this server',
}

/** The voice refusal a server error toast reads in the language of the app, or undefined for another error. */
export function voiceErrorText(code: string | undefined, message: string): string | undefined {
  if (code !== undefined && Object.hasOwn(SHARED_CODE_TEXT, code)) {
    if (message !== SHARED_CODE_TEXT[code]) return undefined

    return code === 'not_found'
      ? t('Voice is not available on this server.')
      : liveCallErrorText(code)
  }
  if (code === 'voice_provider_unreachable') return liveCallErrorText(undefined)

  return code?.startsWith('voice_') && (LIVE_CALL_ERROR_CODES as readonly string[]).includes(code)
    ? liveCallErrorText(code)
    : undefined
}

/** A live voice refusal in the language of the app, by its code only. */
export function liveCallErrorText(code: string | undefined): string {
  switch (code) {
    case 'voice_key_missing':
      return t('Save a key for this provider first.')
    case 'voice_key_invalid':
      return t('The provider did not accept this key.')
    case 'voice_no_realtime_model':
      return t('Your key has no model for live calls.')
    case 'voice_model_unavailable':
      return t('This model is no longer available. Pick another one.')
    case 'voice_voice_unavailable':
      return t('This voice is no longer available. Pick another one.')
    case 'voice_choice_invalid':
      return t('This model or voice is not offered. Pick another one.')
    case 'voice_provider_limited':
      return t('The provider is limiting requests. Wait a few minutes and try again.')
    case 'voice_provider_no_credit':
      return t('Your account at this provider has no credit left. Add credit there and try again.')
    case 'voice_calls_limited':
      return t('Too many voice requests in a short time. Try again later.')
    case 'voice_call_active':
      return t('End your current call before starting another.')
    case 'not_found':
      return t('Live voice is not available on this server.')
    case 'ai_consent_required':
      return t('Accept AI sharing in Settings to use voice.')
    case 'voice_insecure_server':
      return t(
        'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.',
      )
    case 'account_deletion_pending':
      return t('Voice cannot be used while this account is being deleted.')
    case 'voice_gemini_terms_required':
      return t("Accept Google's terms in Settings > Voice to call with Gemini.")
    case 'voice_gemini_terms_changed':
      return t("Google's terms for Gemini calls changed. Read and accept them again.")
    case 'voice_relay_busy':
      return t('The server is busy. Try again in a moment.')
    case 'voice_relay_upgrade':
      return t('Update the app to call your Bot.')
    case 'voice_call_not_found':
      return t('This call is no longer open. Call again.')
    case 'voice_conversation_not_found':
      return t('Conversation not found.')
    case 'voice_cost_cap_reached':
      return t('You reached the monthly voice cap you set. Raise or remove it in Settings > Voice.')
    case undefined:
    default:
      return t('Could not reach the voice provider. Try again.')
  }
}
