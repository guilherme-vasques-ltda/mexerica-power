import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { pageLanguage, signInFailedPage } from '@/mexerica/external-mcp/pages'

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

/** For a sign-in that started on one of our pages: what to do, and the way back to that page. */
export function socialFailurePage(c: Context, error: unknown, next: string) {
  const code = error instanceof AppError ? error.code : ''

  return c.html(signInFailedPage(pageLanguage(c), REASONS[code] ?? 'failedProvider', next), 401)
}
