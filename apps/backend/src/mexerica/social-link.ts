import type { NuphosUserDoc } from '@/lib/identity/shared'
import type { SocialClaims, SocialProvider } from '@/lib/identity/social'

/**
 * A Google sign-in whose email Google vouches for joins the account that already has that
 * email. Never for a provider that does not own its emails (Apple), never for an unverified
 * email, never for a deleted account, and never over a different Google identity.
 */
export function linksToExistingByEmail(
  provider: SocialProvider,
  claims: SocialClaims,
  existing: Pick<NuphosUserDoc, 'deletedAt' | 'googleID'>,
): boolean {
  return (
    provider === 'google' &&
    (claims.email_verified === true || claims.email_verified === 'true') &&
    !existing.deletedAt &&
    !existing.googleID
  )
}
