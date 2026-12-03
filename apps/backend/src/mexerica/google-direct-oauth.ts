import { config } from '@/config'
import { AppError } from '@/lib/errors'

export const directGoogleOAuthEnabled = () => config.byos.mexericaGoogleDirectOAuth

export function requireDirectGoogleOAuth(): void {
  if (!directGoogleOAuthEnabled()) {
    throw new AppError(
      409,
      'google_direct_oauth_disabled',
      'Direct Google OAuth is disabled. Connect through Composio.',
    )
  }
}
