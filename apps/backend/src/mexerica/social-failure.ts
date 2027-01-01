import { AppError } from '@/lib/errors'
import { providerName } from '@/lib/identity/social'
import { logEvent } from '@/lib/observability'
import { appLink } from '@/mexerica/app-link'
import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'
import { DISPOSABLE_EMAIL_CODE } from '@/mexerica/disposable-email'
import { ISSUER_PATH } from '@/mexerica/external-mcp/contract'
import { pageLanguage, signInFailedPage } from '@/mexerica/external-mcp/pages'
import { GOOGLE_SIGNUP_NEEDS_CODE } from '@/mexerica/google-signup'
import { webHome } from '@/mexerica/web-return'

import type { SocialProvider } from '@/lib/identity/social'
import type { SignInFailure } from '@/mexerica/external-mcp/pages'
import type { Context } from 'hono'

export const SIGN_IN_CANCELLED = 'sign_in_cancelled'

const REASONS: Record<string, SignInFailure> = {
  [SIGN_IN_CANCELLED]: 'failedCancelled',
  account_exists: 'failedEmail',
  email_required: 'failedEmail',
  google_signup_needs_code: 'failedEmail',
}

/** The answer the person gets says little on purpose, so the reason is kept here, by its code. */
export function logSocialFailure(provider: SocialProvider, error: unknown) {
  const reason = error instanceof AppError ? error.code : 'unexpected'

  logEvent('warn', 'auth.social.failed', {
    provider,
    reason,
    ...(reason === 'unexpected' && error instanceof Error ? { error_name: error.name } : {}),
  })
}

/** The terminal approval page signs in with a provider only, so it never sends anyone to the email code. */
const WITHOUT_EMAIL: Partial<Record<SignInFailure, SignInFailure>> = {
  failedEmail: 'failedApp',
  failedProvider: 'failedRetry',
}

/** For a sign-in that started on one of our pages: what to do, and the way back to that page. */
export function socialFailurePage(
  c: Context,
  provider: SocialProvider,
  error: unknown,
  next: string,
) {
  const reason = REASONS[error instanceof AppError ? error.code : ''] ?? 'failedProvider'
  const why = next.startsWith(`${ISSUER_PATH}/`) ? reason : (WITHOUT_EMAIL[reason] ?? reason)

  return c.html(signInFailedPage(pageLanguage(c), why, providerName(provider), next), 401)
}

// Failures the person is told about in words; every other one reads as a plain failed sign-in.
const TOLD_CODES = new Set([
  DISPOSABLE_EMAIL_CODE,
  GOOGLE_SIGNUP_NEEDS_CODE,
  'account_exists',
  'google_already_linked',
  'google_email_mismatch',
  'google_in_use',
  'social_already_linked',
  'social_email_mismatch',
  'social_in_use',
])

export const toldCode = (error: unknown): string | null =>
  error instanceof AppError && TOLD_CODES.has(error.code) ? error.code : null

/** A callback that failed before there was anywhere to send the browser back to. */
export function callbackFailurePage(c: Context, error: AppError) {
  const web = webHome(c)
  const again = web ?? '/auth/social/login'
  const app = web
    ? ''
    : `<a class="btn btn-secondary" href="${appLink('google-callback')}">${browserCopy.social.backToApp}</a><p class="muted">${browserCopy.social.failureInstructions}</p>`

  return c.html(
    browserPage({
      lang: browserLanguage,
      title: browserCopy.social.failure,
      heading: browserCopy.social.failure,
      body: `<p>${browserCopy.social.failureReason(error.code)}</p><a class="btn" href="${again}">${browserCopy.social.tryAgain}</a>${app}`,
    }),
    error.status as 400,
  )
}
