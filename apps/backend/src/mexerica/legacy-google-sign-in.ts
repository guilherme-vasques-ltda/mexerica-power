import { config } from '@/config'
import { AppError } from '@/lib/errors'

export const LEGACY_GOOGLE_SIGN_IN_FLAG = 'MEXERICA_LEGACY_GOOGLE_SIGN_IN'

/** The code-exchange route is off unless the flag is "true"; Google sign-in runs through /auth/social. */
export function assertLegacyGoogleSignIn(): void {
  if (config.auth.legacyGoogleSignIn) return
  throw new AppError(503, 'feature_unavailable', 'This sign-in method is not available')
}
