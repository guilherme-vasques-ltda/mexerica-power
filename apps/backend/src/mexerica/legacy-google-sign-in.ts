import { config } from '@/config'
import { AppError } from '@/lib/errors'

import type { NativeDeliveryTarget } from '@/lib/native-auth'

/** The code-exchange route is off unless the flag is "true"; Google sign-in runs through /auth/social. */
export function assertLegacyGoogleSignIn(): void {
  if (config.auth.legacyGoogleSignIn) return
  throw new AppError(503, 'feature_unavailable', 'This sign-in method is not available')
}

export function signInFailure(
  extensions: Record<string, unknown>,
  delivery?: NativeDeliveryTarget | null,
) {
  return {
    errors: [{ message: 'Failed to sign in', extensions }],
    // Lets the landing page bounce the browser back to the app with the
    // failure, rather than leave it waiting on a listener nothing will hit.
    ...(delivery ? { nativeDelivery: delivery } : {}),
  }
}
