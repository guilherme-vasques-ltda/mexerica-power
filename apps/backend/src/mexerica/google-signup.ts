import { AppError } from '@/lib/errors'

import type { SocialProvider } from '@/lib/identity/social'

export const GOOGLE_SIGNUP_NEEDS_CODE = 'google_signup_needs_code'

// Addresses whose mailbox Google itself runs, so its "verified" proves who holds it now.
const GOOGLE_OWN_DOMAINS = new Set(['gmail.com', 'googlemail.com'])

export function googleOwnsAddress(email: string): boolean {
  const at = email.lastIndexOf('@')

  return (
    at > 0 &&
    GOOGLE_OWN_DOMAINS.has(
      email
        .slice(at + 1)
        .trim()
        .toLowerCase(),
    )
  )
}

/** A new account from Google needs an address Google runs; any other joins Google from Settings. */
export function assertGoogleMaySignUp(provider: SocialProvider, email: string): void {
  if (provider === 'google' && !googleOwnsAddress(email))
    throw new AppError(
      403,
      GOOGLE_SIGNUP_NEEDS_CODE,
      'Google can only start an account for a Gmail address. Sign in with the email code, then connect Google in Settings.',
    )
}
