import { isUnansweredChange, parseAtlasError } from '../api/errors.ts'
import { t } from '../i18n/index.ts'

import { drivePlaceError } from './drive/place.ts'
import { storageRefusal } from './files/storage-refusal.ts'
import { linearRefusal } from './linear/refusal.ts'
import { isNotConfiguredCode } from './native-readiness.ts'
import { pagesRefusal } from './pages/refusal.ts'
import { skillProblemText } from './skill-problem.ts'
import { voiceErrorText } from './voice/live-call-errors.ts'
import { transcriptionErrorText } from './voice/transcription-text.ts'

/**
 * The text an error toast shows. The backend writes its messages in English; a code that
 * has a translation shows it in the app's language, and any other keeps the backend's text.
 */
export function localizedServerError(code: string | undefined, message: string): string {
  if (isNotConfiguredCode(code)) return t('This service is not active here yet.')
  if (code === 'cloud_keys_changed') return t('This request changed. Look at it again.')
  if (code === 'disposable_email_not_allowed')
    return t('Temporary email addresses are not accepted. Use another email address.')
  if (code === 'google_signup_needs_code')
    return t(
      'To create a new account with Google, use a @gmail.com email. With another email, sign in with the code sent to it and connect Google in Settings.',
    )
  if (code === 'account_exists')
    return t(
      'An account with this email already exists. Sign in with the code sent to it and connect Google in Settings › Google.',
    )
  if (code === 'google_email_mismatch')
    return t('Use the Google account that has the same email as this account.')
  if (code === 'google_in_use')
    return t('That Google account is already connected to another account.')
  if (code === 'google_already_linked') return t('Google is already connected to this account.')
  if (code === 'plan_first_unavailable')
    return t(
      'This computer cannot hold changes until you approve the plan. Update Mexerica on it, or send the request without seeing the plan first.',
    )
  if (code === 'own_folder_unavailable')
    return t(
      'This computer cannot keep your Agent in its own folder with this AI. Use OpenCode or Pi, or ask whoever manages the computer to update Mexerica on it.',
    )
  if (code === 'bridge_bell_invalid_url')
    return t('Copy the webhook address from the Grok routine.')
  if (code === 'bridge_bell_invalid_key') return t('Copy the webhook key from the Grok routine.')
  if (code === 'bridge_bell_encryption_unavailable')
    return t('The server is not set up to store the routine key.')

  // The backend's stable codes in the app's language (MEP-402), login and
  // session failures first. The specific cases above win where they apply;
  // a code with no entry here keeps the server's message, which the backend
  // already sends in the request's language.
  switch (code) {
    case 'scan_blocked':
    case 'scan_review':
    case 'scan_incomplete':
      return skillProblemText(code)
    case 'vault_personal_reader_required':
      return t('Keep a personal device selected')
    case undefined:
      break
    case 'invalid_credentials':
      return t('Incorrect email or password')
    case 'otp_invalid':
      return t('Incorrect or expired code')
    case 'otp_cooldown':
      return t('Too many codes requested — try again later')
    case 'unauthorized':
      return t('Invalid or expired session. Sign in again.')
    // From this app's main process, for a failure no server put in words (electron/mexerica/failure-text.ts).
    case 'server_unreachable':
      return t('Check your connection and try again.')
    case 'request_failed':
      return t('Something went wrong. Try again.')
    case 'project_changed':
      return t('Someone else changed this project. Open it again to see the changes before saving.')
    case 'runtime_offline':
      return t('The computer is offline. Open it and try again.')
    case 'validation_error':
      return t('Invalid input')
    case 'internal_error':
      return t('Internal server error')
    case 'forbidden': {
      // Also what a member without the right for one action gets, in many words and languages:
      // only the server's own sentence says that someone is out of the team.
      const outOfTeam = t('You are not a member of this team')

      return message === outOfTeam ? outOfTeam : t('You do not have access to this.')
    }
    case 'bot_not_found':
      return t('This Bot is no longer available in this team.')
    case 'project_bot_shared':
      return t('Bots other people talk to can only join projects the whole team sees.')
    case 'sign_in_failed':
      return t('Sign-in failed. Use your existing sign-in method or try again.')
    case 'invalid_state':
      return t('Sign-in expired. Please try again.')
    case 'invalid_handle':
      return t('Start sign-in again from the app')
    case 'invalid_mfa_code':
      return t('That code is not valid')
    case 'mfa_challenge_expired':
      return t('This sign-in has expired. Sign in again.')
    case 'rate_limited':
      return t('Too many attempts; wait a few minutes')
    case 'user_not_found':
      return t('Your account no longer exists')
    case 'username_taken':
      return t('This username is already in use')
    case 'profile_name_offensive':
      return t('Choose a name and username without offensive language.')
    case 'invalid_user_code':
      return t('This code is wrong or has expired')
    case 'email_not_configured':
      return t('Email sign-in is not available on this server')
    case 'suggestion_changed':
    case 'suggestion_unavailable':
      return t('This suggestion is no longer available.')
    case 'session_required':
      return t('Sign in again to continue')
    case 'ai_consent_required':
      return t(
        'Review and accept the current AI data sharing notice in the app before using AI features',
      )
    default:
      break
  }

  return (
    drivePlaceError(code) ??
    storageRefusal(code) ??
    linearRefusal(code, message) ??
    pagesRefusal(code) ??
    transcriptionErrorText(code) ??
    voiceErrorText(code, message) ??
    message
  )
}

/** The line a failed request shows inside a form or dialog, never the raw text the IPC layer wraps. */
export function errorLine(e: unknown): string {
  const { code, message } = parseAtlasError(e)

  if (code === undefined && isUnansweredChange(e)) return t('Check your connection and try again.')
  const line = localizedServerError(code, message).replace(
    /^Error invoking remote method '[^']+':\s*(Error:\s*)?/i,
    '',
  )

  return line.includes('__ATLAS_API_ERROR__') ? t('Something went wrong') : line
}
