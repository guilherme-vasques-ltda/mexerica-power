import { t } from '../i18n/index.ts'

/**
 * The sentence for a passkey ceremony that did not finish, or undefined when
 * the failure is something else (the toast then reads it as any other error).
 * The codes come from electron/auth/passkey-ceremony.ts, riding in the message
 * the main process threw.
 */
export function passkeyFailureText(err: unknown): string | undefined {
  const raw = String(err)

  if (raw.includes('passkey_cancelled') || raw.includes('passkey_unreadable')) {
    return t('The browser did not finish the passkey. Try again.')
  }
  if (raw.includes('passkey_timeout')) return t('The browser took too long to answer. Try again.')
  if (raw.includes('passkey_unavailable')) return t('Passkeys are not available in this app yet.')

  return undefined
}
