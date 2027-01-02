import { t } from '../../i18n'

import { issuerName, keyIssuerConflict } from './apiKeyIssuer'

import type { ApiKeyProvider } from '../../views/settings/apiKeyProviders'

/** The CLIs that sign in with a key, by the company that issues it. */
export const RUNTIME_ISSUER: Record<ApiKeyProvider, string> = {
  'claude-code': 'anthropic',
  codex: 'openai',
}

/** Why this key cannot go in this provider's field, without repeating any of it. */
export function keyIssuerMessage(providerId: string, provider: string, key: string) {
  const conflict = keyIssuerConflict(providerId, key)

  return conflict
    ? t(
        'This key looks like it is from {issuer}, and this field is for {provider}. Paste the right key or switch provider.',
        { issuer: issuerName(conflict.issuer), provider },
      )
    : undefined
}
